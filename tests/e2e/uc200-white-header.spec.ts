/** Issue #200 - white scrolled header + larger logo. Tests carry [#200 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";

const header = (p: Page) => p.getByRole("banner");
const firstLink = (p: Page) => header(p).getByTestId("logo-bubble");
async function scrollTo(p: Page, y: number) {
  // Wait for the server decision before taking an exact document coordinate.
  await expect(p.locator("[data-clock-ready=true]")).toHaveCount(1);
  await p.evaluate(() => document.fonts.ready.then(() => undefined));
  await p.evaluate((n) => window.scrollTo(0, n), y);
  await p.waitForFunction((n) => Math.abs(window.scrollY - n) < 2, y);
  await p.waitForTimeout(500);
}
const rgb = (s: string) => s.match(/[\d.]+/g)!.map(Number);

test("[#200 RD-01] desktop scrolled 800px: header pinned, white .92, red bubble (#218)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto("/");
  await scrollTo(page, 800);
  const b = (await header(page).boundingBox())!;
  expect(Math.abs(b.y)).toBeLessThanOrEqual(1);
  const [r, g, bl, a = 1] = rgb(await header(page).evaluate((e) => getComputedStyle(e).backgroundColor));
  expect(Math.min(r, g, bl)).toBeGreaterThanOrEqual(245);
  expect(a).toBeGreaterThanOrEqual(0.9);
  const [cr, cg, cb] = rgb(await firstLink(page).evaluate((e) => getComputedStyle(e).fill));
  expect(cr).toBeGreaterThan(200); expect(Math.max(cg, cb)).toBeLessThan(90);
});

test("[#200 RD-02] at scrollY 0 header is transparent and bubble red (#218)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto("/");
  await scrollTo(page, 0);
  const [r, g, bl, a = 1] = rgb(await header(page).evaluate((e) => getComputedStyle(e).backgroundColor));
  expect(a === 0 || Math.max(r, g, bl) < 100).toBe(true);
  const [cr, cg, cb] = rgb(await firstLink(page).evaluate((e) => getComputedStyle(e).fill));
  expect(cr).toBeGreaterThan(200);
});

test("[#200 RD-03] mobile 390px scrolled 800px: pinned, white, logo visible", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  await scrollTo(page, 800);
  const b = (await header(page).boundingBox())!;
  expect(Math.abs(b.y)).toBeLessThanOrEqual(1);
  const [r, g, bl] = rgb(await header(page).evaluate((e) => getComputedStyle(e).backgroundColor));
  expect(Math.min(r, g, bl)).toBeGreaterThanOrEqual(245);
  await expect(page.getByTestId("logo-lockup")).toBeInViewport({ ratio: 1 });
});

test("[#200 RD-04] desktop lockup 56px (#218), ratio 1.05, viewBox, no textLength", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto("/");
  const svg = page.getByTestId("logo-lockup");
  const b = (await svg.boundingBox())!;
  expect(b.height).toBe(56);
  expect(Math.abs(b.width / b.height - 1.05)).toBeLessThanOrEqual(0.02);
  await expect(svg).toHaveAttribute("viewBox", "0 0 105 100");
  await expect(svg.locator("[textLength]")).toHaveCount(0);
});

test("[#200 RD-05] mobile lockup 56px (#218) with ratio 1.05", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  const b = (await page.getByTestId("logo-lockup").boundingBox())!;
  expect(b.height).toBe(56);
  expect(Math.abs(b.width / b.height - 1.05)).toBeLessThanOrEqual(0.02);
});

test("[#200 RD-06] header transition covers background-color for at least 0.2s", async ({ page }) => {
  await page.goto("/");
  const t = await header(page).evaluate((e) => {
    const c = getComputedStyle(e);
    return { p: c.transitionProperty, d: c.transitionDuration };
  });
  expect(t.p === "all" || t.p.includes("background")).toBe(true);
  expect(Math.max(...t.d.split(",").map((x) => parseFloat(x)))).toBeGreaterThanOrEqual(0.2);
});

test("[#200 RD-07] scrolling back to top restores non-white header background", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto("/");
  await scrollTo(page, 800);
  await scrollTo(page, 0);
  const [r, g, bl, a = 1] = rgb(await header(page).evaluate((e) => getComputedStyle(e).backgroundColor));
  expect(a === 0 || Math.max(r, g, bl) < 100).toBe(true);
});

test("[#200 RD-08] anchor jump clears header; mobile max scroll footer promise uncovered", async ({ page }) => {
  for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 800 }]) {
    await page.setViewportSize(vp);
    await page.goto("/");
    await page.goto("/#how-drops-work");
    await page.waitForFunction(() => window.scrollY > 100);
    await page.waitForTimeout(800);
    const h = (await page.locator("#how-h").boundingBox())!;
    const hb = (await header(page).boundingBox())!;
    expect(h.y).toBeGreaterThanOrEqual(hb.y + hb.height - 1);
    await expect(page.locator("#how-h")).toBeInViewport({ ratio: 1 });
  }
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(600);
  const f = (await page.getByTestId("footer-promise").boundingBox())!;
  const hb = (await header(page).boundingBox())!;
  expect(f.y).toBeGreaterThanOrEqual(hb.y + hb.height);
  await expect(page.getByTestId("footer-promise")).toBeInViewport({ ratio: 1 });
  const bar = page.locator(".hd-bar");
  if (await bar.count()) {
    const bb = (await bar.first().boundingBox())!;
    expect(f.y + f.height).toBeLessThanOrEqual(bb.y);
  }
});
