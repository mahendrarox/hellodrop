/** Issue #194 - full hello DROP speech-bubble lockup in the header. Tests carry [#194 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const link = (page: Page) => page.getByRole("banner").getByRole("link", { name: "HelloDrop", exact: true });

test("[#194 RD-01] header renders the full lockup as the home link named HelloDrop, with no wordmark text or standalone icon", async ({ page }) => {
  await page.goto("/");
  const l = link(page);
  await expect(l).toHaveCount(1);
  await expect(l).toHaveAttribute("href", "/");
  await expect(l).toHaveAccessibleName("HelloDrop");
  const lockup = l.locator("svg[data-testid='logo-lockup']");
  await expect(lockup).toHaveCount(1);
  await expect(lockup.getByTestId("logo-bubble")).toHaveCount(1);
  await expect(lockup.getByTestId("logo-hello")).toHaveText("hello");
  await expect(lockup.locator("text").filter({ hasText: /^(D|R|P)$/ })).toHaveCount(3);
  await expect(lockup.getByTestId("logo-o")).toHaveCount(1);
  await expect(lockup.getByTestId("logo-droplet")).toHaveCount(1);
  await expect(page.getByTestId("wordmark")).toHaveCount(0);
  await expect(page.getByTestId("logo-icon")).toHaveCount(0);
  await expect(page.getByRole("banner").locator("a").first().locator(":scope > :not(svg)")).toHaveCount(0);
  await expect(page.getByRole("banner").getByText(/HelloDrop/)).toHaveCount(0);
});

test("[#194 RD-02] the lockup is vector SVG with no img or data:image and a transparent background", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("logo-lockup")).toBeVisible();
  await expect(page.locator("img, picture, image")).toHaveCount(0);
  expect(await page.content()).not.toContain("data:image");
  await expect(page.getByTestId("logo-lockup")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(link(page)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  // #198: the banner is now a transparent at top (#202); the logo itself stays transparent.
  await expect(page.getByRole("banner")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.getByRole("banner").locator("xpath=..")).toHaveCSS("background-color", "rgb(0, 0, 0)");
});

test("[#194 RD-03] bubble fill is #F93A25 and the lettering is #fff", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("logo-bubble")).toHaveCSS("fill", "rgb(249, 58, 37)");
  await expect(page.getByTestId("logo-tail")).toHaveCSS("fill", "rgb(249, 58, 37)");
  for (const id of ["logo-hello", "logo-d", "logo-r", "logo-o", "logo-p"]) {
    await expect(page.getByTestId(id)).toHaveCSS("fill", "rgb(255, 255, 255)");
  }
});

test("[#194 RD-04] at 390px and 1440px the lockup is visible, within 54-160px wide (floor lowered by #202: mobile logo is 52px+ tall), with no overflow", async ({ page }) => {
  for (const [width, height] of [[390, 800], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    const lockup = page.getByTestId("logo-lockup");
    await expect(lockup).toBeVisible();
    const box = (await lockup.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(54);
    expect(box.width).toBeLessThanOrEqual(160);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
});

test("[#194 RD-05] head links the #188 bubble-droplet SVG favicon in #F93A25 and a 180x180 PNG apple-touch-icon", async ({ page, request }) => {
  await page.goto("/");
  const svgHref = await page.locator('head link[rel="icon"][href*=".svg"]').first().getAttribute("href");
  expect(svgHref).toBeTruthy();
  const svgRes = await request.get(new URL(svgHref!, page.url()).toString());
  expect(svgRes.status()).toBe(200);
  const svg = await svgRes.text();
  expect(svg).toMatch(/<rect[^>]*rx="[^"]+"[^>]*fill="#F93A25"/i);
  expect(svg).toMatch(/<path[^>]*fill="#F93A25"/i);
  expect(svg).toMatch(/<path[^>]*fill="#fff"/i);
  expect(svg).not.toContain("<image");
  const pngHref = await page.locator('head link[rel="apple-touch-icon"]').first().getAttribute("href");
  const pngRes = await request.get(new URL(pngHref!, page.url()).toString());
  expect(pngRes.status()).toBe(200);
  const buf = await pngRes.body();
  expect([...buf.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(buf.readUInt32BE(16)).toBe(180);
  expect(buf.readUInt32BE(20)).toBe(180);
});

test("[#194 RD-06] title, meta description and robots are exact", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("HelloDrop — Limited Food Drops Near You");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", "Discover limited-batch food drops from local restaurants. Prepaid orders. Fresh pickup.");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");
});

test("[#194 RD-07] H1, Drop #1 card and footer promise are preserved", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.locator("h1")).toHaveText("Great food. Limited drops. Gone fast.");
  await expect(page.getByText("Regular Taco Family Meal").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Opening soon", exact: true }).first()).toBeVisible();
  await expect(page.getByTestId("footer-promise")).toHaveText("Limited quantities. Prepaid orders. Fresh pickup.");
});

test("[#194 RD-08] the logo link has keyboard focus, a 44px target, and the page has no mailto, support, signup or /studio link", async ({ page }) => {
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
  expect(await page.content()).not.toMatch(/support@|mailto:/i);
  await expect(page.locator('input[type="email"], form')).toHaveCount(0);
  const hrefs = await page.locator("a[href]").evaluateAll((as) => as.map((a) => new URL((a as HTMLAnchorElement).href).pathname));
  expect(hrefs.filter((p) => p === "/studio" || p.startsWith("/studio/"))).toEqual([]);
});
