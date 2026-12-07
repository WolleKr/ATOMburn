import { useState } from "react";
import type { EditorCommand, EditorHistory } from "../../../editor/editor-state";
import type { Language } from "../i18n";
import { WorkspaceMenu } from "./WorkspaceMenu";

const labels = {
  en: {
    group: "Group", ungroup: "Ungroup", autoGroup: "Automatically group",
    align: "Align", left: "Align left", centerX: "Align horizontal centers", right: "Align right",
    top: "Align top", centerY: "Align vertical centers", bottom: "Align bottom",
    distribute: "Distribute", distributeX: "Distribute horizontally", distributeY: "Distribute vertically",
    transform: "Transform", mirrorX: "Mirror horizontally", mirrorY: "Mirror vertically",
    rotateRight: "Rotate 90° clockwise", rotateLeft: "Rotate 90° counter-clockwise",
    angle: "Angle (°)", scale: "Scale", applyTransform: "Apply rotation and scale",
    copies: "Arrange copies", columns: "Columns", rows: "Rows", spacing: "Spacing (mm)",
    rectangular: "Rectangular array", circleCopies: "Circle copies", circular: "Circular array", alongPath: "Copy along selected path",
    selection: "Selection", selectLayer: "Select objects on selected layer", origin: "Move selection to origin",
    bedCenter: "Move selection to bed center", outline: "Create rubber-band outline", breakApart: "Break paths apart",
    order: "Order and lock", front: "Bring to front", back: "Send to back", lock: "Lock selected objects", unlock: "Unlock all objects",
    laser: "Laser position", moveLaser: "Move laser to selection center", moveHelp: "Laser off during movement."
  },
  de: {
    group: "Gruppieren", ungroup: "Gruppe auflösen", autoGroup: "Automatisch gruppieren",
    align: "Ausrichten", left: "Linksbündig", centerX: "Horizontal zentrieren", right: "Rechtsbündig",
    top: "Oben ausrichten", centerY: "Vertikal zentrieren", bottom: "Unten ausrichten",
    distribute: "Verteilen", distributeX: "Horizontal verteilen", distributeY: "Vertikal verteilen",
    transform: "Transformieren", mirrorX: "Horizontal spiegeln", mirrorY: "Vertikal spiegeln",
    rotateRight: "90° im Uhrzeigersinn", rotateLeft: "90° gegen den Uhrzeigersinn",
    angle: "Winkel (°)", scale: "Skalierung", applyTransform: "Drehung und Skalierung anwenden",
    copies: "Kopien anordnen", columns: "Spalten", rows: "Zeilen", spacing: "Abstand (mm)",
    rectangular: "Rechteckige Anordnung", circleCopies: "Kopien im Kreis", circular: "Kreisförmige Anordnung", alongPath: "Entlang des Pfads kopieren",
    selection: "Auswahl", selectLayer: "Objekte der Ebene auswählen", origin: "Auswahl zum Nullpunkt",
    bedCenter: "Auswahl zur Arbeitsflächenmitte", outline: "Umriss erstellen", breakApart: "Pfade zerlegen",
    order: "Reihenfolge und Sperren", front: "In den Vordergrund", back: "In den Hintergrund", lock: "Auswahl sperren", unlock: "Alle Objekte entsperren",
    laser: "Laserposition", moveLaser: "Laser zur Mitte der Auswahl fahren", moveHelp: "Laser bleibt während der Fahrt aus."
  }
};

export function ArrangeMenu({ editor, onCommand, canMoveLaser = false, onMoveLaser, label, language }: {
  editor: EditorHistory | null;
  onCommand: (command: EditorCommand) => void;
  canMoveLaser?: boolean;
  onMoveLaser?: () => void;
  label: string;
  language: Language;
}) {
  const count = editor?.present.selectedIds.length ?? 0;
  const [columns, setColumns] = useState(2);
  const [rows, setRows] = useState(2);
  const [spacing, setSpacing] = useState(20);
  const [circleCount, setCircleCount] = useState(6);
  const [angle, setAngle] = useState(0);
  const [scale, setScale] = useState(1);
  const project = editor?.present.project;
  const selected = project?.objects.filter(object => editor?.present.selectedIds.includes(object.id)) ?? [];
  const hasGroup = selected.some(object => object.groupId);
  const hasLocked = Boolean(project?.objects.some(object => object.locked));
  const hasPath = selected.some(object => object.type === "path");
  const hasBreakable = selected.some(object => object.type === "path" && object.pointsMm.length >= 3);
  const hasOutline = selected.some(object => !object.locked);
  const t = labels[language];

  return <WorkspaceMenu className="arrange-menu" label={label}>
    <div className="arrange-menu__column">
      <fieldset>
        <legend>{t.group}</legend>
        <button disabled={count < 2} onClick={() => onCommand({ type: "group" })}>{t.group}</button>
        <button disabled={!hasGroup} onClick={() => onCommand({ type: "ungroup" })}>{t.ungroup}</button>
        <button disabled={count < 2} onClick={() => onCommand({ type: "auto-group" })}>{t.autoGroup}</button>
      </fieldset>
      <fieldset>
        <legend>{t.align}</legend>
        <button disabled={count < 2} onClick={() => onCommand({ type: "align", alignment: "left" })}>{t.left}</button>
        <button disabled={count < 2} onClick={() => onCommand({ type: "align", alignment: "center-x" })}>{t.centerX}</button>
        <button disabled={count < 2} onClick={() => onCommand({ type: "align", alignment: "right" })}>{t.right}</button>
        <button disabled={count < 2} onClick={() => onCommand({ type: "align", alignment: "top" })}>{t.top}</button>
        <button disabled={count < 2} onClick={() => onCommand({ type: "align", alignment: "center-y" })}>{t.centerY}</button>
        <button disabled={count < 2} onClick={() => onCommand({ type: "align", alignment: "bottom" })}>{t.bottom}</button>
      </fieldset>
      <fieldset>
        <legend>{t.distribute}</legend>
        <button disabled={count < 3} onClick={() => onCommand({ type: "distribute", axis: "x" })}>{t.distributeX}</button>
        <button disabled={count < 3} onClick={() => onCommand({ type: "distribute", axis: "y" })}>{t.distributeY}</button>
      </fieldset>
      <fieldset>
        <legend>{t.transform}</legend>
        <button disabled={!count} onClick={() => onCommand({ type: "mirror", axis: "x" })}>{t.mirrorX}</button>
        <button disabled={!count} onClick={() => onCommand({ type: "mirror", axis: "y" })}>{t.mirrorY}</button>
        <button disabled={!count} onClick={() => onCommand({ type: "rotate", degrees: 90 })}>{t.rotateRight}</button>
        <button disabled={!count} onClick={() => onCommand({ type: "rotate", degrees: -90 })}>{t.rotateLeft}</button>
        <label>{t.angle}<input type="number" value={angle} onChange={event => setAngle(Number(event.target.value))}/></label>
        <label>{t.scale}<input type="number" min="0.01" step="0.1" value={scale} onChange={event => setScale(Number(event.target.value))}/></label>
        <button disabled={!count || !Number.isFinite(angle) || !Number.isFinite(scale) || scale <= 0} onClick={() => {
          onCommand({ type: "scale", scaleX: scale, scaleY: scale });
          onCommand({ type: "rotate", degrees: angle });
        }}>{t.applyTransform}</button>
      </fieldset>
    </div>
    <div className="arrange-menu__column">
      <fieldset>
        <legend>{t.copies}</legend>
        <label>{t.columns}<input type="number" min="1" max="100" value={columns} onChange={event => setColumns(Number(event.target.value))}/></label>
        <label>{t.rows}<input type="number" min="1" max="100" value={rows} onChange={event => setRows(Number(event.target.value))}/></label>
        <label>{t.spacing}<input type="number" value={spacing} onChange={event => setSpacing(Number(event.target.value))}/></label>
        <button disabled={!count} onClick={() => onCommand({ type: "array", columns, rows, dxMm: spacing, dyMm: spacing })}>{t.rectangular}</button>
        <label>{t.circleCopies}<input type="number" min="2" max="100" value={circleCount} onChange={event => setCircleCount(Number(event.target.value))}/></label>
        <button disabled={!count} onClick={() => onCommand({ type: "array", mode: "polar", columns: circleCount, rows: 1, dxMm: spacing, dyMm: spacing, angleDeg: 360 / circleCount })}>{t.circular}</button>
        <button disabled={!hasPath || count < 2} onClick={() => onCommand({ type: "array-along-path", copies: circleCount })}>{t.alongPath}</button>
      </fieldset>
      <fieldset>
        <legend>{t.selection}</legend>
        <button disabled={!count} onClick={() => onCommand({ type: "select-layer" })}>{t.selectLayer}</button>
        <button disabled={!count} onClick={() => onCommand({ type: "move-selection", target: "origin" })}>{t.origin}</button>
        <button disabled={!count} onClick={() => onCommand({ type: "move-selection", target: "bed-center" })}>{t.bedCenter}</button>
        <button disabled={!hasOutline} onClick={() => onCommand({ type: "outline" })}>{t.outline}</button>
        <button disabled={!hasBreakable} onClick={() => onCommand({ type: "break-apart" })}>{t.breakApart}</button>
      </fieldset>
      <fieldset>
        <legend>{t.order}</legend>
        <button disabled={!count} onClick={() => onCommand({ type: "reorder", position: "front" })}>{t.front}</button>
        <button disabled={!count} onClick={() => onCommand({ type: "reorder", position: "back" })}>{t.back}</button>
        <button disabled={!count} onClick={() => onCommand({ type: "set-object-locked", locked: true })}>{t.lock}</button>
        <button disabled={!hasLocked} onClick={() => onCommand({ type: "set-object-locked", locked: false })}>{t.unlock}</button>
      </fieldset>
      <fieldset>
        <legend>{t.laser}</legend>
        <button disabled={!canMoveLaser || !count} onClick={onMoveLaser}>{t.moveLaser}</button>
        <small>{t.moveHelp}</small>
      </fieldset>
    </div>
  </WorkspaceMenu>;
}
