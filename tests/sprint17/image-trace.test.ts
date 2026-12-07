import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { traceRasterImage } from "../../apps/desktop/src/main/image-trace";
import { importDocument } from "../../apps/desktop/src/importers/import-document";

async function png(width: number, height: number, pixel: (x: number, y: number) => [number, number, number, number]): Promise<string> {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const offset = (y * width + x) * 4;
    const value = pixel(x, y);
    data.set(value, offset);
  }
  return (await sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer()).toString("base64");
}

function request(dataBase64: string, mode: "outline" | "transparency" | "sketch" = "outline") {
  return { dataBase64, widthMm: 100, heightMm: 80, mode, cutoff: 0, threshold: 128, ignoreLessThan: 0, optimize: 0, smoothness: 1 } as const;
}

describe("image tracing", () => {
  it("turns a high-contrast raster region into a scaled vector path", async () => {
    const dataBase64 = await png(32, 24, (x, y) => x >= 5 && x <= 26 && y >= 4 && y <= 18 ? [0, 0, 0, 255] : [255, 255, 255, 255]);
    const result = await traceRasterImage(request(dataBase64));
    expect(result.sourceWidthPx).toBe(32);
    expect(result.sourceHeightPx).toBe(24);
    expect(result.paths.length).toBeGreaterThan(0);
    expect(result.paths.every((path) => path.closed && path.pointsMm.length >= 3)).toBe(true);
    expect(result.paths.flatMap((path) => path.pointsMm).every(([x, y]) => x >= -0.01 && x <= 100.01 && y >= -0.01 && y <= 80.01)).toBe(true);
  });

  it("traces the non-transparent region when transparency mode is selected", async () => {
    const dataBase64 = await png(20, 20, (x, y) => x >= 4 && x <= 15 && y >= 5 && y <= 14 ? [20, 20, 20, 255] : [0, 0, 0, 0]);
    const result = await traceRasterImage(request(dataBase64, "transparency"));
    expect(result.paths.length).toBeGreaterThan(0);
  });

  it("traces a large imported ornament at its original scale, including the inner contour", async () => {
    const dataBase64 = await png(1800, 1000, (x, y) => {
      const radius = Math.hypot(x - 900, y - 500);
      return (radius < 420 && radius > 340) || radius < 115 ? [0, 0, 0, 255] : [255, 255, 255, 255];
    });
    const imported = await importDocument("ornament.png", Buffer.from(dataBase64, "base64"));
    const image = imported.objects[0];
    if (image?.type !== "raster") throw new Error("Expected an imported raster.");
    expect(image.widthMm).toBeGreaterThan(400);

    const result = await traceRasterImage({ ...request(dataBase64), widthMm: image.widthMm, heightMm: image.heightMm, optimize: 0.2, ignoreLessThan: 4 });
    expect(result.paths).toHaveLength(3);
    expect(result.paths.every(path => path.closed)).toBe(true);
    const xs = result.paths.flatMap(path => path.pointsMm.map(([x]) => x));
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(840 * image.widthMm / 1800, 0);
  });

  it("excludes fully transparent pixels from the outline and honors the selected area", async () => {
    const dataBase64 = await png(100, 40, (x, y) => (
      y >= 8 && y < 32 && (x >= 8 && x < 36 || x >= 64 && x < 92) ? [0, 0, 0, 255] : [0, 0, 0, 0]
    ));
    const full = await traceRasterImage(request(dataBase64));
    expect(full.paths).toHaveLength(2);
    const cropped = await traceRasterImage({ ...request(dataBase64), boundary: { x: 0.5, y: 0, width: 0.5, height: 1 } });
    expect(cropped.paths).toHaveLength(1);
    expect(cropped.paths[0]?.pointsMm.every(([x]) => x >= 60 && x <= 95)).toBe(true);
  });

  it("rejects invalid ranges before decoding image data", async () => {
    await expect(traceRasterImage({ ...request("AAAA"), cutoff: 200, threshold: 100 })).rejects.toThrow(/brightness range/i);
  });
});
