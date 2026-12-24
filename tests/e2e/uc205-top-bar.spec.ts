import { expectOfficialLogo } from "./fixtures/official-logo";
/** Issue #205 - top bar exactly like dealspro.ai. Tests carry [#205 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";

const header = (p: Page) => p.getByRole("banner");
const cta = (p: Page) => header(p).getByRole("link", { name: "Get Drop Alerts", exact: true });
const D = { width: 1440, height: 900 };
const M = { width: 390, height: 800 };
async function scrollTo(p: Page, y: number) {
  await p.evaluate((n) => window.scrollTo(0, n), y);
  await p.waitForFunction((n) => Math.abs(window.scrollY - n) < 2, y);
  await p.waitForTimeout(500);
}
const css = (p: Page, sel: string, prop: string) =>
  p.locator(sel).first().evaluate((e, k) => getComputedStyle(e).getPropertyValue(k), prop);

// Exercise the upcoming test Drop independently of today’s date.
test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date("2026-12-13T15:00:00Z")); });

test("[#205 RD-01] desktop top: fixed 64px bar, inner max 1120 centered, padding 20, transparent", async ({ page }) => {
  await page.setViewportSize(D); await page.goto("/"); await scrollTo(page, 0);
  expect(await css(page, "header", "position")).toBe("fixed");
  const inner = (await page.locator(".hd-header-inner").boundingBox())!;
  expect(inner.height).toBe(64); expect(inner.width).toBe(1120);
  expect(Math.abs(inner.x - (1440 - inner.width) / 2)).toBeLessThanOrEqual(8); // centered (scrollbar shifts it)
  expect(await css(page, "header", "padding-left")).toBe("20px");
  expect(await css(page, "header", "padding-right")).toBe("20px");
  expect(await css(page, "header", "background-color")).toBe("rgba(0, 0, 0, 0)");
});

test("[#205 RD-02] desktop scrolled past 60: white .92 blur 12 border #E4E4E7, top restores", async ({ page }) => {
  await page.setViewportSize(D); await page.goto("/"); await scrollTo(page, 200);
  expect(await css(page, "header", "background-color")).toBe("rgba(255, 255, 255, 0.92)");
  expect(await css(page, "header", "backdrop-filter")).toContain("blur(12px)");
  expect(await css(page, "header", "border-bottom-width")).toBe("1px");
  expect(await css(page, "header", "border-bottom-color")).toBe("rgb(228, 228, 231)");
  await scrollTo(page, 0);
  expect(await css(page, "header", "background-color")).toBe("rgba(0, 0, 0, 0)");
  expect(await css(page, "header", "border-bottom-width")).toBe("0px");
});

test("[#205 RD-03] desktop logo: hello DROP lockup alone 56px, scrolled 50px (#218)", async ({ page }) => {
  await page.setViewportSize(D); await page.goto("/"); await scrollTo(page, 0);
  const icon = (await page.getByTestId("logo-lockup").boundingBox())!;
  expect(icon.height).toBe(56);
  expect(Math.abs(icon.width / icon.height - 1.05)).toBeLessThanOrEqual(0.02);
  await expect(page.getByTestId("wordmark")).toHaveCount(0);
  await expectOfficialLogo(page.getByTestId("logo-lockup"));
  await scrollTo(page, 200);
  const icon2 = (await page.getByTestId("logo-lockup").boundingBox())!;
  expect(icon2.height).toBe(50);
});

test("[#205 RD-04] desktop bar has no nav tabs, only logo lockup and CTA", async ({ page }) => {
  await page.setViewportSize(D); await page.goto("/");
  await expect(header(page).getByText("How Drops Work")).toHaveCount(0);
  await expect(header(page).getByText("For restaurants")).toHaveCount(0);
  await expect(header(page).getByRole("navigation")).toHaveCount(0);
  const links = await header(page).getByRole("link").allInnerTexts();
  await expect(page.getByRole("banner").getByRole("link").first()).toHaveAccessibleName("HelloDrop");
  expect(links.map((t) => t.trim())).toEqual(["", "Get Drop Alerts"]);
});

test("[#205 RD-05] desktop CTA white on #F93A25 padding 10/20 font 13/700 radius 12", async ({ page }) => {
  await page.setViewportSize(D); await page.goto("/");
  await expect(cta(page)).toBeVisible();
  await expect(cta(page)).toHaveCSS("color", "rgb(255, 255, 255)");
  // Issue #270 supersedes the solid-red fill: the pill is now an outline.
  await expect(cta(page)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(cta(page)).toHaveCSS("border-top-color", "rgb(249, 58, 37)");
  await expect(cta(page)).toHaveCSS("padding", "10px 14px");
  await expect(cta(page)).toHaveCSS("font-size", "13px");
  await expect(cta(page)).toHaveCSS("font-weight", "700");
  await expect(cta(page)).toHaveCSS("border-radius", "12px");
});

test("[#205 RD-06] mobile 390 top: 64px, no tabs no hamburger, lockup 56px, CTA visible, no overflow (#218)", async ({ page }) => {
  await page.setViewportSize(M); await page.goto("/"); await scrollTo(page, 0);
  const b = (await header(page).boundingBox())!; expect(b.height).toBe(64);
  await expect(header(page).getByText("How Drops Work")).toHaveCount(0);
  await expect(header(page).getByText("For restaurants")).toHaveCount(0);
  await expect(header(page).getByRole("button")).toHaveCount(0);
  const icon = (await page.getByTestId("logo-lockup").boundingBox())!;
  expect(icon.height).toBe(56);
  await expect(page.getByTestId("wordmark")).toHaveCount(0);
  await expect(cta(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("[#205 RD-07] mobile scrolled: white .92 blur, lockup 50px, CTA unchanged, no tabs (#218)", async ({ page }) => {
  await page.setViewportSize(M); await page.goto("/"); await scrollTo(page, 200);
  expect(await css(page, "header", "background-color")).toBe("rgba(255, 255, 255, 0.92)");
  expect(await css(page, "header", "backdrop-filter")).toContain("blur(12px)");
  const icon = (await page.getByTestId("logo-lockup").boundingBox())!;
  expect(icon.height).toBe(50);
  await expect(page.getByTestId("wordmark")).toHaveCount(0);
  await expect(cta(page)).toBeVisible();
  await expect(cta(page)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(cta(page)).toHaveCSS("border-top-color", "rgb(249, 58, 37)");
  await expect(header(page).getByText("How Drops Work")).toHaveCount(0);
});

test("[#205 RD-08] hero badge 76-92px from top desktop and mobile; anchors scroll-margin-top 76", async ({ page }) => {
  for (const vp of [D, M]) {
    await page.setViewportSize(vp); await page.goto("/"); await scrollTo(page, 0);
    const badge = (await page.locator(".hd-eyebrow").boundingBox())!;
    expect(badge.y).toBeGreaterThanOrEqual(76); expect(badge.y).toBeLessThanOrEqual(92);
  }
  for (const id of ["#how-drops-work", "#restaurants", "#release-calendar"])
    expect(await css(page, id, "scroll-margin-top")).toBe("76px");
});

test("[#205 RD-09] Drop card $25 Opening soon and mobile sticky claim bar unchanged, footer uncovered", async ({ page }) => {
  await page.setViewportSize(M); await page.goto("/");
  await expect(page.getByText("Regular Taco Family Meal").first()).toBeVisible();
  await expect(page.getByTestId("meal-price")).toHaveText("$25");
  await expect(page.getByRole("button", { name: "Remind me about this Drop" }).first()).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.locator(".hd-bar")).toBeVisible();
  await page.waitForTimeout(500);
  const f = (await page.getByTestId("footer-promise").boundingBox())!;
  const bar = (await page.locator(".hd-bar").boundingBox())!;
  expect(f.y + f.height).toBeLessThanOrEqual(bar.y);
  await expect(page.getByTestId("footer-promise")).toBeInViewport({ ratio: 1 });
});
