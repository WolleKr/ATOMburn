import sharp from "sharp";
import { convertPixels } from "@visioncortex/vtracer";
import { importSvg } from "../importers/import-document.js";
import type { ImageTraceRequest, ImageTraceResult } from "../domain/image-trace.js";

const MAX_TRACE_BYTES = 5 * 1024 * 1024;
const MAX_TRACE_PIXELS = 16_000_000;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function validateRequest(input: unknown): ImageTraceRequest {
  if (!input || typeof input !== "object") throw new Error("Trace request is invalid.");
  const request = input as Partial<ImageTraceRequest>;
  if (typeof request.dataBase64 !== "string" || !BASE64.test(request.dataBase64) || request.dataBase64.length < 4) throw new Error("Trace image data is invalid.");
  const bytes = Buffer.from(request.dataBase64, "base64");
  if (bytes.byteLength > MAX_TRACE_BYTES) throw new Error("Trace image exceeds the 5 MiB limit.");
  if (!finite(request.widthMm) || request.widthMm <= 0 || !finite(request.heightMm) || request.heightMm <= 0 || request.widthMm > 400 || request.heightMm > 400) throw new Error("Trace dimensions are invalid.");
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

function traceOptions(request: ImageTraceRequest) {
  const options: Parameters<typeof convertPixels>[3] = {
    clustering: "bw",
    mode: request.smoothness < 0.08 ? "polygon" : "spline",
    filterSpeckle: Math.round(request.ignoreLessThan),
    pathPrecision: 3,
    optimize: 2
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

function wrapTraceSvg(svg: string, width: number, height: number, widthMm: number, heightMm: number): Uint8Array {
  const opening = svg.indexOf(">");
  const closing = svg.lastIndexOf("</svg>");
  if (opening < 0 || closing <= opening) throw new Error("Tracer returned invalid SVG output.");
  const body = svg.slice(opening + 1, closing);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm}mm" height="${heightMm}mm" viewBox="0 0 ${width} ${height}">${body}</svg>`, "utf8");
}

export async function traceRasterImage(input: unknown): Promise<ImageTraceResult> {
  const request = validateRequest(input);
  const encoded = Buffer.from(request.dataBase64, "base64");
  const decoded = await sharp(encoded, { limitInputPixels: MAX_TRACE_PIXELS }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { data, info } = decoded;
  if (!info.width || !info.height || info.channels < 4 || info.width * info.height > MAX_TRACE_PIXELS) throw new Error("Trace image dimensions are invalid.");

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
      const value = grayscale(red, green, blue);
      let pixel: number;
      if (!inBoundary) pixel = 255;
      else if (request.mode === "transparency") pixel = alpha > 0 ? 0 : 255;
      else if (request.mode === "sketch") pixel = value;
      else pixel = value >= request.cutoff && value <= request.threshold ? 0 : 255;
      rgba[target] = pixel;
      rgba[target + 1] = pixel;
      rgba[target + 2] = pixel;
      rgba[target + 3] = 255;
    }
  }

  const tracedSvg = convertPixels(rgba, info.width, info.height, traceOptions(request));
  const wrapped = wrapTraceSvg(tracedSvg, info.width, info.height, request.widthMm, request.heightMm);
  const imported = importSvg(wrapped, "trace.svg", false, "svg");
  const paths = imported.objects.filter((object): object is Extract<typeof object, { type: "path" }> => object.type === "path").map((object) => ({ pointsMm: object.pointsMm, closed: object.closed }));
  return { sourceWidthPx: info.width, sourceHeightPx: info.height, paths };
}
