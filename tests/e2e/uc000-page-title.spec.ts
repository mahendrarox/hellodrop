/** Issue #61 - page title rename, tagged for the publish gate. Tests carry [#61 RD-NN]. */
import { test, expect } from "@playwright/test";

test("[#61 RD-01] the browser tab title and description metadata are HelloDrop Studio", async ({ page }) => {
  await page.goto("/studio");
  await expect(page).toHaveTitle("HelloDrop Studio");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", "HelloDrop Studio");
});
