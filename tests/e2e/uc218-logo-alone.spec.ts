/** Issue #218 - hello DROP lockup alone in the top bar. Tests carry [#218 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";
const header = (p: Page) => p.getByRole("banner");
const D = { width: 1440, height: 900 };
const M = { width: 390, height: 800 };
async function scrollTo(p: Page, y: number) {
  await p.evaluate((n) => window.scrollTo(0, n), y);
  await p.waitForFunction((n) => Math.abs(window.scrollY - n) < 2, y);
  await p.waitForTimeout(500);
}

// Exercise the upcoming test Drop independently of today’s date.
test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date("2026-12-13T15:00:00Z")); });

test("[#218 RD-01] desktop bar: only lockup and CTA, no tabs, no duplicate wordmark", async ({ page }) => {
  await page.setViewportSize(D); await page.goto("/");
  await expect(page.getByTestId("logo-lockup")).toBeVisible();
  await expect(page.getByTestId("wordmark")).toHaveCount(0);
  await expect(header(page).getByText("How Drops Work")).toHaveCount(0);
  await expect(header(page).getByText("For restaurants")).toHaveCount(0);
  await expect(header(page).getByRole("navigation")).toHaveCount(0);
  const links = await header(page).getByRole("link").allInnerTexts();
  expect(links.map((t) => t.trim())).toEqual(["hello\nD\nR\nP", "Get Drop Alerts"]);
});

test("[#218 RD-02] desktop lockup 56px exact 105/100, hello 80% of DROP, droplet O, tail bottom-right", async ({ page }) => {
  await page.setViewportSize(D); await page.goto("/"); await scrollTo(page, 0);
  const b = (await page.getByTestId("logo-lockup").boundingBox())!;
  expect(b.height).toBe(56);
  expect(Math.abs(b.width / b.height - 1.05)).toBeLessThanOrEqual(0.02);
  await expect(page.getByTestId("logo-lockup")).toHaveAttribute("viewBox", "0 0 105 100");
  await expect(page.getByTestId("logo-lockup")).toHaveAttribute("preserveAspectRatio", "xMidYMid meet");
  const sizes = await page.evaluate(() => {
    const f = (id: string) => Number(document.querySelector(`[data-testid=${id}]`)!.getAttribute("font-size"));
    return { hello: f("logo-hello"), drop: f("logo-d") };
  });
  expect(sizes.hello / sizes.drop).toBeCloseTo(0.8, 2);
  await expect(page.getByTestId("logo-hello")).toHaveText("hello");
  await expect(page.getByTestId("logo-droplet")).toHaveCount(1);
  await expect(page.getByTestId("logo-o")).toHaveCount(1);
  const tail = (await page.getByTestId("logo-tail").boundingBox())!;
  expect(tail.x).toBeGreaterThan(b.x + b.width / 2);
  expect(tail.y).toBeGreaterThan(b.y + b.height / 2);
});

test("[#218 RD-03] mobile 390 lockup 56px readable, CTA visible, no tabs/hamburger/overflow", async ({ page }) => {
  await page.setViewportSize(M); await page.goto("/"); await scrollTo(page, 0);
  const b = (await page.getByTestId("logo-lockup").boundingBox())!;
  expect(b.height).toBe(56);
  expect(Math.abs(b.width / b.height - 1.05)).toBeLessThanOrEqual(0.02);
  await expect(header(page).getByRole("link", { name: "Get Drop Alerts" })).toBeVisible();
  await expect(header(page).getByRole("button")).toHaveCount(0);
  await expect(page.getByTestId("wordmark")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("[#218 RD-04] scrolled: white .92 blur border, lockup 50px, no tabs/wordmark desktop+mobile", async ({ page }) => {
  for (const vp of [D, M]) {
    await page.setViewportSize(vp); await page.goto("/"); await scrollTo(page, 200);
    const bg = await header(page).evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(bg).toBe("rgba(255, 255, 255, 0.92)");
    const blur = await header(page).evaluate((e) => getComputedStyle(e).backdropFilter);
    expect(blur).toContain("blur(12px)");
    const b = (await page.getByTestId("logo-lockup").boundingBox())!;
    expect(b.height).toBe(50);
    await expect(page.getByTestId("wordmark")).toHaveCount(0);
    await expect(header(page).getByText("How Drops Work")).toHaveCount(0);
  }
});

test("[#218 RD-05] Drop card $25 Opening soon unchanged", async ({ page }) => {
  await page.setViewportSize(M); await page.goto("/");
  await expect(page.getByText("Regular Taco Family Meal").first()).toBeVisible();
  await expect(page.getByTestId("meal-price")).toHaveText("$25");
  await expect(page.getByRole("button", { name: "Remind me about this Drop" }).first()).toBeVisible();
});
