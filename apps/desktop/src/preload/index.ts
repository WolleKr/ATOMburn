import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { ProjectDocument } from "../domain/project.js";
import type { ArtworkExportFormat } from "../exporters/export-document.js";
import type { Calibration } from "../domain/camera-calibration.js";
import type { LensCalibration } from "../domain/camera-lens-calibration.js";
import type { LensCalibrationCaptureSet } from "../domain/camera-lens-capture.js";
import type { MachineAction, ProjectLaserAction } from "../machine/machine-controller.js";
import type { Position2D } from "../machine/motion-safety.js";
import type { AtomBurnBridge, CameraPreviewUpdate, CameraRequest, DiagnosticExportRequest, DiagnosticTarget, ErrorIssueDraft, LocalDeviceProfile, MaterialLibraryActionResult, MotionSafetyAcknowledgement, SafetyAcknowledgement } from "../shared/contracts.js";
import type { MaterialLibrary } from "../domain/material-library.js";
import type { LogEntry } from "../shared/logging.js";
import type { ImageTraceRequest } from "../domain/image-trace.js";

let cameraSubscriptionId = 0;

const bridge: AtomBurnBridge = Object.freeze({
  getAppInfo: () => ipcRenderer.invoke("app:get-info"),
  openRepository: () => ipcRenderer.invoke("app:open-repository"),
  copyRepositoryLink: () => ipcRenderer.invoke("app:copy-repository"),
  openIssueDraft: (draft: ErrorIssueDraft) => ipcRenderer.invoke("app:open-issue", draft),
  copyErrorDetails: (details: string) => ipcRenderer.invoke("app:copy-error-details", details),
  writeLog: (entry: LogEntry) => ipcRenderer.invoke("app:log", entry),
  createProject: (name?: string) => ipcRenderer.invoke("project:create", name),
  openProject: (file?: File) => ipcRenderer.invoke("project:open", file ? webUtils.getPathForFile(file) : undefined),
  saveProject: (project: ProjectDocument) => ipcRenderer.invoke("project:save", project),
  saveProjectAs: (project: ProjectDocument) => ipcRenderer.invoke("project:save-as", project),
  loadWorkspaceDraft: () => ipcRenderer.invoke("project:workspace-draft:load"),
  saveWorkspaceDraft: (project?: ProjectDocument) => ipcRenderer.invoke("project:workspace-draft:save", project),
  importDocument: (file?: File) => ipcRenderer.invoke("project:import", file ? webUtils.getPathForFile(file) : undefined),
  exportArtwork: (project: ProjectDocument, format: ArtworkExportFormat) => ipcRenderer.invoke("artwork:export", project, format),
  traceImage: (request: ImageTraceRequest) => ipcRenderer.invoke("trace:image", request),
  openMaterialLibrary: () => ipcRenderer.invoke("material-library:open") as Promise<MaterialLibraryActionResult>,
  saveMaterialLibrary: (library:MaterialLibrary,saveAs:boolean) => ipcRenderer.invoke("material-library:save",library,saveAs) as Promise<MaterialLibraryActionResult>,
  executeProject: (action: ProjectLaserAction, project: ProjectDocument, softwareHome?: Position2D | null) => ipcRenderer.invoke("job:execute-project", action, project, softwareHome),
  exportGcode: (code: string, suggestedName: string) => ipcRenderer.invoke("cam:export", code, suggestedName),
  listSerialPorts: () => ipcRenderer.invoke("connectivity:list-serial"),
  runReadOnlyDiagnostics: (target: DiagnosticTarget, acknowledgement: SafetyAcknowledgement) => ipcRenderer.invoke("connectivity:read-only-diagnostics", target, acknowledgement),
  exportDiagnostics: (request: DiagnosticExportRequest) => ipcRenderer.invoke("connectivity:export-diagnostics", request),
  getCameraFrame: (request: CameraRequest) => ipcRenderer.invoke("connectivity:camera-frame", request),
  watchCameraPreview: (onUpdate: (update: CameraPreviewUpdate) => void) => {
    const subscriptionId = ++cameraSubscriptionId;
    const listener = (_event: Electron.IpcRendererEvent, id: number, update: CameraPreviewUpdate) => {
      if (id === subscriptionId) onUpdate(update);
    };
    ipcRenderer.on("connectivity:camera-preview-update", listener);
    ipcRenderer.send("connectivity:camera-preview", subscriptionId, true);
    return () => {
      ipcRenderer.removeListener("connectivity:camera-preview-update", listener);
      ipcRenderer.send("connectivity:camera-preview", subscriptionId, false);
    };
  },
  getDeviceProfile: () => ipcRenderer.invoke("connectivity:get-profile"),
  saveDeviceProfile: (profile: LocalDeviceProfile) => ipcRenderer.invoke("connectivity:save-profile", profile),
  getCameraCalibration: () => ipcRenderer.invoke("camera-calibration:get"),
  saveCameraCalibration: (calibration: Calibration) => ipcRenderer.invoke("camera-calibration:save", calibration),
  clearCameraCalibration: () => ipcRenderer.invoke("camera-calibration:clear"),
  getCameraLensCalibration: () => ipcRenderer.invoke("camera-lens-calibration:get"),
  saveCameraLensCalibration: (calibration: LensCalibration) => ipcRenderer.invoke("camera-lens-calibration:save", calibration),
  clearCameraLensCalibration: () => ipcRenderer.invoke("camera-lens-calibration:clear"),
  getCameraLensCaptures: () => ipcRenderer.invoke("camera-lens-captures:get"),
  saveCameraLensCaptures: (captures: LensCalibrationCaptureSet) => ipcRenderer.invoke("camera-lens-captures:save", captures),
  clearCameraLensCaptures: () => ipcRenderer.invoke("camera-lens-captures:clear"),
  exportCameraCalibrationTarget: () => ipcRenderer.invoke("camera-lens-calibration:export-target"),
  exportCameraBedAlignmentTarget: () => ipcRenderer.invoke("camera-bed-alignment:export-target"),
  connectMachine: (target: DiagnosticTarget, acknowledgement: MotionSafetyAcknowledgement) => ipcRenderer.invoke("machine:connect", target, acknowledgement),
  machineAction: (action: MachineAction) => ipcRenderer.invoke("machine:action", action),
  getMachineSnapshot: () => ipcRenderer.invoke("machine:snapshot"),
  disconnectMachine: () => ipcRenderer.invoke("machine:disconnect"),
  reportNetworkChange: (online: boolean) => ipcRenderer.send("app:network-change", online),
  rendererReady: () => ipcRenderer.send("app:renderer-ready")
  ,listSystemFonts: () => ipcRenderer.invoke("app:list-system-fonts")
});

contextBridge.exposeInMainWorld("atomBurn", bridge);
