/** Issue #275 - alerts panel full width + one disabled Back soon control. */
import { upcomingDemo } from "./upcoming-demo";
import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";

for (const [w, h] of [[390, 844], [1440, 900]]) {
  test(`[#275 RD-01] alerts panel uses full width at ${w}px, no wrap squeeze, no overflow`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto("/");
    const panel = page.getByTestId("alerts-panel");
    await panel.scrollIntoViewIfNeeded();
    const pb = (await panel.boundingBox())!;
    expect(pb.width).toBeGreaterThan(w === 390 ? 320 : 500);
    const phone = (await panel.locator("input[name=phone]").boundingBox())!;
    expect(phone.width).toBeGreaterThan(pb.width - 60);
    const btn = panel.getByRole("button", { name: "Get Free Drop Alerts" });
    const bb = (await btn.boundingBox())!;
    expect(bb.width).toBeGreaterThan(pb.width - 60);
    expect(bb.height).toBeLessThan(70);
    const fits = await btn.evaluate((e) => e.scrollWidth <= e.clientWidth);
    expect(fits).toBe(true);
    const intro = (await panel.getByText("Get texts about new Drops near you. No purchase needed.").boundingBox())!;
    expect(intro.height).toBeLessThan(60);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    mkdirSync("test-results", { recursive: true });
    await panel.screenshot({ path: `test-results/issue-275-${w}.png` });
  });
}

test("[#275 RD-02] homepage card shows $25 + outline Remind + One-time note and disabled Back soon", async ({ page }) => {
  await upcomingDemo(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const card = page.getByTestId("featured");
  await expect(card.getByTestId("meal-price")).toHaveText("$25");
  await expect(card.getByRole("button", { name: "Remind me about this Drop" })).toBeVisible();
  await expect(card.getByText("One-time reminder only.", { exact: true })).toBeVisible();
  await expect(card.getByRole("button", { name: "Back soon", exact: true })).toBeDisabled();
});
