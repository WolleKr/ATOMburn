import { useId, useMemo } from "react";
import { laserOperations } from "../../../domain/laser-project";
import type { ProjectDocument } from "../../../domain/project";
import type { MachineAction, MachineSnapshot, ProjectLaserAction } from "../../../machine/machine-controller";
import type { Translator } from "../i18n";

export function LaserWorkspace({
  machine, project, pending, feedback, returnHomeAfterJob, onReturnHomeAfterJobChange, onMachineAction, onOpenMachine, onOpenPreview, onProjectAction, t
}: {
  machine?: MachineSnapshot;
  project?: ProjectDocument | null;
  pending?: ProjectLaserAction;
  feedback?: { text: string; error?: boolean };
  returnHomeAfterJob: boolean;
  onReturnHomeAfterJobChange: (enabled: boolean) => void;
  onMachineAction?: (action: MachineAction) => void;
  onOpenMachine?: () => void;
  onOpenPreview?: () => void;
  onProjectAction?: (action: ProjectLaserAction) => void;
  t: Translator;
}) {
  const operations = useMemo(() => project ? laserOperations(project) : [], [project]);
  const statusId = useId();
  const powerId = useId();
  const hasJob = operations.length > 0;
  const hasRaster = operations.some(operation => operation.kind === "image");
  const powered = operations.some(operation => operation.powerPercent > 0);
  const busy = Boolean(pending || machine?.projectAction);
  const connected = Boolean(machine?.connected);
  const state = machine?.state ?? "Unknown";
  const held = state === "Hold" || machine?.job?.state === "held";
  const moving = ["Run", "Jog", "Hold"].includes(state);
  const activeJob = machine?.job?.state === "running";
  const machineBlocker = connected ? state !== "Idle" && t.laserNeedsIdle.replace("{state}", state) : t.laserNeedsConnection;
  const blockers = [
    machineBlocker,
    !hasJob && t.assignLaserLayers,
    hasRaster && t.traceRasterFirst
  ].filter((reason): reason is string => Boolean(reason));
  const needsPower = hasJob && !hasRaster && !powered;
  const frameDisabled = busy || blockers.length > 0;
  const startDisabled = frameDisabled || needsPower;
  const machineFault = connected
    ? ["Alarm", "Door", "Sleep", "Unknown"].includes(state)
    : Boolean(machine?.fault);
  const startDescription = [frameDisabled && statusId, !machineFault && !busy && needsPower && powerId].filter(Boolean).join(" ") || undefined;

  return <section className={machineFault ? "laser-workspace laser-workspace--fault" : "laser-workspace"} aria-label="ATOMSTACK laser">
    <header>
      <span aria-hidden="true" className={connected ? "connection-dot connection-dot--online" : "connection-dot"}/>
      <div>
        <strong>ATOMSTACK X30 Pro</strong>
        <small>{machineFault ? t.laserFault : connected ? state : t.laserOffline}</small>
      </div>
      <button type="button" disabled={connected && (busy || moving)} onClick={onOpenMachine}>{connected ? t.device : machine?.fault ? t.reconnectLaser : t.connectLaser}</button>
    </header>
    <div className="laser-job-controls">
      <button type="button" className="laser-frame-button" disabled={frameDisabled} aria-describedby={frameDisabled ? statusId : undefined} onClick={() => onProjectAction?.("frame")}>{t.frameJob}</button>
      <button type="button" className="laser-start-button" disabled={startDisabled} aria-describedby={startDescription} onClick={() => onProjectAction?.("start")}>{t.startLaser}</button>
      <button type="button" disabled={!connected || machine?.pausing || machine?.projectAction === "frame" || (!held && !activeJob && !moving)} onClick={() => onMachineAction?.({ type: held ? "resume" : "hold" })}>{held ? t.resume : t.pause}</button>
      <button type="button" className="stop-button" disabled={!connected || (!busy && !moving && !activeJob)} onClick={() => onMachineAction?.({ type: "abort" })}>{t.stop}</button>
    </div>
    <label className="laser-return-home">
      <input type="checkbox" checked={returnHomeAfterJob} disabled={busy} onChange={event => onReturnHomeAfterJobChange(event.target.checked)}/>
      {t.returnHomeAfterJob}
    </label>
    {machineFault && <div id={statusId} className="laser-error-message" role="alert">
      <p>{machineBlocker}</p>
      {machine?.fault && <p>{machine.fault}</p>}
    </div>}
    {!machineFault && busy && <p id={statusId} role="status">{machine?.job?.returningHome ? t.returningHome : (pending ?? machine?.projectAction) === "frame" ? t.framingJob : t.runningJob}</p>}
    {!machineFault && busy && machine?.job && <progress aria-label={t.runningJob} value={machine.job.confirmedLines} max={machine.job.totalLines}/>}
    {!machineFault && feedback && !busy && <p className={feedback.error ? "laser-error-message" : undefined} role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
    {!machineFault && !busy && startDisabled && <div className="laser-start-requirements" role="status">
      {blockers.length > 0 && <div id={statusId}>
        {blockers.map(reason => <p key={reason}>{reason}</p>)}
      </div>}
      {needsPower && <p id={powerId}>{t.setLaserPower}</p>}
    </div>}
    <div className="laser-frame-controls">
      <button type="button" disabled={!hasJob || hasRaster || busy} onClick={onOpenPreview}>{t.previewExport}</button>
    </div>
  </section>;
}
