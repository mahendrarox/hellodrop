/** Issue #198 - sticky top banner. Tests carry [#198 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";

const header = (p: Page) => p.getByRole("banner");
async function scrollBy(p: Page, y: number) {
  await p.evaluate((n) => window.scrollTo(0, n), y);
  await p.waitForFunction((n) => window.scrollY >= n - 1, y);
}

// Exercise the upcoming test Drop independently of today’s date.
test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date("2026-12-13T15:00:00Z")); });

test("[#198 RD-01] desktop header stays pinned at viewport top after 800px scroll", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto("/");
  await scrollBy(page, 800);
  const b = (await header(page).boundingBox())!;
  expect(Math.abs(b.y)).toBeLessThanOrEqual(1);
  await expect(page.getByTestId("logo-lockup")).toBeInViewport();
  await expect(header(page).getByRole("link", { name: "Get Drop Alerts" })).toBeInViewport();
});

test("[#198 RD-02] mobile header stays pinned at viewport top after 800px scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  await scrollBy(page, 800);
  const b = (await header(page).boundingBox())!;
  expect(Math.abs(b.y)).toBeLessThanOrEqual(1);
  await expect(page.getByTestId("logo-lockup")).toBeInViewport();
});

test("[#198 RD-03] header is transparent over the dark hero at the top (backdrop blur superseded by #202)", async ({ page }) => {
  await page.goto("/");
  const bg = await header(page).evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).toBe("rgba(0, 0, 0, 0)");
});

test("[#198 RD-04] logo keeps 105/100 proportions (#218), viewBox and no textLength", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto("/");
  await scrollBy(page, 800);
  const svg = page.getByTestId("logo-lockup");
  const b = (await svg.boundingBox())!;
  expect(Math.abs(b.width / b.height - 1.05)).toBeLessThanOrEqual(0.02);
  await expect(svg).toHaveAttribute("viewBox", "0 0 105 100");
  await expect(svg.locator("[textLength]")).toHaveCount(0);
  expect(await svg.getAttribute("textLength")).toBeNull();
});

test("[#198 RD-05] How Drops Work anchor jump leaves the heading below the fixed header (#205)", async ({ page }) => {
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
});

test("[#198 RD-06] mobile at max scroll: footer promise not covered by either bar", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.locator(".hd-bar")).toBeVisible();
  await page.waitForTimeout(500);
  const f = (await page.getByTestId("footer-promise").boundingBox())!;
  const hb = (await header(page).boundingBox())!;
  expect(f.y).toBeGreaterThanOrEqual(hb.y + hb.height);
  await expect(page.getByTestId("footer-promise")).toBeInViewport({ ratio: 1 });
  const bar = page.locator(".hd-bar");
  if (await bar.count()) {
    const bb = (await bar.boundingBox())!;
    expect(f.y + f.height).toBeLessThanOrEqual(bb.y);
  }
});

test("[#198 RD-07] hero headline is not covered by header at initial load", async ({ page }) => {
  for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 800 }]) {
    await page.setViewportSize(vp);
    await page.goto("/");
    const h = (await page.getByTestId("hero-title").boundingBox())!;
    const hb = (await header(page).boundingBox())!;
    expect(h.y).toBeGreaterThanOrEqual(hb.y + hb.height);
    await expect(page.getByTestId("hero-title")).toBeInViewport();
    await expect(page.getByText("Great food.")).toBeVisible();
  }
});
