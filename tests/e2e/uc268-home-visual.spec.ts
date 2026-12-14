/** Issue #268 - homepage header/hero/banner/card + alerts panel fidelity at 390px (no media). */
import { test, expect } from "@playwright/test";

test("[#268 RD-01] 390 header pill, one-line hero, banner, card landmarks in order with no overflow", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/");
  const cta = page.getByRole("banner").getByRole("link", { name: "Get Drop Alerts", exact: true });
  await expect(cta).toBeVisible();
  await expect(cta.locator("svg")).toHaveCount(2); // bell + hamburger
  const css = await cta.evaluate((e) => { const c = getComputedStyle(e); return { bg: c.backgroundColor, w: c.borderTopWidth, r: parseFloat(c.borderTopLeftRadius) }; });
  expect(css.bg).toBe("rgba(0, 0, 0, 0)");
  expect(parseFloat(css.w)).toBeGreaterThan(0);
  expect(css.r).toBeGreaterThan(14);
  const h1 = page.getByTestId("hero-title");
  const lines = await h1.evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set(Array.from(r.getClientRects()).map((x) => Math.round(x.top / 10))).size; });
  expect(lines).toBeLessThanOrEqual(2); // "Great food. Limited Drops." / "Gone fast."
  const card = page.getByTestId("featured");
  const banner = page.getByTestId("droplist-join");
  await expect(banner.getByText("Get first access", { exact: true })).toBeVisible();
  await expect(banner.getByText("To this restaurant’s next Drops.")).toBeVisible();
  await expect(banner.getByRole("button", { name: /Join DropList/ })).toBeVisible();
  const y = async (l: ReturnType<typeof page.locator>) => (await l.boundingBox())!.y;
  const yCity = await y(card.locator(".hd-city")), yBanner = await y(banner), yName = await y(card.locator("h3"));
  expect(yCity).toBeLessThan(yBanner); expect(yBanner).toBeLessThan(yName);
  await expect(card.locator(".hd-when svg")).toBeVisible();
  await expect(card.locator(".hd-when")).toContainText("Thu, Dec 17 · 5–8 PM pickup");
  const price = (await card.getByTestId("meal-price").boundingBox())!, rem = (await card.getByRole("button", { name: "Remind me about this Drop" }).boundingBox())!;
  expect(rem.x).toBeGreaterThan(price.x + price.width);
  await expect(card.getByText("One-time reminder only.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: info.outputPath("home-390.png"), fullPage: true });
});

test("[#268 RD-02] 390 alerts panel sits directly below the Drop card with mockup copy and controls", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/");
  const card = (await page.getByTestId("featured").boundingBox())!, panelLoc = page.getByTestId("alerts-panel"), panel = (await panelLoc.boundingBox())!;
  expect(panel.y).toBeGreaterThanOrEqual(card.y + card.height);
  expect(panel.y - (card.y + card.height)).toBeLessThan(80);
  await expect(panelLoc.getByRole("heading", { name: "Never miss a Drop." })).toBeVisible();
  await expect(panelLoc.getByTestId("alerts-area")).toContainText("Suggested area");
  await expect(panelLoc.getByTestId("alerts-area")).toContainText("Prosper, TX");
  await expect(panelLoc.getByRole("button", { name: "Change" })).toBeVisible();
  await expect(panelLoc.locator("input[name=phone]")).toBeVisible();
  await expect(panelLoc.locator("input[name=consent]")).not.toBeChecked();
  await expect(panelLoc.getByRole("button", { name: "Get Free Drop Alerts" })).toBeVisible();
  await expect(panelLoc.getByRole("link", { name: "Terms" })).toBeVisible();
  await expect(panelLoc.getByRole("link", { name: "Privacy Policy" })).toBeVisible();
});
