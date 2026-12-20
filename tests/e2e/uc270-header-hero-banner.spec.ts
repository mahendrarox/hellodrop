/** Issue #270 - header outline pill, hero, DropList banner copy at 390. */
import { test, expect } from "./fixtures/drop-clock";
import { mkdirSync } from "node:fs";

test("[#270 RD-01] 390px header outline pill with bell+hamburger, hero lines and gradient, no overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const cta = page.getByRole("banner").getByRole("link", { name: "Get Drop Alerts", exact: true });
  await expect(cta).toBeVisible();
  await expect(cta).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(cta).toHaveCSS("border-top-color", "rgb(249, 58, 37)");
  await expect(cta.locator(".hd-cta-bell")).toBeVisible();
  await expect(cta.locator(".hd-cta-menu")).toBeVisible();
  const h1 = page.getByTestId("hero-title");
  await expect(h1).toContainText("Great food. Limited Drops.");
  const gone = h1.locator("span");
  await expect(gone).toHaveText("Gone fast.");
  expect(await gone.evaluate((e) => getComputedStyle(e).backgroundImage)).toContain("linear-gradient");
  // "Great food. Limited Drops." must sit on one line (text nodes only, not the <br>s).
  const lines = await h1.evaluate((e) => { const tops = new Set<number>(); e.childNodes.forEach((n) => { if (n.nodeType === 3 && n.textContent!.trim()) { const r = document.createRange(); r.selectNodeContents(n); [...r.getClientRects()].forEach((x) => tops.add(Math.round(x.top))); } }); return tops.size; });
  expect(lines).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  mkdirSync("test-results", { recursive: true });
  await page.screenshot({ path: "test-results/issue-270-390.png" });
});

test("[#352 RD-05] [#270 RD-02] banner shows truthful future-Drop copy with Join DropList at 390 and still opens the sheet", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator("[data-clock-ready=true]")).toHaveCount(1);
  const banner = page.getByTestId("droplist-join");
  await expect(banner.getByText("Never miss their next Drop", { exact: true })).toBeVisible();
  await expect(banner.getByText("Discover future Drops. Always free.", { exact: true })).toBeVisible();
  const rest = (await page.getByTestId("featured").locator(".hd-rest").boundingBox())!;
  const b = (await banner.boundingBox())!;
  const meal = (await page.getByTestId("featured").locator("h3").first().boundingBox())!;
  expect(b.y).toBeGreaterThan(rest.y);
  // Founder-selected #288 RD-04: the primary action precedes the membership banner.
  const reminder = (await page.getByTestId("featured").getByRole("button", { name: "Remind me about this Drop" }).boundingBox())!;
  expect(b.y).toBeGreaterThanOrEqual(meal.y + meal.height);
  expect(b.y).toBeGreaterThanOrEqual(reminder.y + reminder.height);
  await banner.getByRole("button", { name: /Join DropList/ }).click();
  await expect(page.getByTestId("droplist-sheet")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
