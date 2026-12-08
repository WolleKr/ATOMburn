import { LineDecoder } from "../grbl/line-decoder.js";
import { parseGrblLine } from "../grbl/parser.js";
import { REALTIME, type ByteTransport, type GrblMessage, type GrblState } from "../grbl/protocol.js";
import { assertEmissionFree, assertPosition, buildJog, buildLaserlessFrame, buildMoveTo, SOFTWARE_HOME_MIN_MM, type JogDirection, type Position2D, type WorkspaceBounds } from "./motion-safety.js";
import { buildLineCam, generateGrbl, parseGeneratedGrbl } from "../cam/line-cam.js";
import { laserOperations } from "../domain/laser-project.js";
import { parseProject } from "../domain/project.js";

export type ProjectLaserAction = "frame" | "start";

export type MachineAction =
  | { type: "home" } | { type: "unlock" } | { type: "check" }
  | { type: "jog"; direction: JogDirection; distance: number; feed: number }
  | { type: "move-to"; x: number; y: number; feed: number }
  | { type: "refresh" }
  | { type: "frame"; width: number; height: number; feed: number }
  | { type: "hold" } | { type: "resume" } | { type: "abort" };
export interface MachineSnapshot { connected: boolean; state: GrblState; homed?: boolean; projectAction?: ProjectLaserAction; pausing?: boolean; position?: Position2D; fault?: string; transcript: { direction: "rx" | "tx"; text: string }[]; job?: { state:"running"|"held"|"completed"|"failed"|"aborted"; confirmedLines:number; totalLines:number; returningHome?:boolean; }; }

export class MachineController {
  private decoder = new LineDecoder();
  private readonly messages: GrblMessage[] = [];
  private readonly waiters = new Set<() => void>();
  private transcript: MachineSnapshot["transcript"] = [];
  private state: GrblState = "Unknown";
  private position?: Position2D;
  private fault?: string;
  private connected = false;
  private homed = false;
  private projectAction?: ProjectLaserAction;
  private stopping?: Promise<void>;
  private projectLine?: Promise<void>;
  private pausing = false;
  private operationActive = false;
  private synchronizing = false;
  private settlingBridge = false;
  private disconnecting?: Promise<void>;
  private job?: MachineSnapshot["job"];
  private readonly jobWaiters = new Set<() => void>();
  private offData?: () => void;
  private offDisconnect?: () => void;

  constructor(private readonly transport: ByteTransport, private readonly statusLineEnding: boolean, private readonly bounds: WorkspaceBounds = { width: 400, height: 400, minX: SOFTWARE_HOME_MIN_MM, minY: SOFTWARE_HOME_MIN_MM }) {}

  async connect(): Promise<MachineSnapshot> {
    await this.disconnecting;
    if (this.connected || this.synchronizing) throw new Error("Machine session is already active.");
    this.decoder = new LineDecoder();
    this.fault = undefined;
    this.homed = false;
    this.position = undefined;
    this.state = "Unknown";
    this.messages.length = 0;
    this.job = undefined;
    this.synchronizing = true;
    this.settlingBridge = this.statusLineEnding;
    this.offData = this.transport.onData((chunk) => this.receive(chunk));
    this.offDisconnect = this.transport.onDisconnect((reason) => {
      const moving = this.projectAction || new Set<GrblState>(["Run", "Jog", "Hold", "Home"]).has(this.state);
      this.connected = false;
      this.homed = false;
      this.state = "Unknown";
      this.position = undefined;
      this.fault ??= moving ? `${reason} Der Controller kann bereits empfangene Bewegungen fortsetzen. Maschine vor einem Neustart prüfen.` : reason;
      this.wake();
      this.wakeJobWaiters();
    });
    try {
      await this.transport.connect();
      if (this.fault) throw new Error(this.fault);
      this.connected = true;
      if (this.statusLineEnding) {
        // Let the LaserCam bridge settle before asking its USB controller for status.
        await new Promise(resolve => setTimeout(resolve, 250));
        if (!this.connected) throw new Error(this.fault ?? "Die Verbindung zur LaserCam wurde unterbrochen.");
        this.settlingBridge = false;
        this.decoder = new LineDecoder();
        await this.queryStatus(5_000, "LaserCam über TCP erreicht, aber keine GRBL-Statusantwort. USB-Verbindung zum Laser und Stromversorgung prüfen.");
      } else {
        await this.queryStatus();
      }
      if (!this.connected) throw new Error(this.fault ?? "Machine connection was lost.");
      return this.snapshot();
    } catch (error) {
      await this.disconnect().catch(() => undefined);
      throw error;
    } finally {
      this.settlingBridge = false;
      this.synchronizing = false;
    }
  }

  disconnect(): Promise<void> {
    return this.disconnecting ??= this.closeConnection().finally(() => { this.disconnecting = undefined; });
  }

  private async closeConnection(): Promise<void> {
    if (this.projectAction && this.connected) await this.stopProjectMotion().catch(() => undefined);
    this.offData?.();
    this.offDisconnect?.();
    this.connected = false;
    this.state = "Unknown";
    this.homed = false;
    this.position = undefined;
    this.wake();
    this.wakeJobWaiters();
    await this.transport.disconnect();
  }

  snapshot(): MachineSnapshot { return { connected: this.connected, state: this.state, homed:this.homed, projectAction:this.projectAction, pausing:this.pausing, position: this.position && { ...this.position }, fault: this.fault, transcript: this.transcript.slice(-300), job:this.job&&{...this.job} }; }

  async executeProject(action: ProjectLaserAction, input: unknown, softwareHome?: Position2D | null): Promise<MachineSnapshot> {
    if (!this.connected || this.state !== "Idle" || this.operationActive) {
      throw new Error("Rahmen und Start benötigen eine freie Verbindung im Zustand Idle.");
    }
    const project = parseProject(input);
    const operations = laserOperations(project);
    if (!operations.length) throw new Error("Den sichtbaren Objekten in der Ebenenliste eine Bearbeitung zuweisen.");
    if (operations.some(operation => operation.kind === "image")) throw new Error("Rasterbilder für die direkte Ausgabe zuerst vektorisieren.");
    const objectIds = new Set(operations.flatMap(operation => operation.objectIds));
    if (action === "start" && project.objects.some(object => object.type === "text" && objectIds.has(object.id))) {
      throw new Error("Text für die direkte Ausgabe zuerst im SVG-Editor in Pfade umwandeln.");
    }

    this.operationActive = true;
    this.projectAction = action;
    this.job = undefined;
    this.fault = undefined;
    this.messages.splice(0, Math.max(0, this.messages.length - 300));
    this.transcript = this.transcript.slice(-300);
    let motionStarted = false;
    try {
      const profile = await this.readProjectProfile();
      if (action === "start" && !profile.laserMode) throw new Error("Der Controller muss für den Start im Lasermodus ($32=1) sein.");
      if (action === "start" && operations.some(operation => operation.speedMmPerMin < 1 || operation.speedMmPerMin > profile.maxFeed)) {
        throw new Error(`Der Vorschub der Ebenen muss zwischen 1 und ${profile.maxFeed} mm/min liegen.`);
      }
      const cam = buildLineCam({ ...project, operations }, { maxPower: profile.maxPower, laserMode: true }, undefined, 250_000);
      const bounds = {
        width: Math.min(this.bounds.width, profile.width),
        height: Math.min(this.bounds.height, profile.height),
        minX: 0,
        minY: 0
      };
      for (const [x, y] of cam.frame) assertPosition({ x, y }, bounds);
      this.requireProjectConnection();
      if (action === "frame") {
        const feed = Math.min(3000, profile.maxFeed);
        const corners = cam.frame.filter(([x, y], i, points) => !i || x !== points[i - 1]![0] || y !== points[i - 1]![1]);
        const moves = corners.map(([x, y]) => buildMoveTo({ x, y }, feed, bounds));
        await this.sendLine("M5");
        motionStarted = true;
        for (const line of moves) {
          this.requireProjectConnection();
          await this.sendLine(line);
          await this.waitForProjectIdle(90_000);
        }
      } else {
        const code = generateGrbl(cam);
        const parsed = parseGeneratedGrbl(code);
        if (!parsed.maxPowerValue) throw new Error("In der Ebenenliste zuerst die Laserleistung einstellen.");
        if (parsed.maxPowerValue > profile.maxPower || parsed.maxFeedMmPerMin <= 0 || parsed.maxFeedMmPerMin > profile.maxFeed) {
          throw new Error("Leistung oder Vorschub überschreitet die Controllergrenzen.");
        }
        for (const { x, y } of parsed.motions) assertPosition({ x, y }, bounds);
        const homeBounds = { ...bounds, minX: this.bounds.minX ?? 0, minY: this.bounds.minY ?? 0 };
        const homeFeed = Math.min(1_000, profile.maxFeed);
        let homeMove: string | undefined;
        if (softwareHome !== null) {
          const home = softwareHome ?? { x: homeBounds.minX, y: homeBounds.minY };
          try {
            homeMove = buildMoveTo(home, homeFeed, homeBounds);
          } catch (error) {
            throw new Error(`Software-Home prüfen: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
          }
        }
        const lines = code.trim().split(/\r?\n/);
        this.job = { state: "running", confirmedLines: 0, totalLines: lines.length };
        motionStarted = true;
        for (const line of lines) {
          if (this.job.state !== "running") await this.waitUntilJobRunnable();
          this.requireProjectConnection();
          this.projectLine = this.sendProjectLine(line, 30_000);
          try { await this.projectLine; }
          finally { this.projectLine = undefined; }
          this.job.confirmedLines++;
        }
        await this.waitForProjectIdle(Math.max(210_000, (cam.estimatedSeconds + 30) * 1000));
        if (this.job.state !== "running") await this.waitUntilJobRunnable();
        this.requireProjectConnection();
        if (homeMove !== undefined) {
          this.job.returningHome = true;
          this.projectLine = this.sendLine(homeMove);
          try { await this.projectLine; }
          finally { this.projectLine = undefined; }
          const homeTravelMs = Math.hypot(homeBounds.width, homeBounds.height) / homeFeed * 60_000;
          await this.waitForProjectIdle(Math.max(90_000, homeTravelMs + 10_000));
        }
        this.job.state = "completed";
      }
    } catch (error) {
      const returnFailed = this.job?.returningHome && this.job.state !== "aborted";
      if (this.job && this.job.state !== "aborted") this.job.state = "failed";
      this.fault = error instanceof Error ? error.message : "Laser job failed.";
      if (returnFailed) this.fault = `Laserarbeit beendet. Rückfahrt zu Home fehlgeschlagen: ${this.fault}`;
      if (motionStarted && this.connected && !this.stopping) await this.stopProjectMotion().catch(() => undefined);
      if (returnFailed) throw new Error(this.fault, { cause: error });
      throw error;
    } finally {
      if (this.job) delete this.job.returningHome;
      this.projectAction = undefined;
      this.operationActive = false;
      this.wakeJobWaiters();
    }
    return this.snapshot();
  }

  private requireProjectConnection(): void {
    if (!this.connected || this.stopping || this.job?.state === "aborted" || this.job?.state === "failed") {
      throw new Error(this.fault ?? "Laser job aborted. Reconnect and home before restarting.");
    }
    if (["Alarm", "Door", "Sleep", "Unknown"].includes(this.state)) throw new Error(`Laser stopped in GRBL state ${this.state}.`);
  }

  private async readProjectProfile() {
    const status = await this.queryStatus();
    this.requireProjectConnection();
    if (status.state !== "Idle") throw new Error("Der Laser muss für den Auftrag bereit sein.");
    const start = this.messages.length;
    await this.sendLine("$$");
    const settings = new Map(this.messages.slice(start).flatMap(message => message.type === "setting" ? [[message.key, Number(message.value)] as const] : []));
    const maxPower = settings.get(30) ?? NaN;
    const width = settings.get(130) ?? NaN, height = settings.get(131) ?? NaN;
    const maxFeed = Math.min(settings.get(110) ?? NaN, settings.get(111) ?? NaN);
    if (![maxPower, width, height, maxFeed].every(value => Number.isFinite(value) && value > 0)) throw new Error("Die Maschinenparameter konnten nicht vollständig gelesen werden.");
    this.requireProjectConnection();
    const modalStart = this.messages.length;
    await this.sendLine("$G");
    const modal = this.messages.slice(modalStart).find(message => message.type === "unknown" && message.raw.startsWith("[GC:"));
    if (modal?.type !== "unknown" || !/\bG54\b/.test(modal.raw) || !/\bG94\b/.test(modal.raw)) throw new Error("Der Laserauftrag benötigt den GRBL-Arbeitsnullpunkt G54 und Vorschubmodus G94.");
    return { maxPower, laserMode: settings.get(32) === 1, width, height, maxFeed };
  }

  private async waitForProjectIdle(timeoutMs: number): Promise<void> {
    let deadline = Date.now() + timeoutMs;
    for (;;) {
      if (this.job?.state === "held") {
        const pausedAt = Date.now();
        await this.waitUntilJobRunnable();
        deadline += Date.now() - pausedAt;
      }
      this.requireProjectConnection();
      await this.queryStatus();
      this.requireProjectConnection();
      if (this.state === "Idle" && this.job?.state !== "held") return;
      if (Date.now() >= deadline && this.job?.state !== "held") throw new Error("Laser motion timed out.");
      await new Promise(resolve => setTimeout(resolve, 75));
    }
  }

  private stopProjectMotion(): Promise<void> {
    if (this.stopping) return this.stopping;
    if (this.job?.state === "running" || this.job?.state === "held") this.job.state = "aborted";
    this.wakeJobWaiters();
    this.stopping = this.abort().finally(() => { this.stopping = undefined; });
    return this.stopping;
  }

  async execute(action: MachineAction): Promise<MachineSnapshot> {
    if (!this.connected) throw new Error("Machine is not connected.");
    const urgent = action.type === "hold" || action.type === "resume" || action.type === "abort";
    if (!urgent && this.operationActive) throw new Error("Another machine operation is already active.");
    if (!urgent) this.operationActive = true;
    try { return await this.executeAction(action); }
    finally { if (!urgent) this.operationActive = false; }
  }

  private async executeAction(action: MachineAction): Promise<MachineSnapshot> {
    if (action.type === "abort") { if (this.projectAction) { await this.stopProjectMotion(); return this.snapshot(); } if(this.job?.state==="running"||this.job?.state==="held")this.job.state="aborted";this.wakeJobWaiters();await this.abort();return this.snapshot(); }
    if (action.type === "hold") {
      const activeJob=this.job?.state==="running";
      if (this.pausing || this.projectAction === "frame" || (!activeJob && (this.projectAction || !new Set<GrblState>(["Run", "Jog"]).has(this.state)))) throw new Error("Hold requires Run or Jog, or an active job session.");
      this.pausing = true;
      if(activeJob)this.job!.state="held";
      try {
        // The LaserCam may acknowledge a realtime command's newline. Do not mix it with a pending job line.
        if (activeJob) {
          await this.projectLine;
          this.requireProjectConnection();
        }
        await this.writeRealtime(REALTIME.hold, "!");
        await this.waitForState(new Set(activeJob ? ["Hold", "Idle"] : ["Hold"]), 3_000);
        return this.snapshot();
      }
      catch(error){if(this.job?.state==="held")this.job.state="failed";this.wakeJobWaiters();throw error;}
      finally { this.pausing = false; }
    }
    if (action.type === "resume") {
      const pausedJob = this.job?.state === "held";
      if (this.pausing || (this.state !== "Hold" && !(pausedJob && this.state === "Idle"))) throw new Error("Resume requires a confirmed pause.");
      if (pausedJob) this.requireProjectConnection();
      if (this.state === "Hold") {
        await this.writeRealtime(REALTIME.resume, "~");
        await this.waitForState(new Set(["Run", "Jog", "Idle"]), 3_000);
      }
      if (this.job?.state === "held" && !this.stopping) this.job.state = "running";
      this.wakeJobWaiters();
      return this.snapshot();
    }
    if (action.type === "home") { if (!new Set<GrblState>(["Idle", "Alarm"]).has(this.state)) throw new Error("Home requires Idle or Alarm."); this.homed = false;
      await this.sendLine("$H", 60_000);
      const status = await this.queryStatus();
      this.homed = status.state === "Idle";
      return this.snapshot(); }
    if (action.type === "unlock") { if (this.state !== "Alarm") throw new Error("Unlock requires Alarm and physical inspection."); await this.sendLine("$X"); await this.queryStatus(); return this.snapshot(); }
    if (action.type === "check") { if (!new Set<GrblState>(["Idle", "Check"]).has(this.state)) throw new Error("Check mode requires Idle or Check."); await this.sendLine("$C"); await this.queryStatus(); return this.snapshot(); }
    if (action.type === "refresh") { await this.queryStatus(); return this.snapshot(); }
    if (this.state !== "Idle" || !this.position) throw new Error("Motion requires confirmed Idle state and position.");
    await this.sendLine("M5");
    const lines = action.type === "jog" ? [buildJog(this.position, action.direction, action.distance, action.feed, this.bounds)] : action.type === "move-to" ? [buildMoveTo({x:action.x,y:action.y},action.feed,this.bounds)] : buildLaserlessFrame(this.position, action.width, action.height, action.feed, this.bounds);
    assertEmissionFree(lines);
    for (const line of lines) { await this.sendLine(line); await this.waitForIdle(20_000); }
    return this.snapshot();
  }

  private async abort(): Promise<void> {
    if (!this.projectAction && !new Set<GrblState>(["Run", "Jog", "Hold"]).has(this.state)&&this.job?.state!=="running"&&this.job?.state!=="held"&&this.job?.state!=="aborted") throw new Error("Abort requires active or held motion, or an active job session.");
    try {
      await this.writeRealtime(REALTIME.hold, "!");
      await new Promise(resolve => setTimeout(resolve, 100));
    } finally {
      try { await this.writeRealtime(REALTIME.reset, "CTRL-X"); }
      finally {
        this.connected = false;
        this.state = "Unknown";
        this.homed = false;
        this.fault ??= "Motion aborted; reconnect and re-home required.";
        this.wake();
        this.wakeJobWaiters();
        await this.transport.disconnect().catch(() => undefined);
      }
    }
  }

  private receive(chunk: Uint8Array): void {
    // The LaserCam can forward incomplete USB startup data before the first status probe.
    if (this.settlingBridge) return;
    let lines: string[];
    try {
      lines = this.decoder.push(chunk);
    } catch (error) {
      this.invalidateConnection(error instanceof TypeError
        ? "Invalid non-UTF-8 data received on the GRBL channel."
        : "Invalid GRBL data received on the controller connection.");
      return;
    }
    for (const line of lines) {
      const message = parseGrblLine(line);
      this.messages.push(message);
      this.transcript.push({ direction: "rx", text: line });
      if (message.type === "status") {
        this.state = message.status.state;
        const point = message.status.workPosition ?? message.status.machinePosition;
        if (point) this.position = { x: point[0], y: point[1] };
      } else if (message.type === "alarm") {
        this.state = "Alarm";
        this.homed = false;
        this.fault = "ALARM:" + message.code;
      } else if (message.type === "welcome") {
        this.state = "Unknown";
        this.position = undefined;
        this.homed = false;
        if (!this.synchronizing && !this.stopping) {
          this.invalidateConnection("Unexpected controller reset.");
          return;
        }
      }
      this.wake();
    }
  }

  private invalidateConnection(detail: string): void {
    this.connected = false;
    this.homed = false;
    this.state = "Unknown";
    this.position = undefined;
    this.fault = detail;
    this.wake();
    this.wakeJobWaiters();
    // During connect, its failure path owns cleanup, including transports still opening.
    if (!this.synchronizing) void this.disconnect().catch(() => undefined);
  }
  private wake(): void { for (const waiter of this.waiters) waiter(); }
  private wakeJobWaiters():void{for(const waiter of this.jobWaiters)waiter();this.jobWaiters.clear();}
  private async waitUntilJobRunnable():Promise<void>{while(this.connected&&this.job?.state==="held")await new Promise<void>(resolve=>this.jobWaiters.add(resolve));if(this.job?.state==="aborted"||!this.connected)throw new Error("Job aborted; reconnect and re-home required.");}
  private async waitAfter(start: number, predicate: (message: GrblMessage) => boolean, timeoutMs: number, timeoutMessage = "Controller response timed out."): Promise<GrblMessage> { const deadline = Date.now() + timeoutMs; while (Date.now() < deadline) { if (!this.connected) throw new Error(this.fault ?? "Transport disconnected."); const found = this.messages.slice(start).find(predicate); if (found) return found; await new Promise<void>((resolve) => { const timer = setTimeout(() => { this.waiters.delete(done); resolve(); }, Math.max(1, Math.min(50, deadline - Date.now()))); const done = () => { clearTimeout(timer); this.waiters.delete(done); resolve(); }; this.waiters.add(done); }); } throw new Error(timeoutMessage); }
  private async sendLine(line: string, timeoutMs = 5_000): Promise<void> { assertEmissionFree([line]); const start = this.messages.length; this.transcript.push({ direction: "tx", text: line }); await this.transport.write(new TextEncoder().encode(`${line}\n`)); const response = await this.waitAfter(start, (message) => message.type === "ok" || message.type === "error" || message.type === "alarm" || message.type === "welcome", timeoutMs); if (response.type !== "ok") throw new Error(response.type === "error" ? `Controller error:${response.code}` : response.type === "alarm" ? `Controller ALARM:${response.code}` : "Controller reset unexpectedly."); }
  private async sendProjectLine(line:string,timeoutMs=5_000):Promise<void>{const start=this.messages.length;this.transcript.push({direction:"tx",text:line});await this.transport.write(new TextEncoder().encode(`${line}\n`));const response=await this.waitAfter(start,message=>message.type==="ok"||message.type==="error"||message.type==="alarm"||message.type==="welcome",timeoutMs);if(response.type!=="ok")throw new Error(response.type==="error"?`Controller error:${response.code}`:response.type==="alarm"?`Controller ALARM:${response.code}`:"Controller reset unexpectedly.");}
  private async queryStatus(timeoutMs = 3_000, timeoutMessage?: string) { const start = this.messages.length; this.transcript.push({ direction: "tx", text: "?" }); await this.transport.write(this.statusLineEnding ? Uint8Array.of(REALTIME.status, 0x0a) : Uint8Array.of(REALTIME.status)); const status = await this.waitAfter(start, (message) => message.type === "status", timeoutMs, timeoutMessage); if (this.statusLineEnding && status.type === "status" && status.status.state !== "Run" && status.status.state !== "Hold") await this.waitAfter(start, (message) => message.type === "ok", 250).catch(() => undefined); if (status.type !== "status") throw new Error("GRBL status unavailable."); return status.status; }
  private async writeRealtime(byte: number, label: string): Promise<void> { this.transcript.push({ direction: "tx", text: label }); await this.transport.write(this.statusLineEnding ? Uint8Array.of(byte, 0x0a) : Uint8Array.of(byte)); }
  private async waitForState(states: Set<GrblState>, timeoutMs: number): Promise<void> { const deadline = Date.now() + timeoutMs; while (Date.now() < deadline) { await this.queryStatus(); if (states.has(this.state)) return; await new Promise((resolve) => setTimeout(resolve, 75)); } throw new Error("Machine state transition timed out."); }
  private async waitForIdle(timeoutMs: number): Promise<void> { await this.waitForState(new Set(["Idle"]), timeoutMs); }
}
