import type { ProjectDocument } from "../domain/project.js";
import type { ImportedDocument } from "../domain/import.js";
import type { ArtworkExportFormat } from "../exporters/export-document.js";
import type { ImageTraceRequest, ImageTraceResult } from "../domain/image-trace.js";
import type { Calibration } from "../domain/camera-calibration.js";
import type { LensCalibration } from "../domain/camera-lens-calibration.js";
import type { LensCalibrationCaptureSet } from "../domain/camera-lens-capture.js";
import type { MaterialLibrary } from "../domain/material-library.js";
import type { MachineAction, MachineSnapshot, ProjectLaserAction } from "../machine/machine-controller.js";
import type { Position2D } from "../machine/motion-safety.js";
import type { LogEntry } from "./logging.js";

export interface AppInfo {
  name: "ATOMburn";
  version: string;
  platform: string;
  architecture?: string;
}

export interface ErrorIssueDraft { title: string; body: string; }
export type IssueHandoffResult = { status: "opened" | "copied" };

export interface DeviceStatus { camera: "offline" | "streaming" | "error"; bridge: "disconnected" | "connected" | "error"; grbl: "unknown" | "responding" | "error"; detail: string; }
export interface SafetyAcknowledgement { physicallyPresent: boolean; workAreaClear: boolean; emergencyStopReady: boolean; otherControllersClosed: boolean; }
export interface MotionSafetyAcknowledgement extends SafetyAcknowledgement { motionApproved: boolean; }
export type DiagnosticTarget = { kind: "tcp"; host: string; port: number } | { kind: "serial"; path: string };
export interface DiagnosticResult { status: DeviceStatus; transcript: { direction: "rx" | "tx"; text: string }[]; }
export interface DiagnosticExportRequest { status: DeviceStatus; transcript: { direction: "rx" | "tx"; text: string }[]; }
export interface SerialPortSummary { path: string; manufacturer?: string; serialNumber?: string; vendorId?: string; productId?: string; }
export interface CameraRequest { host: string; username?: string; password?: string; }
export interface LocalDeviceProfile { host: string; tcpPort: number; cameraPath: "/images/snapshot0.jpg"; serialPath?: string; }
export type CameraResult = { status: "ok"; dataUrl: string } | { status: "error"; message: string };
export type CameraPreviewUpdate = { status: "stream" | "snapshot"; dataUrl: string } | { status: "offline" };

export type ProjectActionResult =
  | { status: "cancelled" }
  | { status: "error"; message: string }
  | { status: "ok"; project: ProjectDocument; fileName?: string; recoveredFrom?: "primary" | "recovery" | "backup" };
export type ProjectSaveResult = ProjectActionResult | { status: "exported"; fileName: string; warnings?: string[] };
export type ImportActionResult = { status: "cancelled" } | { status: "error"; message: string } | { status: "ok"; imported: ImportedDocument; fileName: string };
export type ExportActionResult = { status: "cancelled" } | { status: "error"; message: string } | { status: "ok"; fileName: string; warnings?: string[] };
export type MaterialLibraryActionResult = { status: "cancelled" } | { status: "error"; message: string } | { status: "ok"; library: MaterialLibrary; fileName: string };

export interface AtomBurnBridge {
  getAppInfo: () => Promise<AppInfo>;
  openRepository?: () => Promise<void>;
  copyRepositoryLink?: () => Promise<void>;
  openIssueDraft?: (draft: ErrorIssueDraft) => Promise<IssueHandoffResult>;
  copyErrorDetails?: (details: string) => Promise<void>;
  writeLog: (entry: LogEntry) => Promise<void>;
  createProject: (name?: string) => Promise<ProjectDocument>;
  openProject: (file?: File) => Promise<ProjectActionResult>;
  saveProject: (project: ProjectDocument) => Promise<ProjectSaveResult>;
  saveProjectAs: (project: ProjectDocument) => Promise<ProjectSaveResult>;
  loadWorkspaceDraft?: () => Promise<ProjectDocument | undefined>;
  saveWorkspaceDraft?: (project?: ProjectDocument) => Promise<void>;
  importDocument: (file?: File) => Promise<ImportActionResult>;
  exportArtwork: (project: ProjectDocument, format: ArtworkExportFormat) => Promise<ExportActionResult>;
  traceImage: (request: ImageTraceRequest) => Promise<ImageTraceResult>;
  openMaterialLibrary: () => Promise<MaterialLibraryActionResult>;
  saveMaterialLibrary: (library: MaterialLibrary, saveAs: boolean) => Promise<MaterialLibraryActionResult>;
  executeProject: (action: ProjectLaserAction, project: ProjectDocument, softwareHome?: Position2D | null) => Promise<MachineSnapshot>;
  exportGcode: (code: string, suggestedName: string) => Promise<ExportActionResult>;
  listSerialPorts: () => Promise<SerialPortSummary[]>;
  runReadOnlyDiagnostics: (target: DiagnosticTarget, acknowledgement: SafetyAcknowledgement) => Promise<DiagnosticResult>;
  exportDiagnostics?: (request: DiagnosticExportRequest) => Promise<ExportActionResult>;
  getCameraFrame: (request: CameraRequest) => Promise<CameraResult>;
  watchCameraPreview: (onUpdate: (update: CameraPreviewUpdate) => void) => () => void;
  getDeviceProfile: () => Promise<LocalDeviceProfile>;
  saveDeviceProfile: (profile: LocalDeviceProfile) => Promise<LocalDeviceProfile>;
  getCameraCalibration: () => Promise<Calibration | undefined>;
  saveCameraCalibration: (calibration: Calibration) => Promise<Calibration>;
  clearCameraCalibration: () => Promise<void>;
  getCameraLensCalibration: () => Promise<LensCalibration | undefined>;
  saveCameraLensCalibration: (calibration: LensCalibration) => Promise<LensCalibration>;
  clearCameraLensCalibration: () => Promise<void>;
  getCameraLensCaptures: () => Promise<LensCalibrationCaptureSet | undefined>;
  saveCameraLensCaptures: (captures: LensCalibrationCaptureSet) => Promise<LensCalibrationCaptureSet>;
  clearCameraLensCaptures: () => Promise<void>;
  exportCameraCalibrationTarget: () => Promise<ExportActionResult>;
  exportCameraBedAlignmentTarget: () => Promise<ExportActionResult>;
  connectMachine: (target: DiagnosticTarget, acknowledgement: MotionSafetyAcknowledgement) => Promise<MachineSnapshot>;
  machineAction: (action: MachineAction) => Promise<MachineSnapshot>;
  getMachineSnapshot: () => Promise<MachineSnapshot>;
  disconnectMachine: () => Promise<void>;
  reportNetworkChange?: (online: boolean) => void;
  rendererReady: () => void;
  listSystemFonts: () => Promise<string[]>;
}
