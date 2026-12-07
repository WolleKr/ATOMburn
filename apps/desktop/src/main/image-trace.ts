import sharp from "sharp";
import { convertPixels } from "@visioncortex/vtracer";
import { importSvg } from "../importers/import-document.js";
import type { ImageTraceRequest, ImageTraceResult } from "../domain/image-trace.js";

const MAX_TRACE_BYTES = 5 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 50_000_000;
const MAX_TRACE_PIXELS = 16_000_000;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function validateRequest(input: unknown): ImageTraceRequest {
  if (!input || typeof input !== "object") throw new Error("Trace request is invalid.");
  const request = input as Partial<ImageTraceRequest>;
  if (typeof request.dataBase64 !== "string" || !BASE64.test(request.dataBase64) || request.dataBase64.length < 4) throw new Error("Trace image data is invalid.");
  if (Buffer.byteLength(request.dataBase64, "base64") > MAX_TRACE_BYTES) throw new Error("Trace image exceeds the 5 MiB limit.");
  if (!finite(request.widthMm) || request.widthMm <= 0 || !finite(request.heightMm) || request.heightMm <= 0) throw new Error("Trace dimensions are invalid.");
  if (request.mode !== "outline" && request.mode !== "transparency" && request.mode !== "sketch") throw new Error("Trace mode is invalid.");
  if (!finite(request.cutoff) || request.cutoff < 0 || request.cutoff > 255 || !finite(request.threshold) || request.threshold < 0 || request.threshold > 255 || request.cutoff > request.threshold) throw new Error("Trace brightness range is invalid.");
  if (!finite(request.ignoreLessThan) || request.ignoreLessThan < 0 || request.ignoreLessThan > 128) throw new Error("Trace speckle filter is invalid.");
  if (!finite(request.optimize) || request.optimize < 0 || request.optimize > 1) throw new Error("Trace optimize value is invalid.");
  if (!finite(request.smoothness) || request.smoothness < 0 || request.smoothness > 1.33) throw new Error("Trace smoothness value is invalid.");
  if (request.boundary !== undefined) {
    const boundary = request.boundary;
    if (!boundary || ![boundary.x, boundary.y, boundary.width, boundary.height].every(finite) || boundary.x < 0 || boundary.y < 0 || boundary.width <= 0 || boundary.height <= 0 || boundary.x + boundary.width > 1 || boundary.y + boundary.height > 1) throw new Error("Trace boundary is invalid.");
  }
  return request as ImageTraceRequest;
}

function grayscale(red: number, green: number, blue: number): number {
  return Math.round(red * 0.2126 + green * 0.7152 + blue * 0.0722);
}

function insideBoundary(x: number, y: number, width: number, height: number, boundary: ImageTraceRequest["boundary"]): boolean {
  if (!boundary) return true;
  return x >= boundary.x * width && x < (boundary.x + boundary.width) * width && y >= boundary.y * height && y < (boundary.y + boundary.height) * height;
}

function traceOptions(request: ImageTraceRequest, pixelRatio: number) {
  const options: Parameters<typeof convertPixels>[3] = {
    clustering: "bw",
    mode: request.smoothness === 0 ? "polygon" : "spline",
    cornerThreshold: Math.round(request.smoothness * 60),
    filterSpeckle: Math.round(request.ignoreLessThan * pixelRatio),
    pathPrecision: 3,
    optimize: request.optimize === 0 ? 0 : 2
  };
  if (request.mode === "sketch") {
    options.adaptive = true;
    options.adaptiveT = 15;
  } else {
    options.binaryThreshold = 128;
  }
  if (request.optimize > 0) options.simplify = 0.1 + request.optimize * 2.4;
  return options;
}

function wrapTraceSvg(svg: string, width: number, height: number): Uint8Array {
  const start = svg.search(/<svg\b/);
  const opening = start < 0 ? -1 : svg.indexOf(">", start);
  const closing = svg.lastIndexOf("</svg>");
  if (opening < 0 || closing <= opening) throw new Error("Tracer returned invalid SVG output.");
  const body = svg.slice(opening + 1, closing);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}">${body}</svg>`, "utf8");
}

export async function traceRasterImage(input: unknown): Promise<ImageTraceResult> {
  const request = validateRequest(input);
  const encoded = Buffer.from(request.dataBase64, "base64");
  const image = sharp(encoded, { limitInputPixels: MAX_SOURCE_PIXELS });
  const { autoOrient: { width: sourceWidthPx, height: sourceHeightPx } } = await image.metadata();
  if (!sourceWidthPx || !sourceHeightPx) throw new Error("Trace image dimensions are invalid.");
  const sourcePixels = sourceWidthPx * sourceHeightPx;
  const scale = Math.min(1, Math.sqrt(MAX_TRACE_PIXELS / sourcePixels));
  image.autoOrient();
  if (scale < 1) {
    image.resize(Math.max(1, Math.floor(sourceWidthPx * scale)), Math.max(1, Math.floor(sourceHeightPx * scale)), { fit: "inside" });
  }
  const { data, info } = await image.toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });

  const rgba = new Uint8Array(info.width * info.height * 4);
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const source = (y * info.width + x) * info.channels;
      const target = (y * info.width + x) * 4;
      const red = data[source] ?? 255;
      const green = data[source + 1] ?? red;
      const blue = data[source + 2] ?? red;
      const alpha = data[source + 3] ?? 255;
      const inBoundary = insideBoundary(x, y, info.width, info.height, request.boundary);
      const luminance = grayscale(red, green, blue);
      const value = Math.round(255 + (luminance - 255) * (alpha / 255));
      let pixel: number;
      if (!inBoundary || alpha === 0) pixel = 255;
      else if (request.mode === "transparency") pixel = alpha > 0 ? 0 : 255;
      else if (request.mode === "sketch") pixel = value;
      else pixel = value >= request.cutoff && value <= request.threshold ? 0 : 255;
      rgba[target] = pixel;
      rgba[target + 1] = pixel;
      rgba[target + 2] = pixel;
      rgba[target + 3] = 255;
    }
  }

  const tracedSvg = convertPixels(rgba, info.width, info.height, traceOptions(request, info.width * info.height / sourcePixels));
  const wrapped = wrapTraceSvg(tracedSvg, info.width, info.height);
  const imported = importSvg(wrapped, "trace.svg", false, "svg");
  const paths = imported.objects.flatMap(object => object.type === "path" ? [{
    pointsMm: object.pointsMm.map(([x, y]): [number, number] => [x / info.width * request.widthMm, y / info.height * request.heightMm]),
    closed: object.closed
  }] : []);
  return { sourceWidthPx, sourceHeightPx, paths };
}
