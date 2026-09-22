import { useEffect, useRef, useState } from "react";
import type { ImageTraceMode, ImageTracePath, ImageTraceResult } from "../../../domain/image-trace";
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

export function TraceImageDialog({ raster, onClose, onApply, t }: Props) {
  const [mode, setMode] = useState<ImageTraceMode>(DEFAULTS.mode);
  const [cutoff, setCutoff] = useState(DEFAULTS.cutoff);
  const [threshold, setThreshold] = useState(DEFAULTS.threshold);
  const [ignoreLessThan, setIgnoreLessThan] = useState(DEFAULTS.ignoreLessThan);
  const [optimize, setOptimize] = useState(DEFAULTS.optimize);
  const [smoothness, setSmoothness] = useState(DEFAULTS.smoothness);
  const [deleteSource, setDeleteSource] = useState(false);
  const [result, setResult] = useState<ImageTraceResult>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);

  useEffect(() => {
    const currentGeneration = ++generation.current;
    const timer = window.setTimeout(() => {
      setBusy(true);
      setError(undefined);
      void getBridge().traceImage({ dataBase64: raster.dataBase64, widthMm: raster.widthMm, heightMm: raster.heightMm, mode, cutoff, threshold, ignoreLessThan, optimize, smoothness }).then((next) => {
        if (currentGeneration !== generation.current) return;
        setResult(next);
        setBusy(false);
      }).catch((reason: unknown) => {
        if (currentGeneration !== generation.current) return;
        setError(reason instanceof Error ? reason.message : "Trace failed.");
        setResult(undefined);
        setBusy(false);
      });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [raster.dataBase64, raster.heightMm, raster.widthMm, mode, cutoff, threshold, ignoreLessThan, optimize, smoothness]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const previewPoints = (path: ImageTracePath) => path.pointsMm.map(([x, y]) => `${x},${y}`).join(" ");
  const canApply = Boolean(result?.paths.length) && !busy;

  return <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="trace-dialog" role="dialog" aria-modal="true" aria-labelledby="trace-dialog-title">
      <header className="trace-dialog__header"><div><span className="trace-dialog__eyebrow">{t.trace}</span><h2 id="trace-dialog-title">{t.traceImage}</h2></div><span className="trace-dialog__count">{result?.paths.length ?? 0} paths</span></header>
      <div className="trace-dialog__body">
        <div className="trace-preview" style={{ aspectRatio: `${raster.widthMm} / ${raster.heightMm}` }} aria-label={t.tracePreview}>
          <img src={`data:${raster.mimeType};base64,${raster.dataBase64}`} alt={raster.name}/>
          <svg viewBox={`0 0 ${raster.widthMm} ${raster.heightMm}`} preserveAspectRatio="none" aria-hidden="true">
            {result?.paths.map((path, index) => <polyline key={index} points={previewPoints(path)} className="trace-preview__path"/>) }
          </svg>
          {busy ? <span className="trace-preview__busy">{t.traceBusy}</span> : null}
        </div>
        <div className="trace-dialog__controls">
          <label><span>{t.traceMode}</span><select value={mode} onChange={(event) => setMode(event.target.value as ImageTraceMode)}><option value="outline">{t.outlineTrace}</option><option value="transparency">{t.transparencyTrace}</option><option value="sketch">{t.sketchTrace}</option></select></label>
          <label><span>{t.cutoff}<output>{cutoff}</output></span><input type="range" min="0" max="255" value={cutoff} onChange={(event) => setCutoff(Math.min(Number(event.target.value), threshold))}/></label>
          <label><span>{t.threshold}<output>{threshold}</output></span><input type="range" min="0" max="255" value={threshold} onChange={(event) => setThreshold(Math.max(Number(event.target.value), cutoff))}/></label>
          <label><span>{t.ignoreLessThan}<output>{ignoreLessThan}</output></span><input type="range" min="0" max="128" value={ignoreLessThan} onChange={(event) => setIgnoreLessThan(Number(event.target.value))}/></label>
          <label><span>{t.optimize}<output>{optimize.toFixed(2)}</output></span><input type="range" min="0" max="1" step="0.05" value={optimize} onChange={(event) => setOptimize(Number(event.target.value))}/></label>
          <label><span>{t.smoothness}<output>{smoothness.toFixed(2)}</output></span><input type="range" min="0" max="1.33" step="0.05" value={smoothness} onChange={(event) => setSmoothness(Number(event.target.value))}/></label>
          <label className="trace-dialog__checkbox"><input type="checkbox" checked={deleteSource} onChange={(event) => setDeleteSource(event.target.checked)}/><span>{t.deleteImageAfterTrace}</span></label>
        </div>
      </div>
      {error ? <p className="trace-dialog__error" role="alert">{error}</p> : null}
      {!busy && !error && result && !result.paths.length ? <p className="trace-dialog__hint">{t.traceNoPaths}</p> : null}
      <footer className="trace-dialog__actions"><button type="button" onClick={onClose}>{t.traceCancel}</button><button type="button" className="trace-dialog__primary" disabled={!canApply} onClick={() => { if (result) onApply(result.paths, deleteSource); }}>{t.traceApply}</button></footer>
    </section>
  </div>;
}
