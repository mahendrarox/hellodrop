/** Issue #202 - dealspro-style scrolling top bar + founder logo. Tests carry [#202 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";

const header = (p: Page) => p.getByRole("banner");
const link = (p: Page) => header(p).getByTestId("logo-bubble");
const rgb = (s: string) => s.match(/[\d.]+/g)!.map(Number);
async function scrollTo(p: Page, y: number) {
  // Wait for the server decision before taking an exact document coordinate.
  await expect(p.locator("[data-clock-ready=true]")).toHaveCount(1);
  await p.evaluate(() => document.fonts.ready.then(() => undefined));
  await p.evaluate((n) => window.scrollTo(0, n), y);
  await p.waitForFunction((n) => Math.abs(window.scrollY - n) < 2, y);
  await p.waitForTimeout(600);
}
const D = { width: 1440, height: 600 };
const M = { width: 390, height: 800 };

test("[#202 RD-01] desktop top: pinned, transparent bar, red bubble, H1 uncovered (#218)", async ({ page }) => {
  await page.setViewportSize(D);
  await page.goto("/");
  await scrollTo(page, 0);
  const b = (await header(page).boundingBox())!;
  expect(Math.abs(b.y)).toBeLessThanOrEqual(1);
  expect(b.height).toBe(64);
  const [r, g, bl, a = 1] = rgb(await header(page).evaluate((e) => getComputedStyle(e).backgroundColor));
  expect(a === 0 || Math.max(r, g, bl) < 100).toBe(true);
  const [cr, cg, cb] = rgb(await link(page).evaluate((e) => getComputedStyle(e).fill));
  expect(cr).toBeGreaterThan(200);
  const h1 = (await page.locator("h1").first().boundingBox())!;
  expect(h1.y).toBeGreaterThanOrEqual(b.y + b.height);
  await expect(page.locator("h1").first()).toBeInViewport({ ratio: 1 });
});

test("[#202 RD-02] desktop scrolled 800px: pinned, white .92, red bubble, one row logo + CTA (#218)", async ({ page }) => {
  await page.setViewportSize(D);
  await page.goto("/");
  await scrollTo(page, 800);
  const b = (await header(page).boundingBox())!;
  expect(Math.abs(b.y)).toBeLessThanOrEqual(1);
  expect(b.height).toBeLessThanOrEqual(65);
  const [r, g, bl, a = 1] = rgb(await header(page).evaluate((e) => getComputedStyle(e).backgroundColor));
  expect(Math.min(r, g, bl)).toBeGreaterThanOrEqual(245);
  expect(a).toBeGreaterThanOrEqual(0.9);
  const [cr, cg, cb] = rgb(await link(page).evaluate((e) => getComputedStyle(e).fill));
  expect(cr).toBeGreaterThan(200); expect(Math.max(cg, cb)).toBeLessThan(90);
  const logo = (await page.getByTestId("logo-lockup").boundingBox())!;
  for (const n of ["Get Drop Alerts"]) {
    const l = header(page).getByRole("link", { name: n });
    await expect(l).toBeVisible();
    const lb = (await l.boundingBox())!;
    expect(lb.y).toBeGreaterThanOrEqual(b.y);
    expect(lb.y + lb.height).toBeLessThanOrEqual(b.y + b.height + 1);
  }
  expect(logo.y + logo.height).toBeLessThanOrEqual(b.y + b.height + 1);
});

test("[#202 RD-03] mobile scrolled 800px: pinned, white, logo visible, 64px bar, no overflow (#205)", async ({ page }) => {
  await page.setViewportSize(M);
  await page.goto("/");
  await scrollTo(page, 800);
  const b = (await header(page).boundingBox())!;
  expect(Math.abs(b.y)).toBeLessThanOrEqual(1);
  expect(b.height).toBeLessThanOrEqual(65);
  const [r, g, bl] = rgb(await header(page).evaluate((e) => getComputedStyle(e).backgroundColor));
  expect(Math.min(r, g, bl)).toBeGreaterThanOrEqual(245);
  await expect(page.getByTestId("logo-lockup")).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const n of ["Get Drop Alerts"]) {
    const lb = (await header(page).getByRole("link", { name: n }).boundingBox())!;
    expect(lb.x + lb.width).toBeLessThanOrEqual(390);
    expect(lb.y + lb.height).toBeLessThanOrEqual(b.y + b.height + 1);
  }
});

test("[#202 RD-04] desktop lockup 56px, ratio 1.05, viewBox, meet, no textLength (#218)", async ({ page }) => {
  await page.setViewportSize(D);
  await page.goto("/");
  const svg = page.getByTestId("logo-lockup");
  const b = (await svg.boundingBox())!;
  expect(b.height).toBe(56);
  expect(Math.abs(b.width - 58.8)).toBeLessThanOrEqual(1);
  expect(Math.abs(b.width / b.height - 1.05)).toBeLessThanOrEqual(0.02);
  await expect(svg).toHaveAttribute("viewBox", "0 0 105 100");
  expect(await svg.getAttribute("preserveAspectRatio")).toContain("meet");
  await expect(svg.locator("[textLength]")).toHaveCount(0);
});

test("[#202 RD-05] mobile lockup 56px, ratio 1.05, fully in viewport (#218)", async ({ page }) => {
  await page.setViewportSize(M);
  await page.goto("/");
  const svg = page.getByTestId("logo-lockup");
  const b = (await svg.boundingBox())!;
  expect(b.height).toBe(56);
  expect(Math.abs(b.width / b.height - 1.05)).toBeLessThanOrEqual(0.02);
  await expect(svg).toBeInViewport({ ratio: 1 });
});

test("[#202 RD-06] transition >=0.2s on background/all; back to top restores non-white", async ({ page }) => {
  await page.setViewportSize(D);
  await page.goto("/");
  const t = await header(page).evaluate((e) => {
    const c = getComputedStyle(e);
    return { p: c.transitionProperty, d: c.transitionDuration };
  });
  expect(t.p === "all" || t.p.includes("background")).toBe(true);
  expect(Math.max(...t.d.split(",").map((x) => parseFloat(x)))).toBeGreaterThanOrEqual(0.2);
  await scrollTo(page, 800);
  await scrollTo(page, 0);
  const [r, g, bl, a = 1] = rgb(await header(page).evaluate((e) => getComputedStyle(e).backgroundColor));
  expect(a === 0 || Math.max(r, g, bl) < 100).toBe(true);
});

test("[#202 RD-07] anchor heading clears the bar; mobile max scroll footer promise uncovered", async ({ page }) => {
  for (const vp of [D, M]) {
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
  await page.setViewportSize(M);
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

test("[#202 RD-08] vector lockup #F93A25 alone, no raster, no duplicate wordmark, link name HelloDrop (#218)", async ({ page }) => {
  await page.setViewportSize(D);
  await page.goto("/");
  await expect(page.getByTestId("logo-bubble")).toHaveAttribute("fill", /^#f93a25$/i);
  await expect(page.getByTestId("logo-hello")).toHaveCSS("fill", "rgb(255, 255, 255)");
  await expect(page.getByTestId("wordmark")).toHaveCount(0);
  await expect(header(page).locator("img, picture, image")).toHaveCount(0);
  expect(await header(page).innerHTML()).not.toContain("data:image");
  const txt = await header(page).evaluate((e) => {
    const c = e.cloneNode(true) as HTMLElement;
    c.querySelectorAll("svg").forEach((n) => n.remove());
    return (c.textContent || "").trim();
  });
  expect(txt).toBe("Get Drop Alerts");
  const home = header(page).getByRole("link", { name: "HelloDrop", exact: true });
  await expect(home).toHaveCount(1);
  expect((await home.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});
