import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { createProject, deserializeProject, serializeProject } from "../../apps/desktop/src/domain/project";
import { importDocument } from "../../apps/desktop/src/importers/import-document";

async function dropFile(page: Page, name: string, base64: string, x: number, y: number) {
  const transfer = await page.evaluateHandle(({ name, base64 }) => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(base64), char => char.charCodeAt(0))], name));
    return data;
  }, { name, base64 });
  const canvas = page.locator(".document-canvas");
  const box = (await canvas.boundingBox())!;
  const position = { clientX: box.x + box.width * x / 400, clientY: box.y + box.height * (1 - y / 400) };
  await canvas.dispatchEvent("dragenter", { dataTransfer: transfer, ...position });
  await expect(page.getByText("Datei auf der Arbeitsfläche ablegen")).toBeVisible();
  await canvas.dispatchEvent("drop", { dataTransfer: transfer, ...position });
  await transfer.dispose();
}

test("places dropped artwork and opens project files with their saved coordinates", async ({ page }) => {
  await page.exposeFunction("readDroppedArtwork", async (name: string, bytes: number[]) =>
    importDocument(name, Uint8Array.from(bytes)));
  await page.exposeFunction("readDroppedProject", deserializeProject);
  await page.addInitScript(() => {
    localStorage.setItem("atomburn-language", "de");
    const api = window as unknown as {
      readDroppedArtwork: (name: string, bytes: number[]) => Promise<unknown>;
      readDroppedProject: (text: string) => Promise<unknown>;
    };
    const offline = { connected: false, state: "Unknown", transcript: [] };
    Object.assign(window, { atomBurn: {
      rendererReady: () => undefined,
      getAppInfo: async () => ({ name: "ATOMburn", version: "0.55.0", platform: "Windows" }),
      getDeviceProfile: async () => ({ host: "127.0.0.1" }),
      connectMachine: async () => offline,
      getMachineSnapshot: async () => offline,
      listSystemFonts: async () => [],
      watchCameraPreview: () => () => undefined,
      importDocument: async (file: File) => ({
        status: "ok", fileName: file.name,
        imported: await api.readDroppedArtwork(file.name, Array.from(new Uint8Array(await file.arrayBuffer())))
      }),
      openProject: async (file: File) => ({
        status: "ok", fileName: file.name, recoveredFrom: "primary",
        project: await api.readDroppedProject(await file.text())
      })
    } });
  });
  await page.goto("/?skipSplash=1");
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="60mm" height="40mm" viewBox="0 0 60 40"><rect x="5" y="5" width="40" height="20"/></svg>');
  await dropFile(page, "motiv.SVG", svg.toString("base64"), 200, 150);
  await expect(page.locator("rect.canvas-object")).toHaveCount(1);
  const position = async () => {
    const transform = (await page.locator("rect.canvas-object").getAttribute("transform"))!;
    return transform.slice(7, -1).split(" ").map(Number);
  };
  expect((await position())[4]).toBeCloseTo(180, 0);
  expect((await position())[5]).toBeCloseTo(160, 0);

  const power = page.getByRole("textbox", { name: "SVG import Leistung" });
  await power.focus();
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  await expect(page.locator("rect.canvas-object")).toHaveCount(1);
  await page.locator("rect.canvas-object").click();
  await expect(page.locator(".document-canvas")).toBeFocused();
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  await expect(page.locator("rect.canvas-object")).toHaveCount(2);
  await expect(page.locator("rect.canvas-object--selected")).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(page.locator("rect.canvas-object")).toHaveCount(1);

  const png = await sharp({ create: { width: 40, height: 20, channels: 3, background: "blue" } }).withMetadata({ density: 96 }).png().toBuffer();
  await dropFile(page, "foto.png", png.toString("base64"), 350, 380);
  await expect(page.locator("image.canvas-object")).toHaveCount(1);
  await expect(page.locator("rect.canvas-object")).toHaveCount(1);

  const project = createProject("Gespeichertes Motiv");
  project.objects.push({ id: "stored", name: "Gespeichertes Rechteck", type: "rectangle", layerId: project.layers[0]!.id,
    widthMm: 35, heightMm: 20, cornerRadiusMm: 0, transform: [1, 0, 0, 1, 72, 81] });
  const saved = Buffer.from(serializeProject(project)).toString("base64");
  page.once("dialog", dialog => { void dialog.dismiss(); });
  await dropFile(page, "gespeichert.atomburn", saved, 300, 300);
  await expect(page.locator("image.canvas-object")).toHaveCount(1);

  page.once("dialog", dialog => { void dialog.accept(); });
  await dropFile(page, "gespeichert.atomburn", saved, 300, 300);
  await expect(page.locator("image.canvas-object")).toHaveCount(0);
  await expect(page.locator("rect.canvas-object")).toHaveAttribute("transform", "matrix(1 0 0 1 72 81)");
  await expect(page.getByText("gespeichert.atomburn", { exact: true })).toBeVisible();
});
