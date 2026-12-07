import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { traceRasterImage } from "../../apps/desktop/src/main/image-trace";
import { importDocument } from "../../apps/desktop/src/importers/import-document";

test("traces an oversized bitmap, selects a region, and applies its vector layer", async ({ page }) => {
  const image = await sharp(Buffer.from(
    '<svg width="1800" height="1000"><rect width="1800" height="1000" fill="white"/><circle cx="500" cy="500" r="290" fill="none" stroke="black" stroke-width="90"/><rect x="1150" y="350" width="360" height="300"/></svg>'
  )).png().toBuffer();
  const imported = await importDocument("ornament.png", image);
  await page.exposeFunction("traceRasterForTest", traceRasterImage);
  await page.addInitScript(data => {
    localStorage.setItem("atomburn-language", "de");
    const traceImage = (window as unknown as { traceRasterForTest: (...args: unknown[]) => unknown }).traceRasterForTest;
    Object.assign(window, { atomBurn: {
      rendererReady: () => undefined,
      getAppInfo: async () => ({ name: "ATOMburn", version: "0.55.0", platform: "Windows" }),
      getDeviceProfile: async () => ({ host: "127.0.0.1" }),
      connectMachine: async () => ({ connected: false, state: "Unknown", transcript: [] }),
      getMachineSnapshot: async () => ({ connected: false, state: "Unknown", transcript: [] }),
      listSystemFonts: async () => [],
      watchCameraPreview: () => () => undefined,
      importDocument: async () => ({ status: "ok", fileName: data.sourceName, imported: data }),
      traceImage
    } });
  }, imported);
  await page.goto("/?skipSplash=1");
  await page.getByRole("button", { name: "Projekt", exact: true }).click();
  await page.getByRole("button", { name: "Importieren", exact: true }).click();
  await page.getByRole("button", { name: "Laserwerkzeuge", exact: true }).click();
  await page.getByRole("button", { name: "Nachzeichnen", exact: true }).click();

  const dialog = page.getByRole("dialog", { name: "Bild nachzeichnen" });
  const apply = dialog.getByRole("button", { name: "Nachzeichnen übernehmen" });
  await expect(apply).toBeEnabled();
  await expect(dialog.locator("polygon")).toHaveCount(3);
  await dialog.getByRole("checkbox", { name: "Knoten anzeigen" }).check();
  await expect(dialog.locator(".trace-preview__points")).toHaveCount(3);

  const box = (await dialog.locator("image").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.53, box.y + box.height * 0.12);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.94, box.y + box.height * 0.88, { steps: 4 });
  await page.mouse.up();
  await expect(dialog.locator("polygon")).toHaveCount(1);
  await dialog.getByRole("button", { name: "Ausschnitt zurücksetzen" }).click();
  await expect(dialog.locator("polygon")).toHaveCount(3);
  await dialog.getByRole("checkbox", { name: "Bild nach dem Nachzeichnen löschen" }).check();
  await apply.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("textbox", { name: "Trace · ornament.png Leistung" })).toHaveValue("0");
  await expect(page.locator(".document-canvas .canvas-object")).toHaveCount(3);
});
