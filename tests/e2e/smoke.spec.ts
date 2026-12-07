import { expect, test } from "@playwright/test";
import type { ProjectDocument } from "../../apps/desktop/src/domain/project";

test("opens the ATOMburn workspace", async ({ page }) => {
  await page.goto("/?skipSplash=1");
  await expect(page).toHaveTitle("ATOMburn");
  await expect(page.getByRole("banner")).toContainText("ATOMburn");
  await page.getByText("Project", { exact: true }).click();
  await page.getByRole("button", { name: /new project/i }).click();
});

test("keeps the editor and laser connection available when an optional dialog fails to load", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("atomburn-language", "en"));
  await page.route("**/ConnectivityPanel.tsx*", route => route.abort());
  await page.goto("/?skipSplash=1");
  await page.getByRole("button", { name: "Machine", exact: true }).click();
  await page.getByRole("button", { name: "Device", exact: true }).click();
  const error = page.getByRole("alertdialog", { name: "Open dialog failed" });
  await expect(error).toBeVisible();
  await expect(page.locator(".document-canvas")).toBeVisible();
  await error.getByRole("button", { name: "Close", exact: true }).click();

  await page.getByRole("button", { name: "Connect laser", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Laser connection" })).toBeVisible();
});

test("connects automatically when GRBL starts after the camera", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("atomburn-language", "en");
    let attempts = 0;
    let connected = false;
    const snapshot = () => ({ connected, state: connected ? "Idle" : "Unknown", transcript: [] });
    Object.assign(window, { atomBurn: {
      rendererReady: () => undefined,
      getAppInfo: async () => ({ name: "ATOMburn", version: "0.55.0", platform: "Windows" }),
      getDeviceProfile: async () => ({ host: "127.0.0.1", tcpPort: 23 }),
      getMachineSnapshot: async () => snapshot(),
      listSerialPorts: async () => [],
      listSystemFonts: async () => [],
      watchCameraPreview: () => () => undefined,
      connectMachine: async () => {
        if (++attempts === 1) throw new Error("No GRBL response.");
        connected = true;
        return snapshot();
      },
      disconnectMachine: async () => { connected = false; }
    } });
  });
  await page.clock.install();
  await page.goto("/?skipSplash=1");
  const laser = page.getByRole("region", { name: "ATOMSTACK laser" });
  await expect(laser.getByRole("button", { name: "Connect laser" })).toBeVisible();
  await page.clock.runFor(5_500);
  await expect(laser.getByText("Idle", { exact: true })).toBeVisible();
  await laser.getByRole("button", { name: "Device" }).click();
  const dialog = page.getByRole("dialog", { name: "Laser connection" });
  await dialog.getByRole("button", { name: "Disconnect" }).click();
  await page.clock.runFor(6_000);
  await expect(dialog.getByRole("status")).toHaveText("Disconnected");
});

test("restores unsaved edits after a reload and clears the draft after saving", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("atomburn-language", "en");
    const key = "test-workspace-draft";
    Object.assign(window, { atomBurn: {
      rendererReady: () => undefined,
      getAppInfo: async () => ({ name: "ATOMburn", version: "0.55.0", platform: "Windows" }),
      getDeviceProfile: async () => ({ host: "127.0.0.1", tcpPort: 23 }),
      getMachineSnapshot: async () => ({ connected: false, state: "Unknown", transcript: [] }),
      listSystemFonts: async () => [],
      watchCameraPreview: () => () => undefined,
      connectMachine: async () => { throw new Error("No GRBL response."); },
      loadWorkspaceDraft: async () => JSON.parse(localStorage.getItem(key) ?? "null") ?? undefined,
      saveWorkspaceDraft: async (project?: ProjectDocument) => {
        if (project) localStorage.setItem(key, JSON.stringify(project));
        else localStorage.removeItem(key);
      },
      saveProject: async (project: ProjectDocument) => ({ status: "ok", project, fileName: "Restored.atomburn" })
    } });
  });
  await page.goto("/?skipSplash=1");
  await page.getByRole("button", { name: "Rectangle", exact: true }).click();
  const canvas = (await page.locator(".document-canvas").boundingBox())!;
  await page.mouse.move(canvas.x + canvas.width * 0.3, canvas.y + canvas.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width * 0.5, canvas.y + canvas.height * 0.5);
  await page.mouse.up();
  await expect(page.locator("rect.canvas-object")).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => !!localStorage.getItem("test-workspace-draft"))).toBe(true);

  await page.reload();
  await expect(page.locator("rect.canvas-object")).toHaveCount(1);
  await expect(page.getByText("Unsaved workspace restored.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Project", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("test-workspace-draft"))).toBeNull();
});
