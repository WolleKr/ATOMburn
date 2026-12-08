import { expect, test } from "@playwright/test";
import type { CameraPreviewUpdate } from "../../apps/desktop/src/shared/contracts";

test("loads an SVG, connects, frames the job and sends the configured project", async ({ page }, testInfo) => {
  const pageErrors: string[] = [];
  if (testInfo.project.name === "scale-200") await page.setViewportSize({ width: 1024, height: 680 });
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("atomburn-language", "de");
    localStorage.setItem("atomburn-software-home", JSON.stringify({ xMm: 0, yMm: 0 }));
    let snapshot: { connected: boolean; state: string; homed: boolean; transcript: unknown[]; fault?: string } = {
      connected: false, state: "Unknown", homed: false, transcript: []
    };
    let reconnectBlocked = false;
    const calls: { action: string; power: number; count: number; home?: { x: number; y: number } | null }[] = [];
    const cameraFrame = document.createElement("canvas");
    cameraFrame.width = 1280;
    cameraFrame.height = 960;
    const cameraContext = cameraFrame.getContext("2d")!;
    cameraContext.fillStyle = "#5da4d8";
    cameraContext.fillRect(0, 0, 1280, 480);
    cameraContext.fillStyle = "#d89854";
    cameraContext.fillRect(0, 480, 1280, 480);
    const cameraData = cameraFrame.toDataURL();
    let updateCamera: ((update: CameraPreviewUpdate) => void) | undefined;
    Object.assign(window, {
      laserCalls: calls,
      setCameraStatus: (status: CameraPreviewUpdate["status"]) => {
        updateCamera?.(status === "offline" ? { status } : { status, dataUrl: cameraData });
      },
      setLaserSnapshot: (change: Partial<typeof snapshot>) => {
        snapshot = { ...snapshot, ...change };
        reconnectBlocked = Boolean(change.fault);
      },
      allowLaserReconnect: () => { reconnectBlocked = false; },
      atomBurn: {
        rendererReady: () => undefined,
        getAppInfo: async () => ({ name: "ATOMburn", version: "0.55.0", platform: "Windows" }),
        getDeviceProfile: async () => ({ host: "127.0.0.1", tcpPort: 23, cameraPath: "/images/snapshot0.jpg" }),
        listSerialPorts: async () => [],
        watchCameraPreview: (onUpdate: (update: CameraPreviewUpdate) => void) => {
          updateCamera = onUpdate;
          onUpdate({ status: "stream", dataUrl: cameraData });
          return () => { updateCamera = undefined; };
        },
        listSystemFonts: async () => [],
        getMachineSnapshot: async () => snapshot,
        connectMachine: async () => {
          if (reconnectBlocked) throw new Error("Error invoking remote method 'machine:connect': Error: Keine GRBL-Statusantwort.");
          return (snapshot = { ...snapshot, connected: true, state: "Idle", fault: undefined });
        },
        machineAction: async () => (snapshot = { ...snapshot, homed: true }),
        importDocument: async () => ({
          status: "ok", fileName: "motiv.svg",
          imported: {
            format: "svg", sourceName: "motiv.svg", diagnostics: [],
            layers: [{ id: "art", name: "Motiv", visible: true, locked: false }],
            objects: [{ id: "outline", layerId: "art", type: "rectangle", name: "Motiv", transform: [1, 0, 0, 1, 70, 100], widthMm: 70, heightMm: 20, cornerRadiusMm: 0 }]
          }
        }),
        executeProject: async (action: string, project: { objects: unknown[]; operations: { powerPercent: number }[] }, home?: { x: number; y: number } | null) => {
          calls.push({ action, power: project.operations[0]!.powerPercent, count: project.objects.length, ...(home !== undefined ? { home } : {}) });
          return snapshot;
        }
      }
    });
  });
  await page.goto("/?skipSplash=1");
  await expect(page).toHaveTitle("ATOMburn");
  const camera = page.getByRole("img", { name: "Aktuelles LaserCam-Bild", exact: true });
  const cameraPanel = page.getByRole("complementary", { name: "Camera workspace" });
  const setCameraStatus = (status: CameraPreviewUpdate["status"]) =>
    page.evaluate(value => (window as unknown as { setCameraStatus: (status: typeof value) => void }).setCameraStatus(value), status);
  await expect(cameraPanel.getByRole("status")).toHaveText("Livebild");
  await expect(cameraPanel.getByRole("button", { name: /reload|neu laden/i })).toHaveCount(0);
  await setCameraStatus("snapshot");
  await expect(cameraPanel.getByRole("status")).toHaveText("Einzelbild · jede Sekunde aktualisiert");
  await setCameraStatus("offline");
  const placeholder = cameraPanel.getByRole("img", { name: "Illustration einer Laserkamera" });
  await expect(placeholder).toBeVisible();
  await expect.poll(() => placeholder.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(cameraPanel.getByRole("status")).toContainText("Kamera offline");
  await setCameraStatus("stream");
  await expect(cameraPanel.getByRole("status")).toHaveText("Livebild");
  await expect(camera).toHaveCSS("object-fit", "contain");
  await expect.poll(() => camera.evaluate(image => {
    const frame = image.parentElement!.getBoundingClientRect();
    const rendered = image.getBoundingClientRect();
    return Math.max(frame.top - rendered.top, rendered.bottom - frame.bottom);
  })).toBeLessThanOrEqual(1);
  const inspector = page.getByRole("complementary", { name: "Inspektor" });
  const initialWidth = (await inspector.boundingBox())!.width;
  await expect(inspector.getByRole("tablist")).toHaveCount(0);
  const cameraToggle = inspector.locator("summary").getByText("Kamera", { exact: true });
  await cameraToggle.click();
  await expect(camera).toBeHidden();
  await expect(inspector.getByRole("button", { name: "Laser starten" })).toBeVisible();
  const layersToggle = inspector.locator("summary").getByText("Ebenen", { exact: true });
  await layersToggle.click();
  await expect(inspector.getByRole("region", { name: "Ebenen / Modus" })).toBeHidden();
  await inspector.locator("summary").getByText("Materialbibliothek", { exact: true }).click();
  expect((await inspector.boundingBox())!.width).toBe(initialWidth);
  await inspector.locator("summary").getByText("Materialbibliothek", { exact: true }).click();
  await layersToggle.click();
  await cameraToggle.click();
  await expect(camera).toBeVisible();
  await page.getByText("Projekt", { exact: true }).click();
  await page.getByRole("button", { name: "Importieren", exact: true }).click();
  const shape = page.locator(".document-canvas .canvas-object");
  await expect(shape).toBeVisible();
  const originalTransform = await shape.getAttribute("transform");
  const shapeBox = (await shape.boundingBox())!;
  const x = shapeBox.x + shapeBox.width / 2;
  const y = shapeBox.y + shapeBox.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 24, y - 18, { steps: 4 });
  await expect(shape).not.toHaveAttribute("transform", originalTransform!);
  await expect(page.locator(".document-canvas .gesture-preview")).toHaveCount(0);
  const liveTransform = await shape.getAttribute("transform");
  await page.mouse.up();
  await expect(shape).toHaveAttribute("transform", liveTransform!);
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(shape).toHaveAttribute("transform", originalTransform!);
  for (const distance of [-12, 12]) {
    const eastHandle = page.locator('.resize-handle[data-handle="e"]');
    const handle = (await eastHandle.boundingBox())!;
    const visibleWidth = await eastHandle.evaluate((circle: SVGCircleElement) => circle.getBBox().width * circle.getScreenCTM()!.a);
    expect(visibleWidth).toBeLessThan(6.5);
    const handleX = handle.x + handle.width / 2;
    const handleY = handle.y + handle.height / 2;
    await page.mouse.move(handleX, handleY);
    await page.mouse.down();
    await page.mouse.move(handleX + distance, handleY, { steps: 4 });
    await expect(shape).not.toHaveAttribute("transform", originalTransform!);
    const previewWidth = (await shape.boundingBox())!.width;
    expect(Math.sign(previewWidth - shapeBox.width)).toBe(Math.sign(distance));
    await expect(page.locator(".document-canvas .gesture-preview")).toHaveCount(0);
    const previewTransform = await shape.getAttribute("transform");
    await page.mouse.up();
    await expect(shape).toHaveAttribute("transform", previewTransform!);
    await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
    await expect(shape).toHaveAttribute("transform", originalTransform!);
  }

  const rotate = (await page.locator(".rotate-handle__hit").boundingBox())!;
  const rotateX = rotate.x + rotate.width / 2;
  const rotateY = rotate.y + rotate.height / 2;
  expect(rotateX).toBeGreaterThan(shapeBox.x + shapeBox.width);
  expect(rotateY).toBeLessThan(shapeBox.y);
  await page.mouse.move(rotateX, rotateY);
  await page.mouse.down();
  await page.mouse.move(x - (rotateY - y), y + (rotateX - x), { steps: 6 });
  await expect(shape).not.toHaveAttribute("transform", originalTransform!);
  await expect(page.locator(".selection-overlay")).toHaveAttribute("transform", /^rotate\(/);
  await expect(page.locator(".gesture-preview")).toHaveCount(0);
  const rotatedTransform = await shape.getAttribute("transform");
  await page.mouse.up();
  await expect(shape).toHaveAttribute("transform", rotatedTransform!);
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(shape).toHaveAttribute("transform", originalTransform!);

  const panel = page.getByRole("region", { name: "ATOMSTACK laser" });
  const start = panel.getByRole("button", { name: "Laser starten" });
  const frame = panel.getByRole("button", { name: "Rahmen", exact: true });
  const returnHome = panel.getByRole("checkbox", { name: "Nach jedem Laserauftrag zu Home fahren" });
  await expect(returnHome).toBeInViewport();
  await expect(returnHome).toBeChecked();
  await expect(start).toBeDisabled();
  await expect(frame).toBeEnabled();
  await expect(start).not.toHaveCSS("background-color", "rgb(44, 28, 36)");
  await expect(start).toHaveAccessibleDescription(/Leistung/);
  await frame.click();
  await expect(panel.getByText("Rahmenfahrt abgeschlossen.")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Laser starten" })).toBeDisabled();

  const power = page.getByRole("textbox", { name: "Motiv Leistung" });
  await power.fill("");
  await power.pressSequentially("23");
  await power.press("Tab");
  await expect(power).toHaveValue("23");
  await start.click();
  await expect(panel.getByText("Laserauftrag abgeschlossen.")).toBeVisible();
  await start.click();
  await expect(panel.getByText("Laserauftrag abgeschlossen.")).toBeVisible();
  await returnHome.uncheck();
  await start.click();
  await expect(panel.getByText("Laserauftrag abgeschlossen.")).toBeVisible();
  expect(await page.evaluate(() => (window as Window & { laserCalls?: object[] }).laserCalls)).toEqual([
    { action: "frame", power: 0, count: 1 },
    { action: "start", power: 23, count: 1, home: { x: 1, y: 1 } },
    { action: "start", power: 23, count: 1, home: { x: 1, y: 1 } },
    { action: "start", power: 23, count: 1, home: null }
  ]);
  const resetFault = "Invalid non-UTF-8 data received on the GRBL channel.";
  await page.evaluate(fault => {
    (window as Window & { setLaserSnapshot: (change: object) => void }).setLaserSnapshot({ connected: false, homed: false, state: "Unknown", fault });
  }, resetFault);
  await expect(start).toBeDisabled();
  await expect(frame).toBeDisabled();
  await expect(start).toHaveCSS("background-color", "rgb(44, 28, 36)");
  await expect(frame).toHaveCSS("background-color", "rgb(44, 28, 36)");
  await expect(panel.getByText("Laserstörung", { exact: true })).toBeVisible();
  await expect(panel.getByRole("alert")).toBeInViewport();
  await expect(start).toHaveAccessibleDescription(/Invalid non-UTF-8/);
  await expect(frame).toHaveAccessibleDescription(/Invalid non-UTF-8/);
  await panel.getByRole("button", { name: "Laser neu verbinden" }).click();
  const connectionDialog = page.getByRole("dialog", { name: "Laserverbindung" });
  await expect(connectionDialog.getByRole("alert")).toHaveText(resetFault);
  const reconnect = connectionDialog.getByRole("button", { name: "Laser neu verbinden" });
  await reconnect.click();
  await expect(connectionDialog.getByRole("alert")).toHaveText("Keine GRBL-Statusantwort.");
  await page.evaluate(() => (window as Window & { allowLaserReconnect: () => void }).allowLaserReconnect());
  await reconnect.click();
  await expect(connectionDialog).toBeHidden();
  await expect(start).toBeEnabled();
  await expect(frame).toBeEnabled();
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await expect(start).not.toHaveCSS("background-color", "rgb(44, 28, 36)");
  await expect(frame).not.toHaveCSS("background-color", "rgb(44, 28, 36)");
  await page.evaluate(() => {
    (window as Window & { setLaserSnapshot: (change: object) => void }).setLaserSnapshot({ state: "Alarm", fault: "ALARM:2" });
  });
  await expect(panel.getByRole("alert")).toContainText("ALARM:2");
  await expect(start).toBeDisabled();
  await expect(frame).toBeDisabled();
  await page.evaluate(() => {
    (window as Window & { setLaserSnapshot: (change: object) => void }).setLaserSnapshot({ state: "Idle", fault: undefined });
  });
  await expect(start).toBeEnabled();
  expect(await page.evaluate(() => (window as Window & { laserCalls?: object[] }).laserCalls?.length)).toBe(4);
  await start.click();
  await expect(panel.getByText("Laserauftrag abgeschlossen.")).toBeVisible();
  await page.getByRole("button", { name: "Layer 1 Ebene samt Objekten löschen", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Motiv Leistung" })).toHaveValue("23");
  await page.getByRole("button", { name: "Motiv Ebene samt Objekten löschen", exact: true }).click();
  await expect(page.getByRole("img", { name: "0 document objects" })).toBeVisible();
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(page.getByRole("img", { name: "1 document objects" })).toBeVisible();
  await page.reload();
  await expect(returnHome).not.toBeChecked();
  expect(pageErrors).toEqual([]);
});
