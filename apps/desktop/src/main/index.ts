import { basename, dirname, isAbsolute, join } from "node:path";
import { copyFile, readFile, stat, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, clipboard, dialog, ipcMain, powerMonitor, shell, type WebContents } from "electron";
import { ConnectionCoordinator } from "../connectivity/connection-coordinator.js";
import { serializeDiagnosticExport } from "../connectivity/diagnostic-export.js";
import { fetchMjpegFrame } from "../connectivity/camera-client.js";
import { watchCameraPreview } from "../connectivity/camera-preview.js";
import { runReadOnlyDiagnostics } from "../connectivity/diagnostics.js";
import { DirectSerialTransport, NativeSerialAdapter } from "../connectivity/serial-transport.js";
import { LaserCamTcpTransport } from "../connectivity/tcp-transport.js";
import { createProject, parseProject, type ProjectDocument } from "../domain/project.js";
import { MAX_MATERIAL_LIBRARY_BYTES, normalizeMaterialLibrary, parseLightBurnMaterialLibrary, parseMaterialLibraryDocument, type MaterialLibrary } from "../domain/material-library.js";
import type { Calibration } from "../domain/camera-calibration.js";
import type { LensCalibration } from "../domain/camera-lens-calibration.js";
import type { LensCalibrationCaptureSet } from "../domain/camera-lens-capture.js";
import { SessionRecoveryPolicy, type RecoveryFault } from "../domain/session-recovery.js";
import { importDocument } from "../importers/import-document.js";
import { ARTWORK_FILE_EXTENSIONS, fileExtension, RASTER_FILE_EXTENSIONS, VECTOR_FILE_EXTENSIONS } from "../domain/artwork-files.js";
import { ARTWORK_EXPORT_FORMATS, exportDocument, isArtworkExportFormat, type ArtworkExportFormat } from "../exporters/export-document.js";
import { convertCdrToSvg } from "./cdr-importer.js";
import { traceRasterImage } from "./image-trace.js";
import { parseGeneratedGrbl } from "../cam/line-cam.js";
import { MachineController, type MachineAction } from "../machine/machine-controller.js";
import type { Position2D } from "../machine/motion-safety.js";
import type { AppInfo, CameraPreviewUpdate, CameraRequest, CameraResult, DiagnosticExportRequest, DiagnosticResult, DiagnosticTarget, ErrorIssueDraft, ExportActionResult, ImportActionResult, IssueHandoffResult, LocalDeviceProfile, MaterialLibraryActionResult, ProjectActionResult, ProjectSaveResult, SafetyAcknowledgement } from "../shared/contracts.js";
import { loadDeviceProfile, saveDeviceProfile } from "./device-profile-store.js";
import { clearCameraCalibration, loadCameraCalibration, saveCameraCalibration } from "./camera-calibration-store.js";
import { clearCameraLensCalibration, loadCameraLensCalibration, saveCameraLensCalibration } from "./camera-lens-calibration-store.js";
import { clearCameraLensCaptures, loadCameraLensCaptures, saveCameraLensCaptures } from "./camera-lens-capture-store.js";
import { loadProjectFile, readWorkspaceDraft, saveProjectFile, writeWorkspaceDraft } from "./project-store.js";
import { saveMaterialLibraryFile } from "./material-library-store.js";
import { appLogPath, log, writeAppLog } from "./app-logger.js";
import type { LogEntry } from "../shared/logging.js";
import { existingDirectory, loadUserPreferences, saveUserPreferences, selectedDirectory, type UserPreferences } from "./user-preferences-store.js";
import { listSystemFonts } from "./system-fonts.js";

const isSmokeTest = process.argv.includes("--smoke-test");
let mainWindow: BrowserWindow | null = null;
const moduleDirectory = dirname(fileURLToPath(import.meta.url));
let readyTimeout: NodeJS.Timeout | undefined;
let activeProjectPath: string | undefined;
const workspaceDraftPath = () => join(app.getPath("userData"), "workspace-draft.atomburn");
let draftQueue = Promise.resolve();
let draftRevision = 0;
let activeMaterialLibraryPath: string | undefined;
const serialAdapter = new NativeSerialAdapter();
const connectionCoordinator = new ConnectionCoordinator();
const deviceProfilePath = () => join(app.getPath("userData"), "device-profile.json");
let cameraPreview: { sender: WebContents; id: number; controller: AbortController } | undefined;

function stopCameraPreview(): void {
  cameraPreview?.controller.abort();
  cameraPreview = undefined;
}

function startCameraPreview(sender: WebContents, id: number, profile = loadDeviceProfile(deviceProfilePath())): void {
  stopCameraPreview();
  const controller = new AbortController();
  cameraPreview = { sender, id, controller };
  const publish = (update: CameraPreviewUpdate) => {
    if (!controller.signal.aborted && !sender.isDestroyed()) {
      sender.send("connectivity:camera-preview-update", id, update);
    }
  };
  void profile.then(device => {
    if (controller.signal.aborted) return;
    return watchCameraPreview({ host: device.host, path: device.cameraPath }, controller.signal, publish);
  }).catch(() => publish({ status: "offline" }));
}
const cameraCalibrationPath = () => join(app.getPath("userData"), "camera-calibration.json");
const cameraLensCalibrationPath = () => join(app.getPath("userData"), "camera-lens-calibration.json");
const cameraLensCapturesPath = () => join(app.getPath("userData"), "camera-lens-captures.json");
const userPreferencesPath = () => join(app.getPath("userData"), "preferences.json");
let userPreferences: UserPreferences | undefined;
async function preferences(): Promise<UserPreferences> { return userPreferences ??= await loadUserPreferences(userPreferencesPath()); }
async function rememberDirectory(key: "lastProjectDirectory" | "lastImportDirectory" | "lastExportDirectory" | "lastMaterialLibraryDirectory", path: string): Promise<void> { const current = await preferences(); userPreferences = { ...current, [key]: selectedDirectory(path) }; await saveUserPreferences(userPreferencesPath(), userPreferences); }
let machineConnectionId = "";
let machineController: MachineController | undefined;
let disconnectedMachineFault: string | undefined;
let releaseMachineConnection: (() => void) | undefined;
let disconnectPromise:Promise<void>|undefined,quitAfterDisconnect=false;
const recoveryPolicy = new SessionRecoveryPolicy();
let recoveryClock = Date.now();
function nextRecoveryTimestamp(): number { recoveryClock = Math.max(Date.now(), recoveryClock + 1); return recoveryClock; }
function recordRecoveryFault(fault: RecoveryFault, detail: string): void {
  recoveryPolicy.recordFault(fault, nextRecoveryTimestamp(), detail);
  log("warn", "machine.recovery", "Machine session requires a fresh synchronized Idle state.", { fault, detail });
}
function interruptMachineSession(fault: RecoveryFault, detail: string): void {
  if (machineController) disconnectedMachineFault = detail;
  recordRecoveryFault(fault, detail);
  void disconnectMachineSession();
}
function synchronizeRecoveryIfIdle(snapshot: { connected: boolean; state: string }): void {
  if (snapshot.connected && snapshot.state === "Idle") recoveryPolicy.synchronizedIdle(nextRecoveryTimestamp());
}
function recordMachineFailure(error: unknown): void {
  const detail = error instanceof Error ? error.message : "Machine operation failed.";
  const snapshot = machineController?.snapshot();
  if (snapshot && !snapshot.connected) {
    interruptMachineSession("connection-loss", snapshot.fault ?? detail);
    return;
  }
  if (/alarm/i.test(detail)) recordRecoveryFault("alarm", detail);
  else if (/timed out|timeout/i.test(detail)) interruptMachineSession("timeout", detail);
  else if (/disconnect|connection|cable|reset|non-utf/i.test(detail)) interruptMachineSession("connection-loss", detail);
}
recoveryPolicy.recordFault("app-restart", nextRecoveryTimestamp(), "Application process started; no previous job may resume.");

function disconnectMachineSession():Promise<void>{
  if(disconnectPromise)return disconnectPromise;
  const controller=machineController;machineController=undefined;machineConnectionId="";
  const release=releaseMachineConnection;releaseMachineConnection=undefined;
  disconnectPromise=(async()=>{try{await controller?.disconnect();}catch{/* Closing must continue after a best-effort transport disconnect. */}finally{release?.();disconnectPromise=undefined;}})();
  return disconnectPromise;
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: "#090e13",
    title: "ATOMburn",
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: "#11171d",
      symbolColor: "#e7edf2",
      height: 56
    },
    webPreferences: {
      preload: join(moduleDirectory, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: !app.isPackaged
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  const contents = mainWindow.webContents;
  contents.on("before-input-event", (_event, input) => {
    // Let the renderer distinguish object shortcuts from normal text editing.
    const key = input.key.toLowerCase();
    contents.setIgnoreMenuShortcuts((input.control || input.meta) && !input.alt && (key === "c" || key === "v"));
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    const currentUrl = mainWindow?.webContents.getURL();
    if (currentUrl && url !== currentUrl) event.preventDefault();
  });
  mainWindow.webContents.on("will-attach-webview", (event) => event.preventDefault());
  let reloadedAfterCrash = false;
  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    stopCameraPreview();
    interruptMachineSession("renderer-crash", `Renderer process ended: ${details.reason}.`);
    if (!reloadedAfterCrash && details.reason !== "clean-exit" && !contents.isDestroyed()) {
      reloadedAfterCrash = true;
      contents.reload();
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void mainWindow.loadFile(join(moduleDirectory, "../renderer/index.html"));
  }

  readyTimeout = setTimeout(() => {
    mainWindow?.show();
  }, 5_000);

  mainWindow.on("closed", () => {
    stopCameraPreview();
    mainWindow = null;
    void disconnectMachineSession();
  });
}

ipcMain.handle("app:get-info", (): AppInfo => ({
  name: "ATOMburn",
  version: app.getVersion(),
  platform: process.platform === "win32" ? "Windows" : process.platform,
  architecture: process.arch,
}));
ipcMain.handle("app:list-system-fonts", (event): Promise<string[]> => { assertTrustedSender(event.sender.id); return listSystemFonts(); });
const repositoryUrl = "https://github.com/WolleKr/ATOMburn";
ipcMain.handle("app:open-repository", async (event): Promise<void> => { assertTrustedSender(event.sender.id); await shell.openExternal(repositoryUrl); });
ipcMain.handle("app:copy-repository", (event): void => { assertTrustedSender(event.sender.id); clipboard.writeText(repositoryUrl); });
ipcMain.handle("app:copy-error-details", (event, details: unknown): void => { assertTrustedSender(event.sender.id); if (typeof details !== "string") throw new Error("Invalid error details."); clipboard.writeText(details.slice(0, 8_000)); });
ipcMain.handle("app:open-issue", async (event, draft: ErrorIssueDraft): Promise<IssueHandoffResult> => {
  assertTrustedSender(event.sender.id);
  if (!draft || typeof draft.title !== "string" || typeof draft.body !== "string") throw new Error("Invalid issue draft.");
  const title = draft.title.slice(0, 180), body = draft.body.slice(0, 7_500);
  const url = `https://github.com/WolleKr/ATOMburn/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  if (url.length > 8_000) { clipboard.writeText(`${title}\n\n${body}`); return { status: "copied" }; }
  try { await shell.openExternal(url); return { status: "opened" }; } catch { clipboard.writeText(`${title}\n\n${body}`); return { status: "copied" }; }
});
ipcMain.handle("app:log", (event, entry: LogEntry): void => { assertTrustedSender(event.sender.id); writeAppLog(entry); });
ipcMain.on("app:network-change", (event, online: unknown) => {
  assertTrustedSender(event.sender.id);
  if (typeof online !== "boolean") throw new Error("Invalid network state.");
  interruptMachineSession("network-change", online ? "Network became available; reconnect explicitly." : "Network connection was lost.");
});

function isMainRenderer(senderId: number): boolean {
  return mainWindow !== null && senderId === mainWindow.webContents.id;
}

function safeError(error: unknown): ProjectActionResult {
  return { status: "error", message: error instanceof Error ? error.message : "The project action failed." };
}

ipcMain.handle("project:create", (event, name?: unknown): ProjectDocument => {
  if (!isMainRenderer(event.sender.id)) throw new Error("Untrusted IPC sender.");
  activeProjectPath = undefined;
  return createProject(typeof name === "string" ? name : undefined);
});

async function validateDroppedPath(path: unknown, extensions: readonly string[]): Promise<string> {
  if (typeof path !== "string" || !isAbsolute(path) || !extensions.includes(fileExtension(basename(path)))) {
    throw new Error("Drop a supported file from the file manager.");
  }
  if (!(await stat(path)).isFile()) throw new Error("The dropped item is not a file.");
  return path;
}

ipcMain.handle("project:open", async (event, droppedPath?: unknown): Promise<ProjectActionResult> => {
  if (!isMainRenderer(event.sender.id) || !mainWindow) throw new Error("Untrusted IPC sender.");
  try {
    let path: string;
    if (droppedPath === undefined) {
      const saved = await preferences();
      const selection = await dialog.showOpenDialog(mainWindow, { defaultPath: await existingDirectory(saved.lastProjectDirectory, app.getPath("documents")), properties: ["openFile"], filters: [{ name: "ATOMburn project", extensions: ["atomburn"] }] });
      if (selection.canceled || !selection.filePaths[0]) return { status: "cancelled" };
      path = selection.filePaths[0];
    } else {
      path = await validateDroppedPath(droppedPath, ["atomburn"]);
    }
    const loaded = await loadProjectFile(path);
    await rememberDirectory("lastProjectDirectory", path);
    activeProjectPath = path;
    return { status: "ok", project: loaded.project, fileName: basename(path), recoveredFrom: loaded.recoveredFrom };
  } catch (error) { return safeError(error); }
});

async function chooseSavePath(project: ProjectDocument): Promise<string | undefined> {
  if (!mainWindow) return undefined;
  const safeName = project.name.replace(/[^a-zA-Z0-9äöüÄÖÜß _-]/g, "_").trim() || "project";
  const saved = await preferences();
  const directory = await existingDirectory(saved.lastProjectDirectory, app.getPath("documents"));
  const selection = await dialog.showSaveDialog(mainWindow, {
    defaultPath: join(directory, safeName),
    filters: [
      { name: "ATOMburn project", extensions: ["atomburn"] },
      ...ARTWORK_EXPORT_FORMATS.map(format => ({ name: artworkLabels[format], extensions: [format] }))
    ]
  });
  return selection.canceled ? undefined : selection.filePath;
}

async function saveFromRenderer(senderId: number, input: unknown, saveAs: boolean): Promise<ProjectSaveResult> {
  if (!isMainRenderer(senderId)) throw new Error("Untrusted IPC sender.");
  try {
    const project = parseProject(input);
    let path = saveAs || !activeProjectPath ? await chooseSavePath(project) : activeProjectPath;
    if (!path) return { status: "cancelled" };
    const extension = fileExtension(basename(path));
    if (isArtworkExportFormat(extension)) {
      const { fileName, warnings } = await writeArtwork(project, extension, path);
      return { status: "exported", fileName, warnings };
    }
    if (extension && extension !== "atomburn") throw new Error("Wähle ATOMburn, SVG, LBRN2, DXF oder STL als Dateityp.");
    if (!extension) path += ".atomburn";
    await saveProjectFile(path, project);
    activeProjectPath = path;
    await rememberDirectory("lastProjectDirectory", path);
    return { status: "ok", project, fileName: basename(path), recoveredFrom: "primary" };
  } catch (error) { return safeError(error); }
}

ipcMain.handle("project:save", (event, project: unknown) => saveFromRenderer(event.sender.id, project, false));
ipcMain.handle("project:save-as", (event, project: unknown) => saveFromRenderer(event.sender.id, project, true));

ipcMain.handle("project:workspace-draft:load", async event => {
  assertTrustedSender(event.sender.id);
  await draftQueue;
  activeProjectPath = undefined;
  return readWorkspaceDraft(workspaceDraftPath());
});

ipcMain.handle("project:workspace-draft:save", (event, project: unknown) => {
  assertTrustedSender(event.sender.id);
  const revision = ++draftRevision;
  const write = draftQueue.then(async () => {
    if (revision === draftRevision) await writeWorkspaceDraft(workspaceDraftPath(), project);
  });
  draftQueue = write.catch(error => {
    log("warn", "project.workspace-draft", "Automatic workspace backup failed.", { detail: error instanceof Error ? error.message : "Unknown error" });
  });
  return write;
});
ipcMain.handle("project:import", async (event, droppedPath?: unknown): Promise<ImportActionResult> => {
  if (!isMainRenderer(event.sender.id) || !mainWindow) throw new Error("Untrusted IPC sender.");
  try {
    let path: string;
    if (droppedPath === undefined) {
      const saved = await preferences();
      const selection = await dialog.showOpenDialog(mainWindow, { defaultPath: await existingDirectory(saved.lastImportDirectory, app.getPath("documents")), properties: ["openFile"], filters: [
        { name: "Supported artwork", extensions: [...ARTWORK_FILE_EXTENSIONS] },
        { name: "Vector artwork", extensions: [...VECTOR_FILE_EXTENSIONS] },
        { name: "Raster images", extensions: [...RASTER_FILE_EXTENSIONS] }
      ] });
      if (selection.canceled || !selection.filePaths[0]) return { status: "cancelled" };
      path = selection.filePaths[0];
    } else {
      path = await validateDroppedPath(droppedPath, ARTWORK_FILE_EXTENSIONS);
    }
    const extension = fileExtension(basename(path));
    let imported: Awaited<ReturnType<typeof importDocument>>;
    if (extension === "cdr") {
      const converted = await importDocument(`${basename(path)}.svg`, await convertCdrToSvg(path));
      imported = { ...converted, format: "cdr", sourceName: basename(path), diagnostics: [{ severity: "warning" as const, code: "CDR_NORMALIZED", message: "CDR was normalized through a local converter and then sanitized as SVG." }, ...converted.diagnostics] };
    } else {
      imported = await importDocument(basename(path), await readFile(path));
    }
    await rememberDirectory("lastImportDirectory", path);
    return { status: "ok", imported, fileName: basename(path) };
  } catch (error) { return { status: "error", message: error instanceof Error ? error.message : "Import failed." }; }
});

const artworkLabels: Record<ArtworkExportFormat, string> = { svg: "SVG artwork", lbrn2: "LightBurn project", dxf: "DXF artwork", stl: "STL mesh" };
function artworkName(project: ProjectDocument): string { return project.name.replace(/[^a-zA-Z0-9äöüÄÖÜß _-]/g, "_").trim().slice(0, 100) || "artwork"; }

async function writeArtwork(project: ProjectDocument, format: ArtworkExportFormat, target: string) {
  const exported = exportDocument(project, format);
  await writeFile(target, exported.content, "utf8");
  await rememberDirectory("lastExportDirectory", target);
  return { fileName: basename(target), warnings: exported.warnings.length ? exported.warnings : undefined };
}

ipcMain.handle("artwork:export", async (event, input: unknown, format: unknown): Promise<ExportActionResult> => {
  if (!isMainRenderer(event.sender.id) || !mainWindow) throw new Error("Untrusted IPC sender.");
  if (!isArtworkExportFormat(format)) return { status: "error", message: "Unsupported artwork export format." };
  try {
    const project = parseProject(input);
    const selected = await dialog.showSaveDialog(mainWindow, { title: `Export ${artworkLabels[format]}`, defaultPath: join(await existingDirectory((await preferences()).lastExportDirectory, app.getPath("documents")), `${artworkName(project)}.${format}`), filters: [{ name: artworkLabels[format], extensions: [format] }] });
    if (selected.canceled || !selected.filePath) return { status: "cancelled" };
    const extension = fileExtension(basename(selected.filePath));
    if (extension && extension !== format) throw new Error(`The selected file must end in .${format}.`);
    const target = extension ? selected.filePath : `${selected.filePath}.${format}`;
    return { status: "ok", ...await writeArtwork(project, format, target) };
  } catch (error) { return { status: "error", message: error instanceof Error ? error.message : "Artwork export failed." }; }
});

ipcMain.handle("trace:image", async (event, request: unknown) => {
  assertTrustedSender(event.sender.id);
  return traceRasterImage(request);
});

function materialLibraryName(name:string):string{return name.replace(/[^a-zA-Z0-9äöüÄÖÜß _-]/g,"_").trim().slice(0,100)||"material-library";}
function materialLibraryPath(path:string):string{return /\.atomburn-materials$/i.test(path)?path:`${path}.atomburn-materials`;}
async function chooseMaterialLibrarySavePath(library:MaterialLibrary):Promise<string|undefined>{
  if(!mainWindow)return undefined;
  const saved=await preferences(),directory=await existingDirectory(saved.lastMaterialLibraryDirectory,app.getPath("documents"));
  const selection=await dialog.showSaveDialog(mainWindow,{title:"Save ATOMburn material library",defaultPath:join(directory,`${materialLibraryName(library.name)}.atomburn-materials`),filters:[{name:"ATOMburn material library",extensions:["atomburn-materials"]}]});
  return selection.canceled||!selection.filePath?undefined:materialLibraryPath(selection.filePath);
}
ipcMain.handle("material-library:open",async(event):Promise<MaterialLibraryActionResult>=>{
  if(!isMainRenderer(event.sender.id)||!mainWindow)throw new Error("Untrusted IPC sender.");
  const saved=await preferences();
  const selection=await dialog.showOpenDialog(mainWindow,{title:"Open material library",defaultPath:await existingDirectory(saved.lastMaterialLibraryDirectory,app.getPath("documents")),properties:["openFile"],filters:[
    {name:"Material libraries",extensions:["clb","atomburn-materials","json"]},
    {name:"LightBurn material library",extensions:["clb"]},
    {name:"ATOMburn material library",extensions:["atomburn-materials","json"]}
  ]});
  if(selection.canceled||!selection.filePaths[0])return{status:"cancelled"};
  try{
    const path=selection.filePaths[0],bytes=await readFile(path);
    if(bytes.byteLength>MAX_MATERIAL_LIBRARY_BYTES)throw new Error("Material library exceeds 8 MiB.");
    const text=bytes.toString("utf8"),library=/\.clb$/i.test(path)||text.trimStart().startsWith("<")?parseLightBurnMaterialLibrary(text,basename(path)):parseMaterialLibraryDocument(text);
    activeMaterialLibraryPath=path;
    await rememberDirectory("lastMaterialLibraryDirectory",path);
    return{status:"ok",library,fileName:basename(path)};
  }catch(error){return{status:"error",message:error instanceof Error?error.message:"Material library import failed."};}
});
ipcMain.handle("material-library:save",async(event,input:unknown,saveAs:unknown):Promise<MaterialLibraryActionResult>=>{
  if(!isMainRenderer(event.sender.id)||!mainWindow)throw new Error("Untrusted IPC sender.");
  try{
    const library=normalizeMaterialLibrary(input as MaterialLibrary),path=saveAs===true||!activeMaterialLibraryPath||!/.atomburn-materials$/i.test(activeMaterialLibraryPath)?await chooseMaterialLibrarySavePath(library):activeMaterialLibraryPath;
    if(!path)return{status:"cancelled"};
    const target=materialLibraryPath(path);
    await saveMaterialLibraryFile(target,library);
    activeMaterialLibraryPath=target;
    await rememberDirectory("lastMaterialLibraryDirectory",target);
    return{status:"ok",library,fileName:basename(target)};
  }catch(error){return{status:"error",message:error instanceof Error?error.message:"Material library save failed."};}
});
ipcMain.handle("cam:export", async (event, code:unknown, suggestedName:unknown):Promise<ExportActionResult>=>{
  if(!isMainRenderer(event.sender.id)||!mainWindow)throw new Error("Untrusted IPC sender.");
  if(typeof code!=="string"||Buffer.byteLength(code)>16*1024*1024||typeof suggestedName!=="string")return{status:"error",message:"Invalid G-code export payload."};
  try{parseGeneratedGrbl(code);const safeName=basename(suggestedName).replace(/[^a-zA-Z0-9._-]/g,"-").slice(0,100)||"atomburn-job";const saved=await preferences();const directory=await existingDirectory(saved.lastExportDirectory,app.getPath("documents"));const selection=await dialog.showSaveDialog(mainWindow,{defaultPath:join(directory,`${safeName}.gc`),filters:[{name:"GRBL G-code",extensions:["gc","nc"]}]});if(selection.canceled||!selection.filePath)return{status:"cancelled"};await writeFile(selection.filePath,code,"utf8");await rememberDirectory("lastExportDirectory",selection.filePath);return{status:"ok",fileName:basename(selection.filePath)};}catch(error){return{status:"error",message:error instanceof Error?error.message:"G-code export failed."};}
});

function assertTrustedSender(senderId: number): void { if (!isMainRenderer(senderId)) throw new Error("Untrusted IPC sender."); }
function hasGateBApproval(value: SafetyAcknowledgement): boolean { return value?.physicallyPresent === true && value.workAreaClear === true && value.emergencyStopReady === true && value.otherControllersClosed === true; }

ipcMain.handle("connectivity:list-serial", async (event) => { assertTrustedSender(event.sender.id); return serialAdapter.list(); });
ipcMain.handle("connectivity:get-profile", async (event) => { assertTrustedSender(event.sender.id); return loadDeviceProfile(deviceProfilePath()); });
ipcMain.handle("connectivity:save-profile", async (event, profile: LocalDeviceProfile) => {
  assertTrustedSender(event.sender.id);
  const saved = await saveDeviceProfile(deviceProfilePath(), profile);
  if (cameraPreview) {
    startCameraPreview(cameraPreview.sender, cameraPreview.id, Promise.resolve(saved));
  }
  return saved;
});
ipcMain.handle("camera-calibration:get", async (event): Promise<Calibration | undefined> => { assertTrustedSender(event.sender.id); return loadCameraCalibration(cameraCalibrationPath()); });
ipcMain.handle("camera-calibration:save", async (event, calibration: Calibration): Promise<Calibration> => { assertTrustedSender(event.sender.id); return saveCameraCalibration(cameraCalibrationPath(), calibration); });
ipcMain.handle("camera-calibration:clear", async (event): Promise<void> => { assertTrustedSender(event.sender.id); await clearCameraCalibration(cameraCalibrationPath()); });
ipcMain.handle("camera-lens-calibration:get", async (event): Promise<LensCalibration | undefined> => { assertTrustedSender(event.sender.id); return loadCameraLensCalibration(cameraLensCalibrationPath()); });
ipcMain.handle("camera-lens-calibration:save", async (event, calibration: LensCalibration): Promise<LensCalibration> => { assertTrustedSender(event.sender.id); return saveCameraLensCalibration(cameraLensCalibrationPath(), calibration); });
ipcMain.handle("camera-lens-calibration:clear", async (event): Promise<void> => { assertTrustedSender(event.sender.id); await clearCameraLensCalibration(cameraLensCalibrationPath()); });
ipcMain.handle("camera-lens-captures:get", async (event): Promise<LensCalibrationCaptureSet | undefined> => { assertTrustedSender(event.sender.id); return loadCameraLensCaptures(cameraLensCapturesPath()); });
ipcMain.handle("camera-lens-captures:save", async (event, captures: LensCalibrationCaptureSet): Promise<LensCalibrationCaptureSet> => { assertTrustedSender(event.sender.id); return saveCameraLensCaptures(cameraLensCapturesPath(), captures); });
ipcMain.handle("camera-lens-captures:clear", async (event): Promise<void> => { assertTrustedSender(event.sender.id); await clearCameraLensCaptures(cameraLensCapturesPath()); });
ipcMain.handle("camera-lens-calibration:export-target", async (event): Promise<ExportActionResult> => {
  assertTrustedSender(event.sender.id);
  const suggestedName = "ATOMburn-camera-calibration-target-4x11.pdf";
  const selected = await dialog.showSaveDialog(mainWindow!, { title: "Save camera calibration target", defaultPath: suggestedName, filters: [{ name: "PDF", extensions: ["pdf"] }] });
  if (selected.canceled || !selected.filePath) return { status: "cancelled" };
  try {
    await copyFile(join(app.getAppPath(), "output", "pdf", suggestedName), selected.filePath);
    return { status: "ok", fileName: basename(selected.filePath) };
  } catch (error) { return { status: "error", message: error instanceof Error ? error.message : "Calibration target export failed." }; }
});
ipcMain.handle("camera-bed-alignment:export-target", async (event): Promise<ExportActionResult> => {
  assertTrustedSender(event.sender.id);
  const suggestedName = "ATOMburn-camera-bed-alignment-target-400x400-tiled.pdf";
  const selected = await dialog.showSaveDialog(mainWindow!, { title: "Save 400 × 400 mm bed alignment target", defaultPath: suggestedName, filters: [{ name: "PDF", extensions: ["pdf"] }] });
  if (selected.canceled || !selected.filePath) return { status: "cancelled" };
  try {
    await copyFile(join(app.getAppPath(), "output", "pdf", suggestedName), selected.filePath);
    return { status: "ok", fileName: basename(selected.filePath) };
  } catch (error) { return { status: "error", message: error instanceof Error ? error.message : "Bed alignment target export failed." }; }
});
ipcMain.handle("connectivity:camera-frame", async (event, input: CameraRequest): Promise<CameraResult> => {
  assertTrustedSender(event.sender.id);
  try {
    const frame = await fetchMjpegFrame({ host: String(input?.host ?? ""), path: "/images/snapshot0.jpg", username: typeof input?.username === "string" ? input.username : undefined, password: typeof input?.password === "string" ? input.password : undefined });
    return { status: "ok", dataUrl: `data:${frame.contentType};base64,${Buffer.from(frame.bytes).toString("base64")}` };
  } catch (error) { return { status: "error", message: error instanceof Error ? error.message : "Camera failed." }; }
});

ipcMain.on("connectivity:camera-preview", (event, id: number, enabled: boolean) => {
  if (!isMainRenderer(event.sender.id) || !Number.isSafeInteger(id) || typeof enabled !== "boolean") return;
  if (enabled) startCameraPreview(event.sender, id);
  else if (cameraPreview?.id === id) stopCameraPreview();
});

ipcMain.handle("connectivity:read-only-diagnostics", async (event, target: DiagnosticTarget, acknowledgement: SafetyAcknowledgement): Promise<DiagnosticResult> => {
  assertTrustedSender(event.sender.id);
  if (!hasGateBApproval(acknowledgement)) throw new Error("Gate B is incomplete. Confirm all four safety checks at the machine.");
  if (target?.kind !== "tcp" && target?.kind !== "serial") throw new Error("Invalid diagnostic target.");
  const release = connectionCoordinator.acquire(target.kind);
  try {
    const transport = target.kind === "tcp"
      ? new LaserCamTcpTransport({ host: String(target.host ?? ""), port: Number(target.port), connectTimeoutMs: 3_000, idleTimeoutMs: 5_000 })
      : new DirectSerialTransport(serialAdapter, String(target.path ?? ""));
    const transcript = await runReadOnlyDiagnostics(transport, { statusLineEnding: target.kind === "tcp" });
    const responding = transcript.some((line) => line.direction === "rx" && (line.message?.type === "welcome" || line.message?.type === "status" || line.message?.type === "setting"));
    return { status: { camera: "offline", bridge: "disconnected", grbl: responding ? "responding" : "error", detail: responding ? "Read-only diagnostics completed and disconnected." : "No recognized GRBL response." }, transcript: transcript.map(({ direction, text }) => ({ direction, text })) };
  } finally { release(); }
});

ipcMain.handle("connectivity:export-diagnostics", async (event, request: DiagnosticExportRequest): Promise<ExportActionResult> => {
  assertTrustedSender(event.sender.id);
  if (!mainWindow || !request || typeof request !== "object") throw new Error("Invalid diagnostic export request.");
  const rawStatus = request.status && typeof request.status === "object" ? request.status : undefined;
  const status = {
    camera: rawStatus?.camera === "streaming" || rawStatus?.camera === "error" ? rawStatus.camera : "offline" as const,
    bridge: rawStatus?.bridge === "connected" || rawStatus?.bridge === "error" ? rawStatus.bridge : "disconnected" as const,
    grbl: rawStatus?.grbl === "responding" || rawStatus?.grbl === "error" ? rawStatus.grbl : "unknown" as const,
    detail: typeof rawStatus?.detail === "string" ? rawStatus.detail.slice(0, 1_000) : "No UI status supplied."
  };
  const transcript = Array.isArray(request.transcript) ? request.transcript.slice(-300).flatMap((line) => {
    if (!line || (line.direction !== "rx" && line.direction !== "tx") || typeof line.text !== "string") return [];
    return [{ direction: line.direction, text: line.text.slice(0, 4_096) }];
  }) : [];
  const generatedAt = Date.now();
  const date = new Date(generatedAt).toISOString().slice(0, 10);
  const selection = await dialog.showSaveDialog(mainWindow, { defaultPath: `ATOMburn-diagnostics-${date}.json`, filters: [{ name: "ATOMburn diagnostic package", extensions: ["json"] }] });
  if (selection.canceled || !selection.filePath) return { status: "cancelled" };
  try {
    const logText = await readFile(appLogPath(), "utf8").catch(() => "");
    const recovery = recoveryPolicy.snapshot();
    const text = serializeDiagnosticExport({
      generatedAt,
      app: { name: "ATOMburn", version: app.getVersion(), platform: process.platform },
      summary: {
        connection: `${status.bridge}/${status.grbl}`,
        session: recovery.state,
        job: machineController?.snapshot().job?.state,
        faults: recovery.records.map(({ fault, detail }) => `${fault}: ${detail ?? "no detail"}`)
      },
      lines: transcript,
      logs: logText.split(/\r?\n/).filter(Boolean),
      recovery
    });
    await writeFile(selection.filePath, `${text}\n`, "utf8");
    return { status: "ok", fileName: basename(selection.filePath) };
  } catch (error) { return { status: "error", message: error instanceof Error ? error.message : "Diagnostic export failed." }; }
});

ipcMain.handle("machine:connect", async (event, target: DiagnosticTarget) => {
  assertTrustedSender(event.sender.id);
  if (target?.kind !== "tcp" && target?.kind !== "serial") throw new Error("Invalid machine target.");
  if (disconnectPromise) await disconnectPromise;
  const requestedConnectionId=target.kind==="tcp"?`tcp:${target.host}:${target.port}`:`serial:${target.path}`;
  if(machineController){if(requestedConnectionId===machineConnectionId&&machineController.snapshot().connected)return machineController.snapshot();if(machineController.snapshot().connected)throw new Error("Eine andere Maschinenverbindung ist aktiv.");await disconnectMachineSession();}
  const transport = target.kind === "tcp" ? new LaserCamTcpTransport({ host: String(target.host ?? ""), port: Number(target.port), connectTimeoutMs: 3_000 }) : new DirectSerialTransport(serialAdapter, String(target.path ?? ""));
  const controller = new MachineController(transport, target.kind === "tcp");
  const release = connectionCoordinator.acquire(target.kind);
  log("info", "machine.connect", "Connecting machine session.", { transport: target.kind });
  try { const snapshot = await controller.connect(); machineController = controller;machineConnectionId=requestedConnectionId; releaseMachineConnection = release;disconnectedMachineFault=undefined;synchronizeRecoveryIfIdle(snapshot); log("info", "machine.connect", "Machine session connected.", { transport: target.kind, state: snapshot.state, homed: snapshot.homed }); return snapshot; }
  catch (error) {
    const message = error instanceof Error ? error.message : "Machine connection failed.";
    disconnectedMachineFault = message;
    log("error", "machine.connect", message, { transport: target.kind });
    release();
    throw error;
  }
});
ipcMain.handle("machine:action", async (event, action: MachineAction) => {
  assertTrustedSender(event.sender.id);
  const controller = machineController;
  if (!controller) throw new Error("No machine session.");
  const home = action.type === "home";
  if (home) log("info", "machine.home", "Reference run requested.", { state: controller.snapshot().state });
  try {
    const snapshot = await controller.execute(action);
    if (controller === machineController) {
      if (action.type === "abort") interruptMachineSession("connection-loss", "Stopp gesendet. Vor einem neuen Auftrag erneut verbinden und referenzieren.");
      else synchronizeRecoveryIfIdle(snapshot);
    }
    if (home) log(snapshot.homed ? "info" : "warn", "machine.home", "Reference run returned.", { state: snapshot.state, homed: snapshot.homed });
    return snapshot;
  } catch (error) {
    if (home) log("warn", "machine.home", "Reference run failed.", { detail: error instanceof Error ? error.message : "Unknown error" });
    if (action.type === "move-to") log("warn", "machine.move-to", "Positioning failed.", { detail: error instanceof Error ? error.message : "Unknown error" });
    if (controller === machineController) recordMachineFailure(error);
    throw error;
  }
});
ipcMain.handle("machine:snapshot", (event) => {
  assertTrustedSender(event.sender.id);
  const snapshot = machineController?.snapshot();
  if (!snapshot) return { connected: false, state: "Unknown" as const, fault: disconnectedMachineFault, transcript: [] };
  if (!snapshot.connected) {
    const detail = snapshot.fault ?? "Die Verbindung zum Laser wurde unterbrochen.";
    interruptMachineSession("connection-loss", detail);
    return { ...snapshot, fault: detail };
  }
  return snapshot;
});
ipcMain.handle("machine:disconnect", async (event) => {
  assertTrustedSender(event.sender.id);
  if (machineController?.snapshot().projectAction) throw new Error("Den laufenden Auftrag zuerst stoppen.");
  if (machineController) log("info", "machine.disconnect", "Machine session closed by the user.");
  disconnectedMachineFault = undefined;
  await disconnectMachineSession();
});
ipcMain.handle("job:execute-project", async (event, action: unknown, project: unknown, softwareHome?: Position2D | null) => {
  assertTrustedSender(event.sender.id);
  if (action !== "frame" && action !== "start") throw new Error("Invalid laser job action.");
  const controller = machineController;
  const before = controller?.snapshot();
  log("info", "job.project", "Project action requested.", { action, state: before?.state, homed: before?.homed });
  try {
    if (!controller) throw new Error("Zuerst den Laser verbinden.");
    recoveryPolicy.requireFreshIdle();
    const snapshot = await controller.executeProject(action, project, softwareHome);
    if (action === "start") log("info", "job.project", "Laser job completed.", { position: snapshot.position, returnedHome: softwareHome !== null });
    return snapshot;
  } catch (error) {
    log("warn", "job.project", "Project action failed.", { action, detail: error instanceof Error ? error.message : "Unknown error" });
    if (controller === machineController) recordMachineFailure(error);
    throw error;
  }
});

ipcMain.on("app:renderer-ready", (event) => {
  if (!mainWindow || event.sender.id !== mainWindow.webContents.id) return;
  if (readyTimeout) clearTimeout(readyTimeout);
  mainWindow.show();
  if (isSmokeTest) {
    console.log("ATOMburn smoke ready");
    setTimeout(() => app.quit(), 100);
  }
});

app.whenReady().then(() => {
  powerMonitor.on("suspend", () => interruptMachineSession("sleep-wake", "System is suspending; reconnect explicitly after wake."));
  powerMonitor.on("resume", () => interruptMachineSession("sleep-wake", "System resumed; machine state must be synchronized again."));
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit",event=>{
  if(quitAfterDisconnect)return;
  event.preventDefault();
  void Promise.all([disconnectMachineSession(), draftQueue]).finally(()=>{quitAfterDisconnect=true;app.quit();});
});
