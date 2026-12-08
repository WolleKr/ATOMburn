import { describe, expect, it, vi } from "vitest";
import { createEditorHistory, reduceEditor } from "../../apps/desktop/src/editor/editor-state.js";
import { importDocument } from "../../apps/desktop/src/importers/import-document.js";
import { createProject, type ProjectDocument } from "../../apps/desktop/src/domain/project.js";
import { FakeGrblTransport, type FakeControllerOptions } from "../../apps/desktop/src/grbl/fake-controller.js";
import { MachineController } from "../../apps/desktop/src/machine/machine-controller.js";

const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100"><rect x="10" y="12" width="70" height="20"/></svg>';

async function importedProject() {
  const imported = await importDocument("job.svg", new TextEncoder().encode(svg));
  return reduceEditor(createEditorHistory(createProject()), { type: "import", imported }).present.project;
}

async function poweredProject() {
  const project = await importedProject();
  return { ...project, operations: project.operations.map(operation => ({ ...operation, powerPercent: 23, speedMmPerMin: 1300 })) };
}

function commands(transport: FakeGrblTransport) {
  return transport.writes.map(bytes => new TextDecoder().decode(bytes).trim());
}

async function connectedMachine(options?: FakeControllerOptions, tcp = false) {
  const transport = new FakeGrblTransport(options);
  const controller = new MachineController(transport, tcp);
  await controller.connect();
  return { transport, controller };
}

describe("project laser workflow", () => {
  it("frames and starts at zero work coordinates without homing or a preceding frame", async () => {
    const project = await poweredProject();
    project.objects[0]!.transform = [1, 0, 0, 1, 0, 0];
    const { controller, transport } = await connectedMachine({ settings: { 27: 2 } });
    expect((await controller.executeProject("start", project)).job?.state).toBe("completed");
    expect(commands(transport)).not.toContain("$H");
    expect(commands(transport)).toContain("G0 X0 Y0");
    await controller.executeProject("frame", project);
    expect(commands(transport)).toContain("$J=G90 G21 X0 Y0 F3000");
  });

  it("reports when LaserCam TCP connects without a GRBL status and releases the connection", async () => {
    vi.useFakeTimers();
    try {
      const transport = new FakeGrblTransport({ omitStatus: true });
      const controller = new MachineController(transport, true);
      const failed = expect(controller.connect()).rejects.toThrow("LaserCam über TCP erreicht, aber keine GRBL-Statusantwort");
      await vi.advanceTimersByTimeAsync(5_500);
      await failed;
      expect(commands(transport)).toEqual(["?"]);
      expect(transport.state).toBe("disconnected");
      expect(transport.listenerCounts).toEqual({ data: 0, disconnect: 0 });
      expect(controller.snapshot().connected).toBe(false);
    } finally { vi.useRealTimers(); }
  });

  it("preserves SVG arcs and smooth curves in the laser geometry", async () => {
    const artwork = '<svg width="100mm" height="100mm" viewBox="0 0 100 100"><path d="M10 40 A20 20 0 0 1 50 40"/><path d="M10 30 Q20 10 30 30 T50 30"/><path d="M10 50 C15 30 25 30 30 50 S45 70 50 50"/></svg>';
    const imported = await importDocument("curves.svg", new TextEncoder().encode(artwork));
    const [arc, quadratic, cubic] = imported.objects;
    expect(arc?.type === "path" && arc.pointsMm[36]).toEqual([expect.closeTo(30), expect.closeTo(80)]);
    expect(quadratic?.type === "path" && quadratic.pointsMm[18]).toEqual([40, 60]);
    expect(cubic?.type === "path" && cubic.pointsMm[18]).toEqual([40, 35]);
    expect(imported.diagnostics).toEqual([]);
  });

  it("imports SVG with a zero-power operation and frames the actual bounds beyond the old test size", async () => {
    const project = await importedProject();
    expect(project.operations).toEqual([expect.objectContaining({ kind: "line", powerPercent: 0, objectIds: [project.objects[0]!.id] })]);
    const { transport, controller } = await connectedMachine(undefined, true);
    await controller.execute({ type: "home" });
    const result = await controller.executeProject("frame", project);
    const sent = commands(transport);
    expect(sent.filter(line => line.startsWith("$J="))).toEqual([
      "$J=G90 G21 X10 Y68 F3000", "$J=G90 G21 X80 Y68 F3000", "$J=G90 G21 X80 Y88 F3000",
      "$J=G90 G21 X10 Y88 F3000", "$J=G90 G21 X10 Y68 F3000"
    ]);
    expect(sent.indexOf("M5")).toBeLessThan(sent.findIndex(line => line.startsWith("$J=")));
    expect(sent.join("\n")).not.toMatch(/M[34]|S[1-9]/);
    expect(result.projectAction).toBeUndefined();
  });

  it("streams only visible enabled geometry using live controller power and the layer feed", async () => {
    const project = await poweredProject();
    const hidden = { ...project.objects[0]!, id: "hidden", layerId: "hidden", transform: [1, 0, 0, 1, 380, 380] as ProjectDocument["objects"][number]["transform"] };
    project.layers.push({ id: "hidden", name: "Hidden", visible: false, locked: false });
    project.objects.push(hidden);
    project.operations[0]!.objectIds.push(hidden.id);
    const { transport, controller } = await connectedMachine({ seed: 53, settings: { 30: 500 } });
    await controller.execute({ type: "home" });
    const result = await controller.executeProject("start", project);
    const sent = commands(transport);
    expect(sent).toContain("M4 S115");
    expect(sent.filter(line => line.startsWith("G1 "))).toHaveLength(4);
    expect(sent.filter(line => line.startsWith("G1 ")).every(line => line.endsWith("F1300"))).toBe(true);
    expect(sent.slice(-6)).toEqual(["S0", "M5", "S0", "?", "$J=G90 G21 X1 Y1 F1000", "?"]);
    expect(result.job).toMatchObject({ state: "completed", confirmedLines: result.job?.totalLines });
  });

  it("uses the saved home position and waits for GRBL to finish the return", async () => {
    const project = await poweredProject();
    const { transport, controller } = await connectedMachine();
    const write = transport.write.bind(transport);
    let remainingJogReports = 2;
    vi.spyOn(transport, "write").mockImplementation(async bytes => {
      if (bytes[0] === 63 && commands(transport).includes("$J=G90 G21 X17 Y24 F1000") && remainingJogReports > 0) {
        expect(controller.snapshot().job).toMatchObject({ state: "running", returningHome: true });
        remainingJogReports--;
        transport.emitLine("<Jog|WPos:10,12,0|FS:500,0>");
      } else {
        await write(bytes);
      }
    });
    const result = await controller.executeProject("start", project, { x: 17, y: 24 });
    expect(remainingJogReports).toBe(0);
    expect(result.job?.state).toBe("completed");
    expect(commands(transport)).not.toContain("$H");
  });

  it("rejects a home outside the live controller bounds before cutting", async () => {
    const { transport, controller } = await connectedMachine({ settings: { 130: 100 } });
    await expect(controller.executeProject("start", await poweredProject(), { x: 110, y: 20 })).rejects.toThrow("Software-Home prüfen");
    expect(commands(transport).some(line => /^(\$J=|G[01] |M4 )/.test(line))).toBe(false);
  });

  it("uses the current return-home choice for every job on the same connection", async () => {
    const project = await poweredProject();
    const { transport, controller } = await connectedMachine();
    const home = { x: 17, y: 24 };
    const homeCommand = "$J=G90 G21 X17 Y24 F1000";

    for (const target of [home, home, null, home]) {
      const start = transport.writes.length;
      const result = await controller.executeProject("start", project, target);
      const sent = commands(transport).slice(start);

      expect(result.job?.state).toBe("completed");
      expect(sent.slice(-4)).toEqual(target ? ["S0", "?", homeCommand, "?"] : ["S0", "M5", "S0", "?"]);
      expect(sent.filter(line => line.startsWith("$J="))).toEqual(target ? [homeCommand] : []);
    }
  });

  it("reports a rejected home movement separately from the finished laser work", async () => {
    const { transport, controller } = await connectedMachine();
    const write = transport.write.bind(transport);
    vi.spyOn(transport, "write").mockImplementation(async bytes => {
      if (new TextDecoder().decode(bytes).startsWith("$J=")) transport.emitLine("ALARM:2");
      else await write(bytes);
    });
    await expect(controller.executeProject("start", await poweredProject())).rejects.toThrow("Rückfahrt zu Home fehlgeschlagen");
    expect(controller.snapshot()).toMatchObject({ connected: false, job: { state: "failed" } });
  });

  it("rejects zero-power and out-of-bounds inputs without sending motion or laser commands", async () => {
    const project = await importedProject();
    const { transport, controller } = await connectedMachine();
    await controller.execute({ type: "home" });
    await expect(controller.executeProject("start", project)).rejects.toThrow("Laserleistung");
    project.objects[0]!.transform[4] = 375;
    await expect(controller.executeProject("frame", project)).rejects.toThrow(/bounds|workspace/);
    await expect(controller.executeProject("start", project)).rejects.toThrow(/bounds|workspace/);
    expect(commands(transport)).not.toContain("M5");
  });

  it("keeps a second job out and pauses and resumes at an acknowledged line boundary", async () => {
    const project = await poweredProject();
    const { controller, transport } = await connectedMachine({ responseDelayMs: 120, responseDelayLine: 4 });
    await controller.execute({ type: "home" });
    const run = controller.executeProject("start", project);
    await vi.waitFor(() => expect(commands(transport)).toContain("M5"));
    await expect(controller.executeProject("frame", project)).rejects.toThrow();
    await controller.execute({ type: "hold" });
    const count = controller.snapshot().job?.confirmedLines;
    expect(controller.snapshot().job?.state).toBe("held");
    expect(commands(transport)).not.toContain("M4 S230");
    await controller.execute({ type: "resume" });
    expect((await run).job).toMatchObject({ state: "completed" });
    expect(controller.snapshot().job?.confirmedLines).toBeGreaterThan(count!);
  });

  it.each([
    [{ 32: 0 }, "Lasermodus"],
    [{ 130: 75 }, "Arbeitsbereich"],
    [{ 110: 1200 }, "Vorschub"]
  ] as const)("checks the live machine profile %j before sending a job", async (settings, message) => {
    const { transport, controller } = await connectedMachine({ settings: { ...settings } });
    await controller.execute({ type: "home" });
    await expect(controller.executeProject("start", await poweredProject())).rejects.toThrow(message);
    expect(commands(transport)).not.toContain("M5");
  });

  it("aborts explicitly and does not send later lines or restart without a new home", async () => {
    const project = await poweredProject();
    const { controller, transport } = await connectedMachine({ responseDelayMs: 200, responseDelayLine: 4 });
    await controller.execute({ type: "home" });
    const stopped = expect(controller.executeProject("start", project)).rejects.toThrow();
    await vi.waitFor(() => expect(commands(transport)).toContain("M5"));
    const snapshot = await controller.execute({ type: "abort" });
    await stopped;
    expect(snapshot).toMatchObject({ connected: false, homed: false, job: { state: "aborted" } });
    expect(commands(transport)).toContain("\x18");
    expect(commands(transport).some(line => line.startsWith("$J="))).toBe(false);
    expect(commands(transport)).not.toContain("M4 S230");
    await expect(controller.executeProject("start", project)).rejects.toThrow();
  });

  it.each([{ alarmLine: 5 }, { disconnectLine: 5 }, { failLine: 5 }])("stops a failed stream with %j", async options => {
    const { transport, controller } = await connectedMachine(options);
    await controller.execute({ type: "home" });
    await expect(controller.executeProject("start", await poweredProject())).rejects.toThrow();
    expect(controller.snapshot().job?.state).toBe("failed");
    expect(commands(transport).some(line => line.startsWith("$J="))).toBe(false);
    expect(commands(transport)).not.toContain("M4 S230");
  });

  it("does not stream past a controller reset", async () => {
    const { controller, transport } = await connectedMachine({ responseDelayMs: 200, responseDelayLine: 4 });
    await controller.execute({ type: "home" });
    const failed = expect(controller.executeProject("start", await poweredProject())).rejects.toThrow(/reset/i);
    await vi.waitFor(() => expect(commands(transport)).toContain("M5"));
    transport.emitLine("Grbl 1.1h ['$' for help]");
    await failed;
    expect(controller.snapshot().job?.state).toBe("failed");
    expect(transport.state).toBe("disconnected");
    expect(commands(transport)).not.toContain("M4 S230");
  });

  it("stops a job on invalid bytes, awaits transport shutdown, and starts only a manually requested new job", async () => {
    const project = await poweredProject();
    const { controller, transport } = await connectedMachine({ responseDelayMs: 200, responseDelayLine: 3 });
    const disconnect = transport.disconnect.bind(transport);
    let finishClose!: () => void;
    const closing = new Promise<void>(resolve => { finishClose = resolve; });
    const close = vi.spyOn(transport, "disconnect").mockImplementation(async () => {
      await closing;
      await disconnect();
    });

    const failed = expect(controller.executeProject("start", project)).rejects.toThrow("Invalid non-UTF-8");
    await vi.waitFor(() => expect(commands(transport)).toContain("M5"));
    transport.emitBytes(Uint8Array.of(0x80));
    const teardown = controller.disconnect();
    expect(controller.disconnect()).toBe(teardown);
    expect(close).toHaveBeenCalledTimes(1);
    await failed;
    expect(controller.snapshot()).toMatchObject({ connected: false, state: "Unknown", job: { state: "failed" } });
    expect(controller.snapshot().position).toBeUndefined();
    expect(commands(transport)).not.toContain("M4 S230");

    finishClose();
    await teardown;
    expect(transport.listenerCounts).toEqual({ data: 0, disconnect: 0 });
    const recovered = await connectedMachine(undefined, true);
    expect(commands(recovered.transport)).toEqual(["?"]);
    expect(recovered.controller.snapshot()).toMatchObject({ connected: true, state: "Idle", homed: false });
    expect(recovered.controller.snapshot().job).toBeUndefined();
    expect((await recovered.controller.executeProject("start", project)).job?.state).toBe("completed");
  });

  it("discards LaserCam startup bytes before requesting a fresh GRBL status", async () => {
    const transport = new FakeGrblTransport();
    const connect = transport.connect.bind(transport);
    vi.spyOn(transport, "connect").mockImplementation(async () => {
      await connect();
      transport.emitBytes(Uint8Array.of(0x80, 0x3c));
    });
    const controller = new MachineController(transport, true);
    await expect(controller.connect()).resolves.toMatchObject({ connected: true, state: "Idle" });
    expect(commands(transport)).toEqual(["?"]);
  });

  it("soft-resets if an acknowledgement times out", async () => {
    const project = await poweredProject();
    vi.useFakeTimers();
    try {
      const { controller, transport } = await connectedMachine({ responseDelayLine: 5, responseDelayMs: 35_000 });
      await controller.execute({ type: "home" });
      const failed = expect(controller.executeProject("start", project)).rejects.toThrow(/timed out/i);
      await vi.advanceTimersByTimeAsync(31_000);
      await failed;
      expect(controller.snapshot().job?.state).toBe("failed");
      expect(commands(transport)).toContain("\x18");
      expect(commands(transport)).not.toContain("M4 S230");
    } finally { vi.useRealTimers(); }
  });
});
