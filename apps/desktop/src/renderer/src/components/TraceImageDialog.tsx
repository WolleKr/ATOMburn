import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import type { ImageTraceBoundary, ImageTraceMode, ImageTracePath, ImageTraceRequest, ImageTraceResult } from "../../../domain/image-trace";
import type { ProjectObject } from "../../../domain/project";
import { getBridge } from "../platform";
import type { Translator } from "../i18n";
import "../trace-image-dialog.css";

type RasterObject = Extract<ProjectObject, { type: "raster" }>;

interface Props {
  raster: RasterObject;
  onClose: () => void;
  onApply: (paths: ImageTracePath[], deleteSource: boolean) => void;
  t: Translator;
}

const DEFAULTS = {
  mode: "outline" as ImageTraceMode,
  cutoff: 0,
  threshold: 128,
  ignoreLessThan: 4,
  optimize: 0.2,
  smoothness: 1
};

type Point = { x: number; y: number };

function boundaryBetween(start: Point, end: Point): ImageTraceBoundary {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  return { x, y, width: Math.max(start.x, end.x) - x, height: Math.max(start.y, end.y) - y };
}

export function TraceImageDialog({ raster, onClose, onApply, t }: Props) {
  const [mode, setMode] = useState<ImageTraceMode>(DEFAULTS.mode);
  const [cutoff, setCutoff] = useState(DEFAULTS.cutoff);
  const [threshold, setThreshold] = useState(DEFAULTS.threshold);
  const [ignoreLessThan, setIgnoreLessThan] = useState(DEFAULTS.ignoreLessThan);
  const [optimize, setOptimize] = useState(DEFAULTS.optimize);
  const [smoothness, setSmoothness] = useState(DEFAULTS.smoothness);
  const [deleteSource, setDeleteSource] = useState(false);
  const [fadeImage, setFadeImage] = useState(true);
  const [showPoints, setShowPoints] = useState(false);
  const [boundary, setBoundary] = useState<ImageTraceBoundary>();
  const [draft, setDraft] = useState<ImageTraceBoundary>();
  const [preview, setPreview] = useState<{ request: ImageTraceRequest; result?: ImageTraceResult; error?: string }>();
  const drag = useRef<{ pointerId: number; start: Point }>(null);
  const previewImage = useRef<SVGImageElement>(null);
  const queue = useRef(Promise.resolve());
  const request = useMemo((): ImageTraceRequest => ({
    dataBase64: raster.dataBase64, widthMm: raster.widthMm, heightMm: raster.heightMm,
    mode, cutoff, threshold, ignoreLessThan, optimize, smoothness, boundary
  }), [raster.dataBase64, raster.heightMm, raster.widthMm, mode, cutoff, threshold, ignoreLessThan, optimize, smoothness, boundary]);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      queue.current = queue.current.then(async () => {
        if (!active) return;
        try {
          const result = await getBridge().traceImage(request);
          if (active) setPreview({ request, result });
        } catch (reason) {
          if (active) setPreview({ request, error: reason instanceof Error ? reason.message.replace(/^Error invoking remote method 'trace:image': Error: /, "") : "Trace failed." });
        }
      });
    }, 180);
    return () => { active = false; window.clearTimeout(timer); };
  }, [request]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const result = preview?.result;
  const busy = preview?.request !== request;
  const error = busy ? undefined : preview.error;
  const canApply = Boolean(result?.paths.length) && !busy && !draft;
  const selectedArea = draft ?? boundary;
  const { widthMm: width, heightMm: height } = raster;
  const pointAt = (event: PointerEvent<SVGSVGElement>): Point | undefined => {
    const rect = previewImage.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return;
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    return { x: clamp((event.clientX - rect.left) / rect.width), y: clamp((event.clientY - rect.top) / rect.height) };
  };
  const startBoundary = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || drag.current) return;
    const start = pointAt(event);
    if (!start) return;
    drag.current = { pointerId: event.pointerId, start };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDraft(boundaryBetween(start, start));
  };
  const updateBoundary = (event: PointerEvent<SVGSVGElement>, done: boolean) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    const point = pointAt(event);
    if (point) {
      const next = boundaryBetween(drag.current.start, point);
      if (done) {
        if (next.width >= 0.005 && next.height >= 0.005) setBoundary(next);
      } else setDraft(next);
    }
    if (done) clearDrag();
  };
  const clearDrag = () => { drag.current = null; setDraft(undefined); };

  return <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="trace-dialog" role="dialog" aria-modal="true" aria-labelledby="trace-dialog-title">
      <header className="trace-dialog__header"><h2 id="trace-dialog-title">{t.traceImage}</h2><span className="trace-dialog__count">{result?.paths.length ?? 0} {t.tracePaths}</span></header>
      <div className="trace-dialog__body">
        <div className="trace-preview-pane">
          <div className="trace-preview" aria-busy={busy}>
            <svg viewBox={`0 0 ${width} ${height}`} aria-label={t.tracePreview} onPointerDown={startBoundary} onPointerMove={event => updateBoundary(event, false)} onPointerUp={event => updateBoundary(event, true)} onLostPointerCapture={clearDrag}>
              <rect width={width} height={height} fill="#aeb6bc" aria-hidden="true" />
              <image ref={previewImage} width={width} height={height} href={`data:${raster.mimeType};base64,${raster.dataBase64}`} preserveAspectRatio="none" opacity={fadeImage ? 0.42 : 1} aria-label={raster.name} />
              {result?.paths.map(({ pointsMm, closed }, index) => {
                const points = pointsMm.map(([x, y]) => `${x},${y}`).join(" ");
                return closed ? <polygon key={index} points={points} className="trace-preview__path" /> :
                  <polyline key={index} points={points} className="trace-preview__path" />;
              })}
              {showPoints && result?.paths.map(({ pointsMm }, index) => <path key={index} className="trace-preview__points" d={pointsMm.map(([x, y]) => `M${x},${y}h0`).join(" ")} />)}
              {selectedArea && <rect className="trace-preview__boundary" x={selectedArea.x * width} y={selectedArea.y * height} width={selectedArea.width * width} height={selectedArea.height * height} />}
            </svg>
            {busy ? <span className="trace-preview__busy" role="status">{t.traceBusy}</span> : null}
          </div>
          <div className="trace-preview__controls">
            <label><input type="checkbox" checked={fadeImage} onChange={event => setFadeImage(event.target.checked)} />{t.traceFadeImage}</label>
            <label><input type="checkbox" checked={showPoints} onChange={event => setShowPoints(event.target.checked)} />{t.traceShowPoints}</label>
            <button type="button" disabled={!boundary} onClick={() => setBoundary(undefined)}>{t.traceClearBoundary}</button>
          </div>
        </div>
        <div className="trace-dialog__controls">
          <label><span>{t.traceMode}</span><select value={mode} onChange={(event) => setMode(event.target.value as ImageTraceMode)}><option value="outline">{t.outlineTrace}</option><option value="transparency">{t.transparencyTrace}</option><option value="sketch">{t.sketchTrace}</option></select></label>
          {mode === "outline" && <>
            <label><span>{t.cutoff}<output>{cutoff}</output></span><input type="range" min="0" max="255" value={cutoff} onChange={(event) => setCutoff(Math.min(Number(event.target.value), threshold))}/></label>
            <label><span>{t.threshold}<output>{threshold}</output></span><input type="range" min="0" max="255" value={threshold} onChange={(event) => setThreshold(Math.max(Number(event.target.value), cutoff))}/></label>
          </>}
          <label><span>{t.ignoreLessThan}<output>{ignoreLessThan}</output></span><input type="range" min="0" max="128" value={ignoreLessThan} onChange={(event) => setIgnoreLessThan(Number(event.target.value))}/></label>
          <label><span>{t.optimize}<output>{optimize.toFixed(2)}</output></span><input type="range" min="0" max="1" step="0.05" value={optimize} onChange={(event) => setOptimize(Number(event.target.value))}/></label>
          <label><span>{t.smoothness}<output>{smoothness.toFixed(2)}</output></span><input type="range" min="0" max="1.33" step="0.01" value={smoothness} onChange={(event) => setSmoothness(Number(event.target.value))}/></label>
          <label className="trace-dialog__checkbox"><input type="checkbox" checked={deleteSource} onChange={(event) => setDeleteSource(event.target.checked)}/><span>{t.deleteImageAfterTrace}</span></label>
        </div>
      </div>
      {error ? <p className="trace-dialog__error" role="alert">{error}</p> : null}
      {!busy && !error && result && !result.paths.length ? <p className="trace-dialog__hint">{t.traceNoPaths}</p> : null}
      <footer className="trace-dialog__actions"><button type="button" onClick={onClose}>{t.traceCancel}</button><button type="button" className="trace-dialog__primary" disabled={!canApply} onClick={() => { if (result) onApply(result.paths, deleteSource); }}>{t.traceApply}</button></footer>
    </section>
  </div>;
}
