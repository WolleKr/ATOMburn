import { expect, test } from "@playwright/test";

test("workspace menus dismiss after selection, pointer exit, or an outside click", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.setViewportSize({ width: 1024, height: 680 });
  await page.goto("/?skipSplash=1");
  const nav = page.getByRole("navigation", { name: "Project" });
  const project = nav.getByRole("button", { name: "Project", exact: true });
  const machine = nav.getByRole("button", { name: "Machine", exact: true });
  const camera = nav.getByRole("button", { name: "Camera", exact: true });
  const newProject = nav.getByRole("button", { name: "New project" });

  await project.click();
  await newProject.hover();
  await expect(project).toHaveAttribute("aria-expanded", "true");
  await newProject.click();
  await expect(project).toHaveAttribute("aria-expanded", "false");
  await expect(newProject).toBeHidden();

  await project.click();
  await newProject.hover();
  await page.mouse.move(900, 590);
  await expect(project).toHaveAttribute("aria-expanded", "false");

  await machine.click();
  await camera.hover();
  await expect(machine).toHaveAttribute("aria-expanded", "false");
  await expect(camera).toHaveAttribute("aria-expanded", "true");
  await camera.click();
  await expect(camera).toHaveAttribute("aria-expanded", "true");
  await page.mouse.click(900, 590);
  await expect(camera).toHaveAttribute("aria-expanded", "false");
  expect(pageErrors).toEqual([]);
});

test("supports keyboard navigation and finishes a language selection", async ({ page }) => {
  await page.goto("/?skipSplash=1");
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  await settings.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: "English", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(settings).toBeFocused();
  await expect(settings).toHaveAttribute("aria-expanded", "false");

  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "German", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Einstellungen", exact: true })).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
});

test("keeps arrangement fields editable and closes after an action", async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { atomBurn: {
      rendererReady: () => undefined,
      getAppInfo: async () => ({ name: "ATOMburn", version: "0.50.0", platform: "Windows" }),
      getDeviceProfile: async () => ({ host: "127.0.0.1" }),
      getCameraFrame: async () => ({ status: "error", message: "Camera unavailable" }),
      getMachineSnapshot: async () => ({ connected: false, state: "Unknown", transcript: [] }),
      listSystemFonts: async () => [],
      importDocument: async () => ({
        status: "ok", fileName: "rectangle.svg",
        imported: {
          format: "svg", sourceName: "rectangle.svg", diagnostics: [],
          layers: [{ id: "art", name: "Artwork", visible: true, locked: false }],
          objects: [{ id: "shape", layerId: "art", type: "rectangle", name: "Rectangle", transform: [1, 0, 0, 1, 10, 10], widthMm: 20, heightMm: 10, cornerRadiusMm: 0 }]
        }
      })
    } });
  });
  await page.goto("/?skipSplash=1");
  const nav = page.getByRole("navigation", { name: "Project" });
  await nav.getByRole("button", { name: "Project", exact: true }).click();
  await nav.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("img", { name: "1 document objects" })).toBeVisible();
  const arrange = nav.getByRole("button", { name: "Arrange", exact: true });
  await arrange.click();
  const columns = nav.getByRole("spinbutton", { name: "Columns" });
  await columns.fill("3");
  await expect(columns).toHaveValue("3");
  await expect(arrange).toHaveAttribute("aria-expanded", "true");
  await nav.getByRole("button", { name: "Rectangular array", exact: true }).click();
  await expect(arrange).toBeFocused();
  await expect(arrange).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("img", { name: "6 document objects" })).toBeVisible();
});

test.describe("touch input", () => {
  test.use({ hasTouch: true, viewport: { width: 1024, height: 680 } });
  test("opens and dismisses menus with taps", async ({ page }) => {
    await page.goto("/?skipSplash=1");
    const nav = page.getByRole("navigation", { name: "Project" });
    const project = nav.getByRole("button", { name: "Project", exact: true });
    const settings = nav.getByRole("button", { name: "Settings", exact: true });
    await project.tap();
    await expect(project).toHaveAttribute("aria-expanded", "true");
    await settings.tap();
    await expect(project).toHaveAttribute("aria-expanded", "false");
    await expect(settings).toHaveAttribute("aria-expanded", "true");
    await page.touchscreen.tap(900, 590);
    await expect(settings).toHaveAttribute("aria-expanded", "false");
  });
});
