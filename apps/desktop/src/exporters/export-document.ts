import { applyTransform, type ProjectDocument, type ProjectObject, type Transform } from "../domain/project.js";

export const ARTWORK_EXPORT_FORMATS = ["svg", "lbrn2", "dxf", "stl"] as const;
export type ArtworkExportFormat = typeof ARTWORK_EXPORT_FORMATS[number];

export function isArtworkExportFormat(value: unknown): value is ArtworkExportFormat {
  return ARTWORK_EXPORT_FORMATS.some(format => value === format);
}

export interface ArtworkExportOptions {
  /** STL extrusion height in millimetres. SVG and DXF ignore this value. */
  stlThicknessMm?: number;
}

export interface ArtworkExportResult {
  format: ArtworkExportFormat;
  content: string;
  warnings: string[];
}

type Point = [number, number];

function number(value: number): string {
  const normalized = Math.abs(value) < 1e-9 ? 0 : value;
  return Number(normalized.toFixed(6)).toString();
}

function xml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

function matrix(transform: Transform): string {
  return `matrix(${transform.map(number).join(" ")})`;
}

function localRectangle(object: Extract<ProjectObject, { type: "rectangle" }>): Point[] {
  const radius = Math.min(object.cornerRadiusMm, object.widthMm / 2, object.heightMm / 2);
  if (radius <= 0) return [[0, 0], [object.widthMm, 0], [object.widthMm, object.heightMm], [0, object.heightMm]];
  const points: Point[] = [];
  const corners: Array<[number, number, number]> = [
    [radius, radius, Math.PI],
    [object.widthMm - radius, radius, -Math.PI / 2],
    [object.widthMm - radius, object.heightMm - radius, 0],
    [radius, object.heightMm - radius, Math.PI / 2]
  ];
  for (const [cx, cy, start] of corners) {
    for (let step = 0; step <= 8; step++) {
      const angle = start + Math.PI / 2 * step / 8;
      points.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]);
    }
  }
  return points.slice(0, -1);
}

function ellipsePoints(object: Extract<ProjectObject, { type: "ellipse" }>, count = 64): Point[] {
  return Array.from({ length: count }, (_, index) => {
    const angle = index / count * Math.PI * 2;
    return [Math.cos(angle) * object.radiusXMm, Math.sin(angle) * object.radiusYMm];
  });
}

function transformed(points: Point[], transform: Transform): Point[] {
  return points.map((point) => applyTransform(transform, point));
}

function objectPoints(object: ProjectObject, count = 64): Point[] | undefined {
  if (object.type === "rectangle") return transformed(localRectangle(object), object.transform);
  if (object.type === "ellipse") return transformed(ellipsePoints(object, count), object.transform);
  if (object.type === "path") return transformed(object.pointsMm, object.transform);
  return undefined;
}

function visibleVectorObjects(project: ProjectDocument): ProjectObject[] {
  const visibleLayers = new Set(project.layers.filter((layer) => layer.visible).map((layer) => layer.id));
  return project.objects.filter((object) => visibleLayers.has(object.layerId));
}

function layerName(project: ProjectDocument, object: ProjectObject): string {
  const layer = project.layers.find((candidate) => candidate.id === object.layerId);
  return layer?.name.trim() || "Layer 1";
}

function svgPath(points: Point[], closed: boolean): string {
  const first = points[0];
  if (!first) return "";
  return `M ${number(first[0])} ${number(first[1])} ${points.slice(1).map(([x, y]) => `L ${number(x)} ${number(y)}`).join(" ")}${closed ? " Z" : ""}`;
}

function exportSvg(project: ProjectDocument): ArtworkExportResult {
  const warnings: string[] = [];
  const body: string[] = [];
  body.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" version="1.1" width="${number(project.machine.widthMm)}mm" height="${number(project.machine.heightMm)}mm" viewBox="0 0 ${number(project.machine.widthMm)} ${number(project.machine.heightMm)}">`);
  body.push(`  <title>${xml(project.name)}</title>`);
  body.push(`  <g id="atomburn-coordinate-system" transform="translate(0 ${number(project.machine.heightMm)}) scale(1 -1)">`);
  for (const layer of project.layers) {
    if (!layer.visible) continue;
    body.push(`    <g id="${xml(layer.id)}" inkscape:label="${xml(layer.name)}" data-layer="${xml(layer.name)}">`);
    for (const object of project.objects.filter((candidate) => candidate.layerId === layer.id)) {
      const stroke = layer.color ?? "#000000";
      const transform = matrix(object.transform);
      if (object.type === "rectangle") {
        body.push(`      <rect id="${xml(object.id)}" x="0" y="0" width="${number(object.widthMm)}" height="${number(object.heightMm)}" rx="${number(object.cornerRadiusMm)}" fill="none" stroke="${stroke}" stroke-width="0.1" transform="${transform}"/>`);
      } else if (object.type === "ellipse") {
        body.push(`      <ellipse id="${xml(object.id)}" cx="0" cy="0" rx="${number(object.radiusXMm)}" ry="${number(object.radiusYMm)}" fill="none" stroke="${stroke}" stroke-width="0.1" transform="${transform}"/>`);
      } else if (object.type === "path") {
        body.push(`      <path id="${xml(object.id)}" d="${svgPath(object.pointsMm, object.closed)}" fill="none" stroke="${stroke}" stroke-width="0.1" transform="${transform}"/>`);
      } else if (object.type === "text") {
        const textTransform = `${transform} translate(0 ${number(object.fontSizeMm)}) scale(1 -1)`;
        body.push(`      <text id="${xml(object.id)}" x="0" y="${number(object.fontSizeMm)}" font-family="${xml(object.fontFamily)}" font-size="${number(object.fontSizeMm)}" text-anchor="${object.alignment === "center" ? "middle" : object.alignment === "right" ? "end" : "start"}" fill="${stroke}" transform="${textTransform}">${xml(object.text)}</text>`);
        if (object.curveRadiusMm) warnings.push(`Text “${object.name}” was exported as straight SVG text; curved text paths are not portable.`);
      } else if (object.type === "raster") {
        body.push(`      <image id="${xml(object.id)}" href="data:${object.mimeType};base64,${object.dataBase64}" width="${number(object.widthMm)}" height="${number(object.heightMm)}" preserveAspectRatio="none" transform="${transform}"/>`);
      }
    }
    body.push("    </g>");
  }
  body.push("  </g>", "</svg>", "");
  return { format: "svg", content: body.join("\n"), warnings };
}

function dxfLayerName(value: string): string {
  return value.replace(/[^a-zA-Z0-9_$-]/g, "_").slice(0, 200) || "Layer_1";
}

function dxfPolyline(points: Point[], layer: string, closed: boolean): string[] {
  const lines = ["0", "LWPOLYLINE", "8", layer, "90", String(points.length), "70", closed ? "1" : "0"];
  for (const [x, y] of points) lines.push("10", number(x), "20", number(y));
  return lines;
}

function exportDxf(project: ProjectDocument): ArtworkExportResult {
  const warnings: string[] = [];
  const visibleLayers = project.layers.filter((candidate) => candidate.visible);
  const lines = ["0", "SECTION", "2", "HEADER", "9", "$ACADVER", "1", "AC1015", "9", "$INSUNITS", "70", "4", "0", "ENDSEC", "0", "SECTION", "2", "TABLES", "0", "TABLE", "2", "LAYER", "70", String(visibleLayers.length)];
  for (const layer of visibleLayers) {
    lines.push("0", "LAYER", "2", dxfLayerName(layer.name), "70", "0", "62", "7", "6", "CONTINUOUS");
  }
  lines.push("0", "ENDTAB", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES");
  let entityCount = 0;
  for (const object of visibleVectorObjects(project)) {
    const layer = dxfLayerName(layerName(project, object));
    const points = objectPoints(object);
    if (points) {
      lines.push(...dxfPolyline(points, layer, object.type === "path" ? object.closed : true));
      entityCount++;
    } else if (object.type === "text") {
      const [a, b] = object.transform;
      const scale = Math.hypot(a, b) || 1;
      const rotation = Math.atan2(b, a) * 180 / Math.PI;
      lines.push("0", "TEXT", "8", layer, "10", number(object.transform[4]), "20", number(object.transform[5]), "40", number(object.fontSizeMm * scale), "1", object.text.replace(/[\r\n]/g, " "), "50", number(rotation));
      entityCount++;
      if (object.curveRadiusMm) warnings.push(`Text “${object.name}” was exported as straight DXF text; curved text paths are not portable.`);
    } else if (object.type === "raster") {
      warnings.push(`Raster “${object.name}” was skipped because DXF has no embedded raster representation.`);
    }
  }
  if (!entityCount) throw new Error("The project contains no visible vector geometry that can be exported to DXF.");
  lines.push("0", "ENDSEC", "0", "EOF", "");
  return { format: "dxf", content: lines.join("\n"), warnings };
}

function exportLightBurn(project: ProjectDocument): ArtworkExportResult {
  const warnings: string[] = [];
  const layers = new Map(project.layers.map(layer => [layer.id, layer]));
  type Operation = ProjectDocument["operations"][number];
  const assignments = new Map<string, Operation[]>();
  for (const operation of project.operations) {
    if (operation.kind === "image") continue;
    for (const id of new Set(operation.objectIds)) {
      const operations = assignments.get(id) ?? [];
      operations.push(operation);
      assignments.set(id, operations);
    }
  }

  const settings = new Map<string, { type: "Cut" | "Scan"; index: number; values: Record<string, string | number> }>();
  const shapes: string[] = [];
  const groups = new Map<string, string[]>();
  for (const object of project.objects) {
    const points = objectPoints(object);
    if (!points) {
      warnings.push(`„${object.name}“: Als Vektor nachzeichnen oder als Pfad übernehmen, um das Objekt in LightBurn zu verwenden.`);
      continue;
    }
    const layer = layers.get(object.layerId);
    const closed = object.type !== "path" || object.closed;
    const vertices = closed && points.length > 2 && points[0]!.every((value, index) => value === points.at(-1)![index])
      ? points.slice(0, -1) : points;
    const vertList = vertices.map(([x, y]) => `V${number(x)} ${number(y)}c0x1c1x1`).join("");
    const primList = vertices.slice(1).map((_, index) => `L${index} ${index + 1}`).join("") + (closed ? `L${vertices.length - 1} 0` : "");

    for (const operation of assignments.get(object.id) ?? [undefined]) {
      const key = `${object.layerId}:${operation?.id ?? ""}`;
      let cut = settings.get(key);
      if (!cut) {
        const index = settings.size;
        if (index >= 30) throw new Error("LightBurn unterstützt höchstens 30 Bearbeitungsebenen. Fasse Ebenen oder Bearbeitungen zusammen.");
        const power = operation?.powerPercent ?? 0;
        cut = {
          index,
          type: operation?.kind === "fill" ? "Scan" : "Cut",
          values: {
            index, name: operation?.name ?? layer?.name ?? "Layer",
            speed: (operation?.speedMmPerMin ?? 1000) / 60,
            minPower: power, maxPower: power, numPasses: operation?.passes ?? 1,
            doOutput: Number(Boolean(operation?.enabled && layer?.visible && power > 0)),
            hide: Number(layer?.visible === false), priority: index,
            ...(operation?.kind === "fill" ? { interval: operation.lineSpacingMm } : {})
          }
        };
        settings.set(key, cut);
      }
      const shape = `<Shape Type="Path" CutIndex="${cut.index}"><XForm>1 0 0 1 0 0</XForm><VertList>${vertList}</VertList><PrimList>${primList}</PrimList></Shape>`;
      if (object.groupId) {
        const group = groups.get(object.groupId) ?? [];
        group.push(shape);
        groups.set(object.groupId, group);
      } else {
        shapes.push(shape);
      }
    }
  }
  if (!shapes.length && !groups.size && warnings.length) throw new Error("Für den LightBurn-Export sind Vektoren erforderlich. Bilder nachzeichnen und Text in Pfade umwandeln.");
  for (const group of groups.values()) {
    shapes.push(`<Shape Type="Group"><XForm>1 0 0 1 0 0</XForm><Children>${group.join("")}</Children></Shape>`);
  }
  const cuts = Array.from(settings.values(), ({ type, values }) => {
    const fields = Object.entries(values).map(([field, value]) => `<${field} Value="${typeof value === "number" ? number(value) : xml(value)}"/>`).join("");
    return `<CutSetting type="${type}">${fields}</CutSetting>`;
  });
  const content = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<LightBurnProject AppVersion="2.0.00" FormatVersion="1" MaterialHeight="0" MirrorX="False" MirrorY="False">',
    ...cuts, ...shapes, "</LightBurnProject>", ""
  ].join("\n");
  return { format: "lbrn2", content, warnings };
}

function area(points: Point[]): number {
  return points.reduce((sum, point, index) => {
    const next = points[(index + 1) % points.length]!;
    return sum + point[0] * next[1] - next[0] * point[1];
  }, 0) / 2;
}

function cross(a: Point, b: Point, c: Point): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function inside(point: Point, a: Point, b: Point, c: Point): boolean {
  const ab = cross(a, b, point), bc = cross(b, c, point), ca = cross(c, a, point);
  return (ab >= -1e-9 && bc >= -1e-9 && ca >= -1e-9) || (ab <= 1e-9 && bc <= 1e-9 && ca <= 1e-9);
}

function triangulate(input: Point[]): Array<[Point, Point, Point]> {
  const points = input.filter((point, index) => index === 0 || Math.hypot(point[0] - input[index - 1]![0], point[1] - input[index - 1]![1]) > 1e-8);
  if (points.length > 1 && Math.hypot(points[0]![0] - points.at(-1)![0], points[0]![1] - points.at(-1)![1]) < 1e-8) points.pop();
  if (points.length < 3 || Math.abs(area(points)) < 1e-8) throw new Error("A closed contour is degenerate and cannot be triangulated for STL export.");
  if (area(points) < 0) points.reverse();
  const indices = points.map((_, index) => index);
  const triangles: Array<[Point, Point, Point]> = [];
  let guard = points.length * points.length;
  while (indices.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let index = 0; index < indices.length; index++) {
      const previous = points[indices[(index + indices.length - 1) % indices.length]!]!;
      const current = points[indices[index]!]!;
      const next = points[indices[(index + 1) % indices.length]!]!;
      if (cross(previous, current, next) <= 1e-9) continue;
      if (points.some((point, candidate) => candidate !== indices[(index + indices.length - 1) % indices.length] && candidate !== indices[index] && candidate !== indices[(index + 1) % indices.length] && inside(point, previous, current, next))) continue;
      triangles.push([previous, current, next]);
      indices.splice(index, 1);
      clipped = true;
      break;
    }
    if (!clipped) throw new Error("A closed contour could not be triangulated for STL export.");
  }
  if (indices.length === 3) triangles.push([points[indices[0]!]!, points[indices[1]!]!, points[indices[2]!]!]);
  return triangles;
}

type Vertex = [number, number, number];
type Triangle = [Vertex, Vertex, Vertex];

function normal([a, b, c]: Triangle): Vertex {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const length = Math.hypot(nx, ny, nz) || 1;
  return [nx / length, ny / length, nz / length];
}

function facet(triangle: Triangle): string {
  const [nx, ny, nz] = normal(triangle);
  return `  facet normal ${number(nx)} ${number(ny)} ${number(nz)}\n    outer loop\n      vertex ${triangle[0]!.map(number).join(" ")}\n      vertex ${triangle[1]!.map(number).join(" ")}\n      vertex ${triangle[2]!.map(number).join(" ")}\n    endloop\n  endfacet`;
}

function exportStl(project: ProjectDocument, options: ArtworkExportOptions): ArtworkExportResult {
  const thickness = options.stlThicknessMm ?? 1;
  if (!Number.isFinite(thickness) || thickness <= 0 || thickness > 1_000) throw new Error("STL thickness must be greater than 0 and no more than 1000 mm.");
  const warnings: string[] = [];
  const facets: string[] = [];
  let solidCount = 0;
  for (const object of visibleVectorObjects(project)) {
    if (object.type === "text") { warnings.push(`Text “${object.name}” was skipped because font outlines are not available for STL export.`); continue; }
    if (object.type === "raster") { warnings.push(`Raster “${object.name}” was skipped because STL contains only 3D mesh geometry.`); continue; }
    if (object.type === "path" && !object.closed) { warnings.push(`Open path “${object.name}” was skipped because STL requires closed solids.`); continue; }
    const points = objectPoints(object, 64);
    if (!points) continue;
    const triangles = triangulate(points);
    for (const [a, b, c] of triangles) {
      const bottom: Triangle = [[a[0], a[1], 0], [c[0], c[1], 0], [b[0], b[1], 0]];
      const top: Triangle = [[a[0], a[1], thickness], [b[0], b[1], thickness], [c[0], c[1], thickness]];
      facets.push(facet(bottom), facet(top));
    }
    for (let index = 0; index < points.length; index++) {
      const start = points[index]!, end = points[(index + 1) % points.length]!;
      facets.push(facet([[start[0], start[1], 0], [end[0], end[1], 0], [end[0], end[1], thickness]]));
      facets.push(facet([[start[0], start[1], 0], [end[0], end[1], thickness], [start[0], start[1], thickness]]));
    }
    solidCount++;
  }
  if (!solidCount) throw new Error("The project contains no visible closed vector geometry that can be exported to STL.");
  return { format: "stl", content: [`solid atomburn`, ...facets, "endsolid atomburn", ""].join("\n"), warnings };
}

export function exportDocument(project: ProjectDocument, format: ArtworkExportFormat, options: ArtworkExportOptions = {}): ArtworkExportResult {
  if (format === "svg") return exportSvg(project);
  if (format === "lbrn2") return exportLightBurn(project);
  if (format === "dxf") return exportDxf(project);
  return exportStl(project, options);
}
