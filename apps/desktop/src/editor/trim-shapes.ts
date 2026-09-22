import { applyTransform, type Transform } from "../domain/project-geometry.js";
import type { ProjectDocument, ProjectObject } from "../domain/project.js";

export type TrimPoint = [number, number];
export const TRIM_TOLERANCE_MM = 0.01;
export type TrimSegment = { objectId: string; segmentIndex: number; a: TrimPoint; b: TrimPoint; deleteObject?: boolean };
export interface TrimShapesSnapshot { project: ProjectDocument; selectedIds: string[]; selectionOrder?: string[]; }

const identity: Transform = [1, 0, 0, 1, 0, 0];
type Polyline = { points: TrimPoint[]; closed: boolean };
type PathModel = Polyline & { lengths: number[]; cumulative: number[]; total: number };
type Intersection = { t: number; point: TrimPoint };

function distance(a: TrimPoint, b: TrimPoint): number { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
function subtract(a: TrimPoint, b: TrimPoint): TrimPoint { return [a[0] - b[0], a[1] - b[1]]; }
function add(a: TrimPoint, b: TrimPoint): TrimPoint { return [a[0] + b[0], a[1] + b[1]]; }
function scale(a: TrimPoint, factor: number): TrimPoint { return [a[0] * factor, a[1] * factor]; }
function cross(a: TrimPoint, b: TrimPoint): number { return a[0] * b[1] - a[1] * b[0]; }
function samePoint(a: TrimPoint, b: TrimPoint): boolean { return distance(a, b) <= TRIM_TOLERANCE_MM; }

function cleanPoints(points: TrimPoint[], closed: boolean): TrimPoint[] {
  const result: TrimPoint[] = [];
  for (const point of points) if (!result.length || !samePoint(result[result.length - 1]!, point)) result.push([point[0], point[1]]);
  if (closed && result.length > 1 && samePoint(result[0]!, result[result.length - 1]!)) result.pop();
  return result;
}

function objectPolyline(object: ProjectObject): Polyline | undefined {
  if (object.type === "path") {
    const points = cleanPoints(object.pointsMm.map((point) => applyTransform(object.transform, point)), object.closed);
    return points.length >= (object.closed ? 3 : 2) ? { points, closed: object.closed } : undefined;
  }
  if (object.type === "rectangle") {
    const points: TrimPoint[] = [[0, 0], [object.widthMm, 0], [object.widthMm, object.heightMm], [0, object.heightMm]];
    return { points: points.map((point) => applyTransform(object.transform, point)), closed: true };
  }
  if (object.type === "ellipse") {
    const points = Array.from({ length: 96 }, (_, index) => {
      const angle = index / 96 * Math.PI * 2;
      return applyTransform(object.transform, [Math.cos(angle) * object.radiusXMm, Math.sin(angle) * object.radiusYMm]);
    });
    return { points, closed: true };
  }
  return undefined;
}

function segments(polyline: Polyline): Array<[TrimPoint, TrimPoint]> {
  const result: Array<[TrimPoint, TrimPoint]> = [];
  for (let index = 0; index < polyline.points.length - 1; index++) result.push([polyline.points[index]!, polyline.points[index + 1]!]);
  if (polyline.closed) result.push([polyline.points.at(-1)!, polyline.points[0]!]);
  return result;
}

function makeModel(polyline: Polyline): PathModel {
  const pathSegments = segments(polyline), lengths = pathSegments.map(([a, b]) => distance(a, b)), cumulative = [0];
  for (const length of lengths) cumulative.push(cumulative.at(-1)! + length);
  return { ...polyline, lengths, cumulative, total: cumulative.at(-1)! };
}

function pointAt(model: PathModel, position: number): TrimPoint {
  if (model.total <= TRIM_TOLERANCE_MM) return model.points[0]!;
  const normalized = model.closed ? ((position % model.total) + model.total) % model.total : Math.max(0, Math.min(model.total, position));
  if (!model.closed && normalized >= model.total - TRIM_TOLERANCE_MM) return model.points.at(-1)!;
  const index = Math.min(model.lengths.length - 1, Math.max(0, model.lengths.findIndex((_, candidate) => normalized <= model.cumulative[candidate + 1]! + TRIM_TOLERANCE_MM)));
  const start = model.cumulative[index]!, length = model.lengths[index]!, ratio = length > TRIM_TOLERANCE_MM ? Math.max(0, Math.min(1, (normalized - start) / length)) : 0;
  const [a, b] = segments(model)[index]!;
  return add(a, scale(subtract(b, a), ratio));
}

function pointsBetween(model: PathModel, start: number, end: number): TrimPoint[] {
  if (end - start <= TRIM_TOLERANCE_MM) return [];
  const result: TrimPoint[] = [pointAt(model, start)], period = model.closed ? model.total : Infinity;
  for (const vertex of model.cumulative.slice(1, -1)) for (let cycle = -1; cycle <= 2; cycle++) {
    const candidate = vertex + cycle * period;
    if (candidate > start + TRIM_TOLERANCE_MM && candidate < end - TRIM_TOLERANCE_MM) result.push(pointAt(model, candidate));
  }
  result.push(pointAt(model, end));
  return cleanPoints(result, false);
}

function segmentIntersection(a: TrimPoint, b: TrimPoint, c: TrimPoint, d: TrimPoint): TrimPoint | undefined {
  const r = subtract(b, a), s = subtract(d, c), denominator = cross(r, s);
  if (Math.abs(denominator) <= TRIM_TOLERANCE_MM * TRIM_TOLERANCE_MM) return undefined;
  const qMinusP = subtract(c, a), t = cross(qMinusP, s) / denominator, u = cross(qMinusP, r) / denominator;
  const tTolerance = TRIM_TOLERANCE_MM / Math.max(1, distance(a, b)), uTolerance = TRIM_TOLERANCE_MM / Math.max(1, distance(c, d));
  if (t < -tTolerance || t > 1 + tTolerance || u < -uTolerance || u > 1 + uTolerance) return undefined;
  return add(a, scale(r, Math.max(0, Math.min(1, t))));
}

function projectParameter(point: TrimPoint, a: TrimPoint, b: TrimPoint): number {
  const delta = subtract(b, a), lengthSquared = delta[0] ** 2 + delta[1] ** 2;
  if (lengthSquared <= TRIM_TOLERANCE_MM * TRIM_TOLERANCE_MM) return 0;
  return Math.max(0, Math.min(1, ((point[0] - a[0]) * delta[0] + (point[1] - a[1]) * delta[1]) / lengthSquared));
}

function distanceToSegment(point: TrimPoint, a: TrimPoint, b: TrimPoint): number {
  const t = projectParameter(point, a, b);
  return distance(point, add(a, scale(subtract(b, a), t)));
}

function isVector(object: ProjectObject): boolean { return object.type === "path" || object.type === "rectangle" || object.type === "ellipse"; }

function usableObjects(snapshot: TrimShapesSnapshot, targetId: string): ProjectObject[] {
  const layers = new Map(snapshot.project.layers.map((layer) => [layer.id, layer]));
  return snapshot.project.objects.filter((object) => {
    const layer = layers.get(object.layerId);
    return object.id !== targetId && isVector(object) && !object.groupId && !object.locked && layer?.visible && !layer.locked;
  });
}

function intersectionsForSegment(snapshot: TrimShapesSnapshot, targetId: string, segmentIndex: number): Intersection[] {
  const target = snapshot.project.objects.find((object) => object.id === targetId), targetPolyline = target && objectPolyline(target);
  if (!targetPolyline) return [];
  const targetSegment = segments(targetPolyline)[segmentIndex];
  if (!targetSegment) return [];
  const [a, b] = targetSegment, result: Intersection[] = [];
  for (const other of usableObjects(snapshot, targetId)) {
    const otherPolyline = objectPolyline(other);
    if (!otherPolyline) continue;
    for (const [c, d] of segments(otherPolyline)) {
      const point = segmentIntersection(a, b, c, d);
      if (!point) continue;
      const t = projectParameter(point, a, b), endpointTolerance = TRIM_TOLERANCE_MM / Math.max(1, distance(a, b));
      if (t <= endpointTolerance || t >= 1 - endpointTolerance) continue;
      if (!result.some((candidate) => Math.abs(candidate.t - t) <= endpointTolerance)) result.push({ t, point });
    }
  }
  return result.sort((left, right) => left.t - right.t);
}

function hasAnyIntersection(snapshot: TrimShapesSnapshot, targetId: string): boolean {
  const target = snapshot.project.objects.find((object) => object.id === targetId), polyline = target && objectPolyline(target);
  return Boolean(polyline && segments(polyline).some((_, index) => intersectionsForSegment(snapshot, targetId, index).length > 0));
}

function candidateFor(snapshot: TrimShapesSnapshot, objectId: string, segmentIndex: number, point?: TrimPoint): TrimSegment | undefined {
  const object = snapshot.project.objects.find((item) => item.id === objectId), polyline = object && objectPolyline(object);
  if (!object || !polyline || object.groupId || !Number.isInteger(segmentIndex)) return undefined;
  const targetSegment = segments(polyline)[segmentIndex];
  if (!targetSegment) return undefined;
  const [a, b] = targetSegment, intersections = intersectionsForSegment(snapshot, objectId, segmentIndex);
  if (!intersections.length) return { objectId, segmentIndex, a, b, deleteObject: !hasAnyIntersection(snapshot, objectId) };
  const clickT = projectParameter(point ?? add(a, scale(subtract(b, a), 0.5)), a, b), limits = [0, ...intersections.map(({ t }) => t), 1];
  let interval = limits.findIndex((limit, index) => clickT >= limit - 1e-9 && clickT <= (limits[index + 1] ?? 1) + 1e-9);
  if (interval < 0 || interval >= limits.length - 1) interval = limits.length - 2;
  return { objectId, segmentIndex, a: add(a, scale(subtract(b, a), limits[interval]!)), b: add(a, scale(subtract(b, a), limits[interval + 1]!)) };
}

export function findTrimSegment(project: ProjectDocument, point: TrimPoint, visibleLayers: Set<string>, lockedLayers: Set<string>, toleranceMm = 8): TrimSegment | undefined {
  const snapshot: TrimShapesSnapshot = { project, selectedIds: [] };
  let best: TrimSegment | undefined, bestDistance = toleranceMm;
  for (const object of project.objects) {
    if (!isVector(object) || object.groupId || object.locked || lockedLayers.has(object.layerId) || !visibleLayers.has(object.layerId)) continue;
    const polyline = objectPolyline(object);
    if (!polyline) continue;
    const objectSegments = segments(polyline);
    for (let index = 0; index < objectSegments.length; index++) {
      const [a, b] = objectSegments[index]!, distanceToLine = distanceToSegment(point, a, b);
      if (distanceToLine >= bestDistance) continue;
      const candidate = candidateFor(snapshot, object.id, index, point);
      if (!candidate) continue;
      bestDistance = distanceToLine;
      best = candidate;
    }
  }
  return best;
}

function uniqueId(used: Set<string>, prefix: string): string {
  let suffix = 1, id = `${prefix}-${suffix}`;
  while (used.has(id)) id = `${prefix}-${++suffix}`;
  used.add(id);
  return id;
}

function replacementObject(object: ProjectObject, points: TrimPoint[], id: string): ProjectObject {
  const base = { ...object } as Record<string, unknown>;
  for (const key of ["type", "widthMm", "heightMm", "cornerRadiusMm", "radiusXMm", "radiusYMm"]) delete base[key];
  return { ...base, id, name: `${object.name} trim${id === object.id ? "" : " 2"}`, type: "path", closed: false, pointsMm: points, transform: identity, groupId: undefined } as ProjectObject;
}

export function applyTrimPath(snapshot: TrimShapesSnapshot, objectId: string, segmentIndex: number, clickPoint?: TrimPoint): TrimShapesSnapshot {
  const object = snapshot.project.objects.find((item) => item.id === objectId), layer = object && snapshot.project.layers.find((candidate) => candidate.id === object.layerId), polyline = object && objectPolyline(object);
  if (!object || !polyline || object.groupId || object.locked || !layer || !layer.visible || layer.locked) return snapshot;
  const model = makeModel(polyline), targetSegments = segments(polyline), candidate = targetSegments[segmentIndex] && candidateFor(snapshot, objectId, segmentIndex, clickPoint);
  if (!candidate) return snapshot;
  if (candidate.deleteObject) {
    return { project: { ...snapshot.project, objects: snapshot.project.objects.filter((item) => item.id !== objectId), operations: snapshot.project.operations.map((operation) => ({ ...operation, objectIds: operation.objectIds.filter((id) => id !== objectId) })) }, selectedIds: [], selectionOrder: [] };
  }
  const [segmentStart, segmentEnd] = targetSegments[segmentIndex]!, segmentLength = distance(segmentStart, segmentEnd);
  const startT = projectParameter(candidate.a, segmentStart, segmentEnd), endT = projectParameter(candidate.b, segmentStart, segmentEnd);
  const removeStart = model.cumulative[segmentIndex]! + startT * segmentLength, removeEnd = model.cumulative[segmentIndex]! + endT * segmentLength;
  const ranges: Array<[number, number]> = model.closed ? [[removeEnd, model.total + removeStart]] : [[0, removeStart], [removeEnd, model.total]];
  const remaining = ranges.map(([start, end]) => pointsBetween(model, start, end)).filter((points) => points.length >= 2);
  const used = new Set(snapshot.project.objects.map((item) => item.id)), ids = remaining.map((_, index) => index === 0 ? object.id : uniqueId(used, `${object.id}-trim`));
  const created = remaining.map((points, index) => replacementObject(object, points, ids[index]!)), replacements = new Map([[objectId, ids]]);
  const objects = snapshot.project.objects.flatMap((item) => item.id === objectId ? created : [item]);
  const operations = snapshot.project.operations.map((operation) => ({ ...operation, objectIds: operation.objectIds.flatMap((id) => replacements.get(id) ?? [id]) }));
  return { project: { ...snapshot.project, objects, operations }, selectedIds: ids, selectionOrder: ids };
}
