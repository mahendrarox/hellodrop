/** Issue #184 - logo adoption: header lockup, favicon, app icon. Tests carry [#184 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const link = (page: Page) => page.getByRole("banner").getByRole("link", { name: "HelloDrop", exact: true });

test("[#184 RD-01] header shows the SVG icon beside the wordmark as the home link named exactly HelloDrop", async ({ page }) => {
  await page.goto("/");
  const l = link(page);
  await expect(l).toHaveCount(1);
  await expect(l).toHaveAttribute("href", "/");
  await expect(l.locator("svg circle")).toHaveCount(1);
  await expect(l.locator("svg path")).toHaveCount(1);
  await expect(l.getByTestId("wordmark")).toHaveText("HelloDrop");
});

test("[#184 RD-02] the logo is inline vector geometry with no img element or data:image", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("img, picture")).toHaveCount(0);
  const html = await page.content();
  expect(html).not.toContain("data:image");
  await expect(page.getByTestId("logo-icon")).toBeVisible();
  await expect(page.getByTestId("logo-icon").locator("circle")).toHaveCount(1);
});

test("[#184 RD-03] icon circle and Drop are #F93A25, Hello is white", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("logo-icon").locator("circle")).toHaveCSS("fill", "rgb(249, 58, 37)");
  await expect(page.getByTestId("logo-icon").locator("path")).toHaveCSS("fill", "rgb(255, 255, 255)");
  await expect(page.getByTestId("wordmark-drop")).toHaveCSS("color", "rgb(249, 58, 37)");
  await expect(page.getByTestId("wordmark-hello")).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(page.getByRole("banner").locator("xpath=..")).toHaveCSS("background-color", "rgb(0, 0, 0)");
});

test("[#184 RD-04] head links an SVG favicon with the red circle and a droplet path", async ({ page, request }) => {
  await page.goto("/");
  const href = await page.locator('head link[rel="icon"][type="image/svg+xml"], head link[rel="icon"][href$=".svg"], head link[rel="icon"][href*=".svg"]').first().getAttribute("href");
  expect(href).toBeTruthy();
  const res = await request.get(new URL(href!, page.url()).toString());
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("image/svg+xml");
  const svg = await res.text();
  expect(svg).toMatch(/<circle[^>]*fill="#F93A25"/i);
  expect(svg).toMatch(/<path[^>]*d="[^"]+"[^>]*fill="#fff"/i);
  expect(svg).not.toContain("<image");
});

test("[#184 RD-05] head links a 180x180 PNG apple-touch-icon", async ({ page, request }) => {
  await page.goto("/");
  const href = await page.locator('head link[rel="apple-touch-icon"]').first().getAttribute("href");
  expect(href).toBeTruthy();
  const res = await request.get(new URL(href!, page.url()).toString());
  expect(res.status()).toBe(200);
  const buf = await res.body();
  expect([...buf.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(buf.readUInt32BE(16)).toBe(180);
  expect(buf.readUInt32BE(20)).toBe(180);
});

test("[#184 RD-07] the only H1, the footer promise and the opt-in / STOP text are exact", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.locator("h1")).toHaveText("Great food. Limited drops. Gone fast.");
  await expect(page.getByTestId("footer-promise")).toHaveText("Limited quantities. Prepaid orders. Fresh pickup.");
  await expect(page.getByTestId("footer-optin")).toHaveText("Text alerts are opt-in. Reply STOP at any time to opt out.");
});

async function expectLockup(page: Page) {
  await page.goto("/");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await expect(page.getByTestId("logo-icon")).toBeVisible();
  await expect(page.getByTestId("wordmark")).toBeVisible();
}

test("[#184 RD-08] at 390px the lockup has no overflow and icon and wordmark are visible", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await expectLockup(page);
});

test("[#184 RD-09] at 1440px the lockup has no overflow and icon and wordmark are visible", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await expectLockup(page);
});

test("[#184 RD-10] the logo link is keyboard reachable with a visible focus indicator and a 44px target", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  const l = link(page);
  await expect(l).toBeFocused();
  const info = await l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { w: r.width, h: r.height, fv: el.matches(":focus-visible"), outline: cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0 };
  });
  expect(info.fv).toBe(true);
  expect(info.outline).toBe(true);
  expect(info.w).toBeGreaterThanOrEqual(44);
  expect(info.h).toBeGreaterThanOrEqual(44);
});
