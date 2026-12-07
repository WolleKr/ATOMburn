import { useEffect, useRef, useState } from "react";
import offlineCamera from "../../../../assets/lasercam-offline.webp";
import type { MachineSnapshot } from "../../../machine/machine-controller";
import type { CameraPreviewUpdate } from "../../../shared/contracts";
import type { Translator } from "../i18n";
import { getBridge } from "../platform";

export function CameraWorkspacePanel({ machine, t }: { machine?: MachineSnapshot; t: Translator }) {
  const [preview, setPreview] = useState<CameraPreviewUpdate>();
  const [paused, setPaused] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [stopPending, setStopPending] = useState(false);
  const [stopMessage, setStopMessage] = useState<string>();
  const expandedCloseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (paused) return;
    return getBridge().watchCameraPreview(update => {
      setPreview(current => current?.status === "offline" && update.status === "offline" ? current : update);
    });
  }, [paused]);

  useEffect(() => {
    if (!expanded) return;
    expandedCloseRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [expanded]);

  const motionActive = Boolean(
    machine?.connected &&
      (machine.projectAction || new Set(["Run", "Jog", "Hold"]).has(machine.state) ||
        new Set(["running", "held"]).has(machine.job?.state ?? ""))
  );

  const triggerEmergencyStop = async () => {
    if (!motionActive || stopPending) return;
    setStopPending(true);
    setStopMessage("Stopping the machine…");
    try {
      await getBridge().machineAction({ type: "abort" });
      setStopMessage("Stop sent · reconnect and re-home before motion.");
    } catch (error) {
      setStopMessage(`${error instanceof Error ? error.message : "Emergency stop failed."} Use the physical emergency stop if danger exists.`);
    } finally {
      setStopPending(false);
    }
  };

  const image = preview?.status === "stream" || preview?.status === "snapshot" ? preview.dataUrl : undefined;
  const cameraStatus = paused ? t.cameraPaused : !preview ? t.cameraConnecting :
    preview.status === "stream" ? t.cameraLive : preview.status === "snapshot" ? t.cameraSnapshots : t.cameraOffline;
  const statusDot = `camera-live-dot camera-live-dot--${image && !paused ? "online" : "offline"}`;
  const cameraImage = (
    <img src={image ?? offlineCamera} alt={image ? t.cameraImage : t.cameraIllustration} />
  );
  const togglePause = () => {
    if (paused) setPreview(undefined);
    setPaused(!paused);
  };
  const emergencyStopButton = (expandedButton = false) => (
    <button
      className={`camera-emergency-stop${expandedButton ? " camera-emergency-stop--expanded" : ""}`}
      type="button"
      disabled={!motionActive || stopPending}
      onClick={() => void triggerEmergencyStop()}
      title="Stop the job or machine motion"
    >
      <span className="camera-emergency-stop__icon" aria-hidden="true">!</span>
      <span>{stopPending ? "Stopping…" : "Stop machine"}</span>
    </button>
  );

  return (
    <aside className="camera-workspace" aria-label="Camera workspace">
      <header>
        <strong>LaserCam</strong>
        <span className={statusDot} aria-hidden="true" />
      </header>
      <div className="camera-workspace__image">{cameraImage}</div>
      <p role="status">{cameraStatus}</p>
      <div className="camera-workspace__actions">
        <button type="button" onClick={togglePause}>{paused ? t.resume : t.pause}</button>
        <button className="camera-expand-button" type="button" onClick={() => setExpanded(true)} aria-haspopup="dialog">⤢ {t.cameraEnlarge}</button>
      </div>
      <div className="camera-workspace__safety">
        <div>{emergencyStopButton()}</div>
      </div>
      {stopMessage ? <p className="camera-workspace__stop-message" role="status">{stopMessage}</p> : null}
      {expanded ? (
        <div className="camera-viewer-backdrop">
          <section className="camera-viewer" role="dialog" aria-modal="true" aria-labelledby="camera-viewer-title">
            <header className="camera-viewer__header">
              <h2 id="camera-viewer-title">LaserCam</h2>
              <button ref={expandedCloseRef} type="button" onClick={() => setExpanded(false)}>{t.close}</button>
            </header>
            <div className="camera-viewer__body">
              <div className="camera-viewer__frame">{cameraImage}</div>
              <aside className="camera-viewer__controls">
                <div className="camera-viewer__status"><span className={statusDot} aria-hidden="true" /><strong>{cameraStatus}</strong></div>
                {emergencyStopButton(true)}
                {stopMessage ? <span className="camera-viewer__stop-message" role="status">{stopMessage}</span> : null}
              </aside>
            </div>
          </section>
        </div>
      ) : null}
    </aside>
  );
}
