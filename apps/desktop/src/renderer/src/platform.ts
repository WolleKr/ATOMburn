import type { AppInfo, AtomBurnBridge } from "../../shared/contracts";
import { DEFAULT_FONT_FAMILIES } from "../../shared/font-families";
import { validateCalibration, type Calibration } from "../../domain/camera-calibration";
import { validateLensCalibration, type LensCalibration } from "../../domain/camera-lens-calibration";
import { validateLensCalibrationCaptureSet, type LensCalibrationCaptureSet } from "../../domain/camera-lens-capture";
import { createProject } from "../../domain/project";
import type { MaterialLibrary } from "../../domain/material-library";

let browserCalibration: Calibration | undefined;
let browserLensCalibration: LensCalibration | undefined;
let browserLensCaptures: LensCalibrationCaptureSet | undefined;

const browserFallback: AtomBurnBridge = {
  getAppInfo: async (): Promise<AppInfo> => ({
    name: "ATOMburn",
    version: "0.55.0-dev",
    platform: "Browser preview",
    architecture: "web",
  }),
  openRepository: async () => undefined,
  copyRepositoryLink: async () => navigator.clipboard?.writeText("https://github.com/WolleKr/ATOMburn"),
  openIssueDraft: async () => ({ status: "copied" }),
  copyErrorDetails: async (details) => navigator.clipboard?.writeText(details),
  writeLog: async () => undefined,
  createProject: async (name) => createProject(name),
  openProject: async () => ({ status: "cancelled" }),
  saveProject: async (project) => ({ status: "ok", project, fileName: `${project.name}.atomburn`, recoveredFrom: "primary" }),
  saveProjectAs: async (project) => ({ status: "ok", project, fileName: `${project.name}.atomburn`, recoveredFrom: "primary" }),
  importDocument: async () => ({ status: "cancelled" }),
  exportArtwork: async (project, format) => ({ status: "ok", fileName: `${project.name}.${format}` }),
  traceImage: async () => { throw new Error("Image tracing is unavailable in browser preview."); },
  openMaterialLibrary: async () => ({ status: "cancelled" }),
  saveMaterialLibrary: async (library:MaterialLibrary) => ({ status: "ok", library, fileName: `${library.name}.atomburn-materials` }),
  executeProject: async () => { throw new Error("Laseraufträge können in der Desktop-App ausgeführt werden."); },
  exportGcode: async (_code, suggestedName) => ({ status: "ok", fileName: `${suggestedName}.gc` }),
  listSerialPorts: async () => [],
  runReadOnlyDiagnostics: async () => ({ status: { camera: "offline", bridge: "disconnected", grbl: "error", detail: "Hardware diagnostics are unavailable in browser preview." }, transcript: [] }),
  exportDiagnostics: async () => ({ status: "ok", fileName: "ATOMburn-diagnostics.json" }),
  getCameraFrame: async () => ({ status: "error", message: "Camera is unavailable in browser preview." }),
  watchCameraPreview: (onUpdate) => {
    const timer = window.setTimeout(() => onUpdate({ status: "offline" }), 0);
    return () => window.clearTimeout(timer);
  },
  getDeviceProfile: async () => ({ host: "192.168.178.71", tcpPort: 23, cameraPath: "/images/snapshot0.jpg" }),
  saveDeviceProfile: async (profile) => profile,
  getCameraCalibration: async () => browserCalibration,
  saveCameraCalibration: async (calibration) => { browserCalibration = validateCalibration(calibration); return browserCalibration; },
  clearCameraCalibration: async () => { browserCalibration = undefined; },
  getCameraLensCalibration: async () => browserLensCalibration,
  saveCameraLensCalibration: async (calibration) => { browserLensCalibration = validateLensCalibration(calibration); return browserLensCalibration; },
  clearCameraLensCalibration: async () => { browserLensCalibration = undefined; },
  getCameraLensCaptures: async () => browserLensCaptures,
  saveCameraLensCaptures: async (captures) => { browserLensCaptures = validateLensCalibrationCaptureSet(captures); return browserLensCaptures; },
  clearCameraLensCaptures: async () => { browserLensCaptures = undefined; },
  exportCameraCalibrationTarget: async () => ({ status: "ok", fileName: "ATOMburn-camera-calibration-target-4x11.pdf" }),
  exportCameraBedAlignmentTarget: async () => ({ status: "ok", fileName: "ATOMburn-camera-bed-alignment-target-400x400-tiled.pdf" }),
  connectMachine: async () => { throw new Error("Real machine control is unavailable in browser preview."); },
  machineAction: async () => { throw new Error("Real machine control is unavailable in browser preview."); },
  getMachineSnapshot: async () => ({ connected: false, state: "Unknown", transcript: [] }),
  disconnectMachine: async () => undefined,
  reportNetworkChange: () => undefined,
  rendererReady: () => undefined
  ,listSystemFonts: async () => [...DEFAULT_FONT_FAMILIES]
};

export function getBridge(): AtomBurnBridge {
  return window.atomBurn ?? browserFallback;
}
