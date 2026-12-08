import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import { createEditorHistory, reduceEditor, selectionCenter, type EditorCommand, type EditorHistory } from "../../editor/editor-state";
import type { AppInfo } from "../../shared/contracts";
import type { ImportedDocument } from "../../domain/import";
import { ARTWORK_FILE_EXTENSIONS, fileExtension } from "../../domain/artwork-files";
import type { ArtworkExportFormat } from "../../exporters/export-document";
import { createProject, type ProjectObject } from "../../domain/project";
import type { MachineAction, MachineSnapshot, ProjectLaserAction } from "../../machine/machine-controller";
import { SOFTWARE_HOME_MIN_MM } from "../../machine/motion-safety";
import { AboutDialog } from "./components/AboutDialog";
import { ArrangeMenu } from "./components/ArrangeMenu";
import { Brand } from "./components/Brand";
import { CanvasStage } from "./components/CanvasStage";
import { Icon } from "./components/Icon";
import { Inspector, type InspectorSection } from "./components/Inspector";
import { ImportReportDialog } from "./components/ImportReportDialog";
import { ErrorDialog } from "./components/ErrorDialog";
import { MachinePanel } from "./components/MachinePanel";
import { Splash } from "./components/Splash";
import { ToolRail, type DrawingTool } from "./components/ToolRail";
import { WorkspaceMenu, WorkspaceMenuBar } from "./components/WorkspaceMenu";
import { getBridge } from "./platform";
import { useSerializedPoll } from "./hooks/useSerializedPoll";
import { laserOperations } from "../../domain/laser-project";
import { createErrorReport, type AppErrorReport } from "./error-report";
import { getInitialLanguage, getTranslations, LANGUAGE_STORAGE_KEY, type Language } from "./i18n";

const CamPreviewDialog = lazy(() => import("./components/CamPreviewDialog").then(({ CamPreviewDialog }) => ({ default: CamPreviewDialog })));
const ConnectivityPanel = lazy(() => import("./components/ConnectivityPanel").then(({ ConnectivityPanel }) => ({ default: ConnectivityPanel })));
const CameraCalibrationPanel = lazy(() => import("./components/CameraCalibrationPanel").then(({ CameraCalibrationPanel }) => ({ default: CameraCalibrationPanel })));
const TraceImageDialog = lazy(() => import("./components/TraceImageDialog").then(({ TraceImageDialog }) => ({ default: TraceImageDialog })));

const defaultInfo: AppInfo = { name: "ATOMburn", version: "0.55.0", platform: "Windows", architecture: "unknown" };
const skipRecoveryKey = "atomburn-skip-workspace-recovery";
const disconnectedMachine:MachineSnapshot={connected:false,state:"Unknown",transcript:[]};
function loadSoftwareHome() {
  try {
    const { xMm, yMm } = JSON.parse(localStorage.getItem("atomburn-software-home") ?? "{}") as { xMm?: unknown; yMm?: unknown };
    if (typeof xMm === "number" && typeof yMm === "number" && xMm >= 0 && xMm <= 400 && yMm >= 0 && yMm <= 400) {
      return { xMm: Math.max(SOFTWARE_HOME_MIN_MM, xMm), yMm: Math.max(SOFTWARE_HOME_MIN_MM, yMm) };
    }
  } catch { /* use safe default */ }
  return { xMm: SOFTWARE_HOME_MIN_MM, yMm: SOFTWARE_HOME_MIN_MM };
}

export class AppErrorBoundary extends Component<{ children: ReactNode; onError?: (error: Error) => void }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("ATOMburn renderer failure", error, info);
    this.props.onError?.(error);
  }
  render() {
    if (this.state.error && this.props.onError) return null;
    if (this.state.error) {
      const t = getTranslations(getInitialLanguage());
      return <main className="fatal-error" role="alert">
        <Brand/><h1>{t.workspaceError}</h1><p>{t.workspaceRecoveryHint}</p>
        <div className="fatal-error__actions">
          <button type="button" onClick={() => window.location.reload()}>{t.workspaceReload}</button>
          <button type="button" onClick={() => {
            sessionStorage.setItem(skipRecoveryKey, "1");
            window.location.reload();
          }}>{t.workspaceOpenBlank}</button>
        </div>
        <code>{this.state.error.message}</code>
      </main>;
    }
    return this.props.children;
  }
}

export function App({ initialSplash }: { initialSplash?: "show" | "skip" }) {
  const params = new URLSearchParams(window.location.search);
  const keepSplash = params.get("splash") === "1";
  const skipSplash = initialSplash === "skip" || params.get("skipSplash") === "1";
  const [splashVisible, setSplashVisible] = useState(!skipSplash);
  const [sectionRequest, setSectionRequest] = useState<{ section: InspectorSection }>({ section: "laser" });
  const [aboutOpen, setAboutOpen] = useState(false);
  const [appInfo, setAppInfo] = useState<AppInfo>(defaultInfo);
  const [status, setStatus] = useState<string>();
  const [editor, setEditor] = useState<EditorHistory>(() => createEditorHistory(createProject()));
  const [canvasView, setCanvasView] = useState(0);
  const [connectivityOpen, setConnectivityOpen] = useState(false);
  const [machineOpen, setMachineOpen] = useState(false);
  const [importReport, setImportReport] = useState<ImportedDocument | null>(null);
  const [camOpen,setCamOpen]=useState(false);
  const [cameraCalibrationOpen, setCameraCalibrationOpen] = useState(false);
  const [traceOpen, setTraceOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<DrawingTool>("select");
  const [errorReport, setErrorReport] = useState<AppErrorReport>();
  const [machine, setMachine] = useState<MachineSnapshot>(disconnectedMachine);
  const startupConnection = useRef<Promise<MachineSnapshot>>(undefined);
  const connectedOnce = useRef(false);
  const [laserAction, setLaserAction] = useState<ProjectLaserAction>();
  const [laserFeedback, setLaserFeedback] = useState<{ text: string; error?: boolean }>();
  const [language, setLanguage] = useState<Language>(() => getInitialLanguage());
  const [softwareHome, setSoftwareHome] = useState(loadSoftwareHome);
  const [returnHomeAfterJob, setReturnHomeAfterJob] = useState(() => localStorage.getItem("atomburn-return-home-after-job") !== "false");
  const t = getTranslations(language);
  const project = editor.present.project;
  const [savedProject, setSavedProject] = useState(project);
  const [skipRecovery] = useState(() => sessionStorage.getItem(skipRecoveryKey) === "1");
  const [workspaceReady, setWorkspaceReady] = useState(() => !getBridge().loadWorkspaceDraft);
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [draftError, setDraftError] = useState(false);
  const lastDraft = useRef<typeof project | null>(undefined);
  const fileActionActive = useRef(false);
  const selectedRaster = editor.present.selectedIds.length === 1 ? project.objects.find((object): object is Extract<ProjectObject, { type: "raster" }> => object.id === editor.present.selectedIds[0] && object.type === "raster") : undefined;
  const dispatchEditor = useCallback((command: EditorCommand) => {
    if (workspaceReady) setEditor(current => reduceEditor(current, command));
  }, [workspaceReady]);
  const reportError = useCallback((operation: string, error: unknown) => {
    setErrorReport(previous => createErrorReport(operation, error, previous));
    setStatus(`${operation} failed`);
  }, []);

  useEffect(() => {
    sessionStorage.removeItem(skipRecoveryKey);
    const load = getBridge().loadWorkspaceDraft;
    if (!load) return;
    let active = true;
    void load().then(draft => {
      if (active && draft && !skipRecovery) {
        setEditor(createEditorHistory(draft));
        setRestoredDraft(true);
      }
    }).catch(() => { if (active) setDraftError(true); })
      .finally(() => { if (active) setWorkspaceReady(true); });
    return () => { active = false; };
  }, [skipRecovery]);

  useEffect(() => {
    const save = getBridge().saveWorkspaceDraft;
    if (!workspaceReady || !save) return;
    const draft = project === savedProject ? null : project;
    if (draft === lastDraft.current || (draft === null && lastDraft.current === undefined)) return;
    lastDraft.current = draft;
    void save(draft ?? undefined).then(() => setDraftError(false)).catch(() => setDraftError(true));
  }, [project, savedProject, workspaceReady]);

  useEffect(() => {
    try { localStorage.setItem(LANGUAGE_STORAGE_KEY, language); } catch { /* continue without persistence */ }
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    void getBridge().getAppInfo().then(setAppInfo);
    if (keepSplash || skipSplash) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => setSplashVisible(false), reduceMotion ? 80 : 1_150);
    return () => window.clearTimeout(timer);
  }, [keepSplash, skipSplash]);

  useEffect(() => {
    const preventFileNavigation = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    };
    window.addEventListener("dragover", preventFileNavigation);
    window.addEventListener("drop", preventFileNavigation);
    return () => {
      window.removeEventListener("dragover", preventFileNavigation);
      window.removeEventListener("drop", preventFileNavigation);
    };
  }, []);

  useEffect(() => {
    const reportOffline = () => getBridge().reportNetworkChange?.(false);
    const reportOnline = () => getBridge().reportNetworkChange?.(true);
    window.addEventListener("offline", reportOffline);
    window.addEventListener("online", reportOnline);
    return () => {
      window.removeEventListener("offline", reportOffline);
      window.removeEventListener("online", reportOnline);
    };
  }, []);

  useEffect(() => {
    if (machine.connected) connectedOnce.current = true;
    if (!window.atomBurn || connectedOnce.current || machineOpen) return;
    let active = true;
    let timer: number | undefined;
    const connect = async () => {
      const request = startupConnection.current ??= getBridge().getDeviceProfile().then(profile =>
        getBridge().connectMachine({ kind: "tcp", host: profile.host, port: profile.tcpPort }, {
          physicallyPresent: true, workAreaClear: true, emergencyStopReady: true,
          otherControllersClosed: true, motionApproved: true
        }));
      try {
        const snapshot = await request;
        if (snapshot.connected) connectedOnce.current = true;
        if (active) setMachine(snapshot);
      } catch {
        // The LaserCam can be online several seconds before its USB controller.
      } finally {
        if (startupConnection.current === request) startupConnection.current = undefined;
        if (active && !connectedOnce.current) timer = window.setTimeout(() => void connect(), 5_000);
      }
    };
    void connect();
    return () => { active = false; window.clearTimeout(timer); };
  }, [machine.connected, machineOpen]);

  const pollMachine = useCallback(async (isCurrent: () => boolean) => {
    try {
      const snapshot = await getBridge().getMachineSnapshot();
      if (isCurrent()) setMachine(snapshot);
    } catch { if (isCurrent()) setMachine(disconnectedMachine); }
  }, []);
  useSerializedPoll(pollMachine, 400);
  useEffect(()=>{localStorage.setItem("atomburn-software-home",JSON.stringify(softwareHome));},[softwareHome]);
  useEffect(() => {
    localStorage.setItem("atomburn-return-home-after-job", String(returnHomeAfterJob));
  }, [returnHomeAfterJob]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || document.querySelector('[aria-modal="true"]')) return;
      const target = event.target as HTMLElement | null;
      const editingText = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !editingText) {
        if (key === "z") { event.preventDefault(); dispatchEditor({ type: event.shiftKey ? "redo" : "undo" }); }
        else if (key === "y") { event.preventDefault(); dispatchEditor({ type: "redo" }); }
        else if (key === "d") { event.preventDefault(); dispatchEditor({ type: "duplicate" }); }
        else if (key === "c" || key === "v") {
          event.preventDefault();
          if (!event.repeat) dispatchEditor({ type: key === "c" ? "copy" : "paste" });
        }
      } else if (!editingText && (key === "delete" || key === "backspace")) {
        event.preventDefault();
        dispatchEditor({ type: "delete" });
      } else if (!editingText && ["arrowleft", "arrowright", "arrowup", "arrowdown"].includes(key)) {
        event.preventDefault();
        const step = event.altKey ? 0.1 : event.shiftKey ? 10 : 1;
        dispatchEditor({ type: "translate", dxMm: key === "arrowleft" ? -step : key === "arrowright" ? step : 0, dyMm: key === "arrowup" ? -step : key === "arrowdown" ? step : 0 });
      } else if (!editingText && key === "escape") {
        setActiveTool("select");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dispatchEditor]);

  const runFileAction = useCallback(async (label: string, action: () => Promise<void>) => {
    if (!workspaceReady || fileActionActive.current) return;
    fileActionActive.current = true;
    try { await action(); }
    catch (error) { reportError(label, error); }
    finally { fileActionActive.current = false; }
  }, [reportError, workspaceReady]);

  const handleProjectAction = useCallback((action: "new" | "open", file?: File) => runFileAction(action === "new" ? t.newProject : t.openProject, async () => {
    if (project !== savedProject && !window.confirm(file ? t.dropReplaceProject : t.replaceProject)) return;
    const bridge = getBridge();
    const result = action === "open" ? await bridge.openProject(file) : undefined;
    if (result?.status === "cancelled") return;
    if (result?.status === "error") throw new Error(result.message);
    const next = result?.project ?? await bridge.createProject();
    setSavedProject(next);
    setRestoredDraft(false);
    setEditor(createEditorHistory(next));
    setCanvasView(current => current + 1);
    setImportReport(null);
    setLaserFeedback(undefined);
    setSectionRequest({ section: "properties" });
    setStatus(result ? (result.recoveredFrom === "primary" ? result.fileName : `${result.fileName ?? next.name} · ${result.recoveredFrom}`) : t.newProjectNotSaved);
  }), [project, savedProject, runFileAction, t.newProject, t.newProjectNotSaved, t.openProject, t.dropReplaceProject, t.replaceProject]);

  const handleSave = useCallback((saveAs: boolean) => runFileAction(saveAs ? t.saveAs : t.save, async () => {
    const result = await (saveAs ? getBridge().saveProjectAs(project) : getBridge().saveProject(project));
    if (result.status === "ok") {
      setSavedProject(project);
      setRestoredDraft(false);
      setStatus(`Saved ${result.fileName ?? "project"}`);
    } else if (result.status === "exported") {
      setStatus(result.fileName);
      if (result.warnings?.length) window.alert(`${result.fileName}\n\n${result.warnings.join("\n")}`);
    } else if (result.status === "error") throw new Error(result.message);
  }), [project, runFileAction, t.save, t.saveAs]);

  const handleRename = useCallback((name: string) => {
    if (workspaceReady) setEditor(current => reduceEditor(current, { type: "replace-project", project: { ...current.present.project, name } }));
  }, [workspaceReady]);
  const handleTool = useCallback((tool: DrawingTool) => {
    setActiveTool(tool);
    if (tool === "text") setSectionRequest({ section: "properties" });
  }, []);
  const handleImport = useCallback((file?: File, dropPosition?: { x: number; y: number }) => runFileAction(t.import, async () => {
    const result = await getBridge().importDocument(file);
    if (result.status === "ok") {
      dispatchEditor({ type: "import", imported: result.imported, dropPosition });
      setImportReport(result.imported.diagnostics.length ? result.imported : null);
      setSectionRequest({ section: "laser" });
      setLaserFeedback(undefined);
      setStatus(`${result.fileName} · ${result.imported.objects.length} ${t.objects}`);
    } else if (result.status === "error") throw new Error(result.message);
  }), [dispatchEditor, runFileAction, t.import, t.objects]);

  const handleFileDrop = (files: File[], position: { x: number; y: number }) => {
    if (fileActionActive.current) return;
    const [file] = files;
    if (files.length !== 1 || !file) {
      reportError(t.dropFileOnCanvas, new Error(t.dropOneFile));
      return;
    }
    const extension = fileExtension(file.name);
    if (extension === "atomburn") {
      void handleProjectAction("open", file);
    } else if (ARTWORK_FILE_EXTENSIONS.includes(extension)) {
      void handleImport(file, position);
    } else {
      reportError(t.dropFileOnCanvas, new Error(t.dropUnsupportedFile));
    }
  };
  const handleArtworkExport = useCallback(async (format: ArtworkExportFormat) => {
    if (!project) return;
    try {
      const result = await getBridge().exportArtwork(project, format);
      if (result.status === "ok") {
        setStatus(`${result.fileName}${result.warnings?.length ? ` · ${result.warnings.length} warning${result.warnings.length === 1 ? "" : "s"}` : ""}`);
      } else if (result.status === "error") reportError(`Export ${format.toUpperCase()}`, new Error(result.message));
    } catch (error) { reportError(`Export ${format.toUpperCase()}`, error); }
  }, [project, reportError]);
  const handleMachineAction=useCallback(async(action:MachineAction)=>{
    if(action.type==="home"&&!machine.connected){
      reportError("Machine home",new Error("Laser is not connected. Connect the laser before homing."));
      return;
    }
    try{const snapshot=await getBridge().machineAction(action);setMachine(snapshot);setStatus(action.type === "abort" ? t.laserStopped : snapshot.state); if (action.type === "abort" || action.type === "home") setLaserFeedback(undefined);}catch(error){reportError(`Machine ${action.type}`,error);}},[machine.connected,reportError,t.laserStopped]);

  const handleProjectLaserAction = async (action: ProjectLaserAction) => {
    if (laserAction) return;
    setLaserAction(action);
    setLaserFeedback(undefined);
    try {
      const home = returnHomeAfterJob ? { x: softwareHome.xMm, y: softwareHome.yMm } : null;
      const snapshot = await getBridge().executeProject(action, project, action === "start" ? home : undefined);
      setMachine(snapshot);
      setLaserFeedback({ text: action === "frame" ? t.frameComplete : t.jobComplete });
    } catch (error) {
      setLaserFeedback({ text: error instanceof Error ? error.message : String(error), error: true });
    } finally { setLaserAction(undefined); }
  };

  const optionalDialogOpen = machineOpen || connectivityOpen || importReport || camOpen || cameraCalibrationOpen || traceOpen;
  const handleDialogError = (error: Error) => {
    setMachineOpen(false);
    setConnectivityOpen(false);
    setImportReport(null);
    setCamOpen(false);
    setCameraCalibrationOpen(false);
    setTraceOpen(false);
    reportError(t.dialogError, error);
  };

  return (
    <div className="app-shell">
      <header className="top-bar">
        <Brand compact/>
        <WorkspaceMenuBar label={t.project}>
          <WorkspaceMenu label={t.project} className="project-menu">
            <div className="nav-menu__group">
              <button type="button" onClick={() => handleProjectAction("new")}><Icon name="document"/>{t.newProject}</button>
              <button type="button" onClick={() => handleProjectAction("open")}><Icon name="open"/>{t.openProject}</button>
            </div>
            <div className="nav-menu__group">
              <button type="button" disabled={!project} onClick={() => handleSave(false)}><Icon name="document"/>{t.save}</button>
              <button type="button" disabled={!project} onClick={() => handleSave(true)}><Icon name="document"/>{t.saveAs}</button>
            </div>
            <div className="nav-menu__group">
              <button type="button" disabled={!project} onClick={() => void handleImport()}><Icon name="open"/>{t.import}</button>
              <button type="button" disabled={!project} onClick={() => void handleArtworkExport("svg")}><Icon name="document"/>{t.exportSvg}</button>
              <button type="button" disabled={!project} onClick={() => void handleArtworkExport("dxf")}><Icon name="document"/>{t.exportDxf}</button>
              <button type="button" disabled={!project} onClick={() => void handleArtworkExport("stl")}><Icon name="document"/>{t.exportStl}</button>
            </div>
          </WorkspaceMenu>
          <button type="button" aria-label={t.undo} title={`${t.undo} (Ctrl+Z)`} disabled={!editor.past.length} onClick={() => dispatchEditor({ type: "undo" })}><Icon name="undo"/>{t.undo}</button>
          <button type="button" aria-label={t.redo} title={`${t.redo} (Ctrl+Y)`} disabled={!editor.future.length} onClick={() => dispatchEditor({ type: "redo" })}><Icon name="redo"/>{t.redo}</button>
          <button type="button" className="laser-panel-button" onClick={() => setSectionRequest({ section: "laser" })}>{t.laserPanel}</button>
          <ArrangeMenu label={t.arrange} language={language} editor={editor} onCommand={dispatchEditor} canMoveLaser={Boolean(editor&&machine.connected&&machine.state==="Idle"&&selectionCenter(editor.present))} onMoveLaser={()=>{if(!editor)return;const center=selectionCenter(editor.present);if(center)void handleMachineAction({type:"move-to",x:center.x,y:center.y,feed:1000});}}/>
          <WorkspaceMenu label={t.machine}>
            <button type="button" onClick={() => setConnectivityOpen(true)}>{t.device}</button>
            <button type="button" onClick={() => setMachineOpen(true)}>{t.laserConnection}</button>
          </WorkspaceMenu>
          <WorkspaceMenu label={t.camera}>
            <button type="button" onClick={() => setSectionRequest({ section: "camera" })}>{t.workspaceCamera}</button>
            <button type="button" onClick={() => setCameraCalibrationOpen(true)}>{t.calibration}</button>
          </WorkspaceMenu>
          <WorkspaceMenu label={t.laserTools}>
            <button type="button" disabled={!selectedRaster} onClick={() => setTraceOpen(true)}>{t.trace}</button>
          </WorkspaceMenu>
          <WorkspaceMenu label={t.settings} className="settings-menu">
            <fieldset>
              <legend>{t.language}</legend>
              <button type="button" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>{t.english}</button>
              <button type="button" aria-pressed={language === "de"} onClick={() => setLanguage("de")}>{t.german}</button>
            </fieldset>
          </WorkspaceMenu>
        </WorkspaceMenuBar>
        <button className="about-button" type="button" onClick={() => setAboutOpen(true)}><Icon name="about"/>{t.about}</button>
      </header>
      <div className="workspace workspace--fixed-inspector"><ToolRail activeTool={activeTool} onTool={handleTool} onHome={()=>void handleMachineAction({type:"home"})}/><CanvasStage key={`${canvasView}-${activeTool}`} editor={editor} activeTool={activeTool} machineHome={{connected:machine.connected,xMm:softwareHome.xMm,yMm:softwareHome.yMm}} onAction={handleProjectAction} onCommand={dispatchEditor} onFileDrop={handleFileDrop} t={t}/><div className="inspector-stack"><Inspector sectionRequest={sectionRequest} editor={editor} onRename={handleRename} onCommand={dispatchEditor} machine={machine} machineHome={softwareHome} onSetMachineHome={setSoftwareHome} onOpenMachine={()=>setMachineOpen(true)} onMachineAction={action=>void handleMachineAction(action)} onOpenPreview={() => setCamOpen(true)} onProjectAction={action => void handleProjectLaserAction(action)} laserAction={laserAction} laserFeedback={laserFeedback} returnHomeAfterJob={returnHomeAfterJob} onReturnHomeAfterJobChange={setReturnHomeAfterJob} t={t}/></div></div>
      <footer className="status-bar"><span role="status">{draftError ? t.workspaceBackupFailed : status ?? (restoredDraft ? t.workspaceRecovered : t.newProjectNotSaved)}</span><span className="status-bar__version">ATOMburn {appInfo.version}</span></footer>
      {aboutOpen ? <AboutDialog info={appInfo} onClose={() => setAboutOpen(false)}/> : null}
      {errorReport ? <ErrorDialog report={errorReport} info={appInfo} onClose={() => setErrorReport(undefined)}/> : null}
      {optionalDialogOpen ? <AppErrorBoundary onError={handleDialogError}><Suspense fallback={<div role="status">Loading optional feature…</div>}>
        {connectivityOpen ? <ConnectivityPanel onClose={() => setConnectivityOpen(false)}/> : null}
        {machineOpen ? <MachinePanel machine={machine} waitForStartup={() => startupConnection.current} onSnapshot={snapshot => {
          setMachine(snapshot);
          if (snapshot.connected) setLaserFeedback(undefined);
        }} onClose={() => setMachineOpen(false)} t={t}/> : null}
        {importReport ? <ImportReportDialog imported={importReport} onClose={() => setImportReport(null)}/> : null}
        {camOpen&&project?<CamPreviewDialog project={{ ...project, operations: laserOperations(project) }} onClose={()=>setCamOpen(false)} onStatus={setStatus}/>:null}
        {cameraCalibrationOpen ? <CameraCalibrationPanel onClose={() => setCameraCalibrationOpen(false)} /> : null}
        {traceOpen && selectedRaster ? <TraceImageDialog raster={selectedRaster} onClose={() => setTraceOpen(false)} onApply={(paths, deleteSource) => { dispatchEditor({ type: "trace-raster", sourceObjectId: selectedRaster.id, paths, deleteSource }); setTraceOpen(false); setStatus(`${paths.length} ${t.traceApplied}`); }} t={t} /> : null}
      </Suspense></AppErrorBoundary> : null}
      <Splash visible={splashVisible}/>
    </div>
  );
}
