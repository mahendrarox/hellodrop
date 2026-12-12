/** Issue #187 - final speech-bubble droplet icon. Tests carry [#187 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const link = (page: Page) => page.getByRole("banner").getByRole("link", { name: "HelloDrop", exact: true });

test("[#187 RD-01][#190 RD-08] header shows the speech-bubble icon with droplet and tail beside the wordmark, no circle", async ({ page }) => {
  await page.goto("/");
  const l = link(page);
  await expect(l).toHaveCount(1);
  await expect(l).toHaveAttribute("href", "/");
  const icon = l.getByTestId("logo-icon");
  await expect(icon.locator("rect[rx]")).toHaveCount(1);
  await expect(icon.getByTestId("logo-tail")).toHaveCount(1);
  await expect(icon.getByTestId("logo-droplet")).toHaveCount(1);
  await expect(page.getByRole("banner").locator("circle")).toHaveCount(0);
  await expect(l.getByTestId("wordmark")).toHaveText("HelloDrop");
});

test("[#187 RD-02] the icon is an SVG node with no img or data:image logo", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("logo-icon")).toBeVisible();
  await expect(page.locator("img, picture, image")).toHaveCount(0);
  expect(await page.content()).not.toContain("data:image");
});

test("[#187 RD-03] icon fill and Drop are #F93A25, Hello is white on black", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("logo-bubble")).toHaveCSS("fill", "rgb(249, 58, 37)");
  await expect(page.getByTestId("logo-tail")).toHaveCSS("fill", "rgb(249, 58, 37)");
  await expect(page.getByTestId("wordmark-drop")).toHaveCSS("color", "rgb(249, 58, 37)");
  await expect(page.getByTestId("wordmark-hello")).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(page.getByRole("banner").locator("xpath=..")).toHaveCSS("background-color", "rgb(0, 0, 0)");
});

test("[#187 RD-04] the linked SVG favicon holds the bubble and droplet vector in #F93A25", async ({ page, request }) => {
  await page.goto("/");
  const href = await page.locator('head link[rel="icon"][href*=".svg"]').first().getAttribute("href");
  expect(href).toBeTruthy();
  const res = await request.get(new URL(href!, page.url()).toString());
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("image/svg+xml");
  const svg = await res.text();
  expect(svg).toMatch(/<rect[^>]*rx="[^"]+"[^>]*fill="#F93A25"/i);
  expect(svg).toMatch(/<path[^>]*fill="#F93A25"/i);
  expect(svg).toMatch(/<path[^>]*fill="#fff"/i);
  expect(svg).not.toContain("<circle");
  expect(svg).not.toContain("<image");
});

test("[#187 RD-05] the apple-touch-icon is a 180x180 PNG", async ({ page, request }) => {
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

test("[#187 RD-06] title, meta description and robots are the locked values", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("HelloDrop — Limited Food Drops Near You");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", "Discover limited-batch food drops from local restaurants. Prepaid orders. Fresh pickup.");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");
});

test("[#187 RD-07] the only H1, footer promise and opt-in / STOP text are exact", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.locator("h1")).toHaveText("Great food. Limited drops. Gone fast.");
  await expect(page.getByTestId("footer-promise")).toHaveText("Limited quantities. Prepaid orders. Fresh pickup.");
  await expect(page.getByTestId("footer-optin")).toContainText("STOP");
});

test("[#187 RD-08] at 390px and 1440px the lockup has no overflow and icon and wordmark are visible", async ({ page }) => {
  for (const [width, height] of [[390, 800], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await expect(page.getByTestId("logo-icon")).toBeVisible();
    await expect(page.getByTestId("wordmark")).toBeVisible();
  }
});

test("[#187 RD-09] the logo link has focus, a 44px target, and no mailto, support, signup or /studio link", async ({ page }) => {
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
  await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
  const html = await page.content();
  expect(html).not.toMatch(/support@|mailto:/i);
  await expect(page.locator('input[type="email"], form')).toHaveCount(0);
  const hrefs = await page.locator("a[href]").evaluateAll((as) => as.map((a) => new URL((a as HTMLAnchorElement).href).pathname));
  expect(hrefs.filter((p) => p === "/studio" || p.startsWith("/studio/"))).toEqual([]);
});
