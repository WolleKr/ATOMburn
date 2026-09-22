import { expect, test } from "@playwright/test";

test("opens the ATOMburn workspace", async ({ page }) => {
  await page.goto("/?skipSplash=1");
  await expect(page).toHaveTitle("ATOMburn");
  await expect(page.getByRole("banner")).toContainText("ATOMburn");
  await page.getByText("Project", { exact: true }).click();
  await page.getByRole("button", { name: /new project/i }).click();
});
