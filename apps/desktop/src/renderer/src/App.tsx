import { Component, lazy, Suspense, useCallback, useEffect, useState, type ErrorInfo, type ReactNode } from "react";
import { createEditorHistory, reduceEditor, selectionCenter, type EditorCommand, type EditorHistory } from "../../editor/editor-state";
import type { AppInfo } from "../../shared/contracts";
import type { ImportedDocument } from "../../domain/import";
import type { ArtworkExportFormat } from "../../exporters/export-document";
import { createProject, type ProjectObject } from "../../domain/project";
import type { MachineAction, MachineSnapshot, ProjectLaserAction } from "../../machine/machine-controller";
import { AboutDialog } from "./components/AboutDialog";
import { ArrangeMenu } from "./components/ArrangeMenu";
import { Brand } from "./components/Brand";
import { CanvasStage } from "./components/CanvasStage";
import { Icon } from "./components/Icon";
import { Inspector, type InspectorSection } from "./components/Inspector";
import { ImportReportDialog } from "./components/ImportReportDialog";
import { ErrorDialog } from "./components/ErrorDialog";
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
const MachinePanel = lazy(() => import("./components/MachinePanel").then(({ MachinePanel }) => ({ default: MachinePanel })));
const CameraCalibrationPanel = lazy(() => import("./components/CameraCalibrationPanel").then(({ CameraCalibrationPanel }) => ({ default: CameraCalibrationPanel })));
const TraceImageDialog = lazy(() => import("./components/TraceImageDialog").then(({ TraceImageDialog }) => ({ default: TraceImageDialog })));

const defaultInfo: AppInfo = { name: "ATOMburn", version: "0.50.0", platform: "Windows", architecture: "unknown" };
let startupConnection: Promise<MachineSnapshot> | undefined;
const disconnectedMachine:MachineSnapshot={connected:false,state:"Unknown",transcript:[]};
function loadSoftwareHome(){try{const stored=JSON.parse(localStorage.getItem("atomburn-software-home")??"") as {xMm?:unknown;yMm?:unknown};if(typeof stored.xMm==="number"&&typeof stored.yMm==="number"&&stored.xMm>=0&&stored.xMm<=400&&stored.yMm>=0&&stored.yMm<=400)return{xMm:stored.xMm,yMm:stored.yMm};}catch{/* use safe default */}return{xMm:0,yMm:0};}

export class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error("ATOMburn renderer failure", error, info); }
  render() {
    if (this.state.error) return <main className="fatal-error" role="alert"><Brand/><h1>ATOMburn could not start</h1><p>The workspace stayed disconnected. Restart the application and review the local diagnostics.</p><code>{this.state.error.message}</code></main>;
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
  const [connectivityOpen, setConnectivityOpen] = useState(false);
  const [machineOpen, setMachineOpen] = useState(false);
  const [importReport, setImportReport] = useState<ImportedDocument | null>(null);
  const [camOpen,setCamOpen]=useState(false);
  const [cameraCalibrationOpen, setCameraCalibrationOpen] = useState(false);
  const [traceOpen, setTraceOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<DrawingTool>("select");
  const [errorReport, setErrorReport] = useState<AppErrorReport>();
  const [machine, setMachine] = useState<MachineSnapshot>(disconnectedMachine);
  const [laserAction, setLaserAction] = useState<ProjectLaserAction>();
  const [laserFeedback, setLaserFeedback] = useState<{ text: string; error?: boolean }>();
  const [language, setLanguage] = useState<Language>(() => getInitialLanguage());
  const [softwareHome, setSoftwareHome] = useState(loadSoftwareHome);
  const t = getTranslations(language);
  const project = editor.present.project;
  const selectedRaster = editor.present.selectedIds.length === 1 ? project.objects.find((object): object is Extract<ProjectObject, { type: "raster" }> => object.id === editor.present.selectedIds[0] && object.type === "raster") : undefined;
  const dispatchEditor = useCallback((command: EditorCommand) => setEditor((current) => current ? reduceEditor(current, command) : current), []);
  const reportError = useCallback((operation: string, error: unknown) => {
    setErrorReport(previous => createErrorReport(operation, error, previous));
    setStatus(`${operation} failed`);
  }, []);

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
    if (!window.atomBurn) return;
    let active = true;
    startupConnection ??= getBridge().getDeviceProfile().then(profile =>
      getBridge().connectMachine({ kind: "tcp", host: profile.host, port: profile.tcpPort }, {
        physicallyPresent: true, workAreaClear: true, emergencyStopReady: true,
        otherControllersClosed: true, motionApproved: true
      }));
    void startupConnection.then(snapshot => { if (active) setMachine(snapshot); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  const pollMachine = useCallback(async (isCurrent: () => boolean) => {
    try {
      const snapshot = await getBridge().getMachineSnapshot();
      if (isCurrent()) setMachine(snapshot);
    } catch { if (isCurrent()) setMachine(disconnectedMachine); }
  }, []);
  useSerializedPoll(pollMachine, 400);
  useEffect(()=>{localStorage.setItem("atomburn-software-home",JSON.stringify(softwareHome));},[softwareHome]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const editingText = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && !editingText) {
        if (key === "z") { event.preventDefault(); dispatchEditor({ type: event.shiftKey ? "redo" : "undo" }); }
        else if (key === "y") { event.preventDefault(); dispatchEditor({ type: "redo" }); }
        else if (key === "d") { event.preventDefault(); dispatchEditor({ type: "duplicate" }); }
        else if (key === "c") { event.preventDefault(); dispatchEditor({ type: "copy" }); }
        else if (key === "v") { event.preventDefault(); dispatchEditor({ type: "paste" }); }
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

  const handleProjectAction = useCallback(async (action: "new" | "open") => {
    const bridge = getBridge();
    if (action === "new") {
      try { const created = await bridge.createProject();
      setEditor(createEditorHistory(created));
      setSectionRequest({ section: "properties" });
      setStatus(t.newProjectNotSaved);
      return; } catch (error) { reportError("New project", error); return; }
    }
    try { const result = await bridge.openProject();
    if (result.status === "ok") {
      setEditor(createEditorHistory(result.project));
      setSectionRequest({ section: "properties" });
      setStatus(result.recoveredFrom && result.recoveredFrom !== "primary" ? `Recovered ${result.fileName ?? "project"} from ${result.recoveredFrom}` : `Opened ${result.fileName ?? "project"}`);
    } else if (result.status === "error") reportError("Open project", new Error(result.message));
    } catch (error) { reportError("Open project", error); }
  }, [reportError, t.newProjectNotSaved]);

  const handleSave = useCallback(async (saveAs: boolean) => {
    if (!project) return;
    try { const result = await (saveAs ? getBridge().saveProjectAs(project) : getBridge().saveProject(project));
    if (result.status === "ok") {
      setEditor((current) => current ? { ...current, present: { ...current.present, project: result.project } } : createEditorHistory(result.project));
      setStatus(`Saved ${result.fileName ?? "project"}`);
    } else if (result.status === "error") reportError(saveAs ? "Save project as" : "Save project", new Error(result.message));
    } catch (error) { reportError(saveAs ? "Save project as" : "Save project", error); }
  }, [project, reportError]);

  const handleRename = useCallback((name: string) => {
    setEditor((current) => current ? reduceEditor(current, { type: "replace-project", project: { ...current.present.project, name } }) : current);
  }, []);
  const handleTool = useCallback((tool: DrawingTool) => {
    setActiveTool(tool);
    if (tool === "text") setSectionRequest({ section: "properties" });
  }, []);
  const handleImport = useCallback(async () => {
    if (!editor) return;
    try { const result = await getBridge().importDocument();
    if (result.status === "ok") {
      dispatchEditor({ type: "import", imported: result.imported });
      setImportReport(result.imported.diagnostics.length ? result.imported : null);
      setSectionRequest({ section: "laser" });
      setLaserFeedback(undefined);
      setStatus(`${result.fileName} · ${result.imported.objects.length} ${t.objects}`);
    } else if (result.status === "error") reportError("Import artwork", new Error(result.message));
    } catch (error) { reportError("Import artwork", error); }
  }, [dispatchEditor, editor, reportError, t.objects]);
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
      const snapshot = await getBridge().executeProject(action, project);
      setMachine(snapshot);
      setLaserFeedback({ text: action === "frame" ? t.frameComplete : t.jobComplete });
    } catch (error) {
      setLaserFeedback({ text: error instanceof Error ? error.message : String(error), error: true });
    } finally { setLaserAction(undefined); }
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
      <div className="workspace workspace--fixed-inspector"><ToolRail activeTool={activeTool} onTool={handleTool} onHome={()=>void handleMachineAction({type:"home"})}/><CanvasStage key={activeTool} editor={editor} activeTool={activeTool} machineHome={{connected:machine.connected,xMm:softwareHome.xMm,yMm:softwareHome.yMm}} onAction={handleProjectAction} onCommand={dispatchEditor} t={t}/><div className="inspector-stack"><Inspector sectionRequest={sectionRequest} editor={editor} onRename={handleRename} onCommand={dispatchEditor} machine={machine} machineHome={softwareHome} onSetMachineHome={setSoftwareHome} onOpenMachine={()=>setMachineOpen(true)} onMachineAction={action=>void handleMachineAction(action)} onOpenPreview={() => setCamOpen(true)} onProjectAction={action => void handleProjectLaserAction(action)} laserAction={laserAction} laserFeedback={laserFeedback} t={t}/></div></div>
      <footer className="status-bar"><span>{status ?? t.newProjectNotSaved}</span><span className="status-bar__version">ATOMburn {appInfo.version}</span></footer>
      {aboutOpen ? <AboutDialog info={appInfo} onClose={() => setAboutOpen(false)}/> : null}
      {errorReport ? <ErrorDialog report={errorReport} info={appInfo} onClose={() => setErrorReport(undefined)}/> : null}
      <Suspense fallback={<div role="status">Loading optional feature…</div>}>
        {connectivityOpen ? <ConnectivityPanel onClose={() => setConnectivityOpen(false)}/> : null}
        {machineOpen ? <MachinePanel machine={machine} onSnapshot={setMachine} onClose={() => setMachineOpen(false)} t={t}/> : null}
        {importReport ? <ImportReportDialog imported={importReport} onClose={() => setImportReport(null)}/> : null}
        {camOpen&&project?<CamPreviewDialog project={{ ...project, operations: laserOperations(project) }} onClose={()=>setCamOpen(false)} onStatus={setStatus}/>:null}
        {cameraCalibrationOpen ? <CameraCalibrationPanel onClose={() => setCameraCalibrationOpen(false)} /> : null}
        {traceOpen && selectedRaster ? <TraceImageDialog raster={selectedRaster} onClose={() => setTraceOpen(false)} onApply={(paths, deleteSource) => { dispatchEditor({ type: "trace-raster", sourceObjectId: selectedRaster.id, paths, deleteSource }); setTraceOpen(false); setStatus(`${paths.length} traced vector paths created`); }} t={t} /> : null}
      </Suspense>
      <Splash visible={splashVisible}/>
    </div>
  );
}
