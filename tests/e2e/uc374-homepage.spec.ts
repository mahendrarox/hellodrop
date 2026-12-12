/** Issue #186 - UC-374 customer-ready homepage, browser tests. Tests carry [#186 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";

const LIVE = `http://127.0.0.1:${process.env.E2E_LIVE_PORT || 3101}/`;
const LIVE_HREF = "https://pay.example.test/e2e-drop-one";
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const INTERACTIVE = "a[href], button:not(:disabled), input, select, textarea, [tabindex]";

test("[#186 RD-08] the photo slot is a branded placeholder: no img or video, no approved-video request", async ({ page }) => {
  const reqs: string[] = [];
  page.on("request", (r) => reqs.push(r.url()));
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByTestId("photo-slot")).toBeVisible();
  await expect(page.getByTestId("photo-slot").getByTestId("photo-slot-mark")).toHaveCount(1);
  await expect(page.locator("img, video, audio, picture, source")).toHaveCount(0);
  expect(reqs.filter((u) => u.includes("approved-video") || /\.(jpe?g|png|webp|webm|mp4)(\?|$)/i.test(u))).toEqual([]);
});

test("[#186 RD-09] at 390px in the live state the sticky bar shows $25 and the exact claim link", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(LIVE);
  const bar = page.getByTestId("sticky-claim");
  await expect(bar).toBeVisible();
  await expect(bar.getByTestId("bar-price")).toHaveText("$25");
  const link = bar.getByRole("link", { name: "Claim this Drop — $25", exact: true });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", LIVE_HREF);
});

test("[#186 RD-10] at 390px opening soon the bar is a disabled control and does not cover the footer promise", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  const bar = page.getByTestId("sticky-claim");
  await expect(bar).toBeVisible();
  await expect(bar.getByTestId("bar-price")).toHaveText("$25");
  const ctl = bar.getByTestId("bar-claim");
  await expect(ctl).toBeDisabled();
  await expect(ctl).toHaveText("Opening soon");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const promise = page.getByTestId("footer-promise");
  await expect(promise).toBeVisible();
  const [p, b] = await Promise.all([promise.boundingBox(), bar.boundingBox()]);
  expect(p!.y + p!.height).toBeLessThanOrEqual(b!.y);
  const opt = await page.getByTestId("footer-optin").boundingBox();
  expect(opt!.y + opt!.height).toBeLessThanOrEqual(b!.y);
});

test("[#186 RD-11] at 1440px there is no sticky bar and all sections render without overflow", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(LIVE);
  await expect(page.getByTestId("sticky-claim")).toBeHidden();
  await expect(page.getByTestId("bar-claim")).toBeHidden();
  for (const id of ["featured-card", "how-drops-work", "restaurants"]) await expect(page.getByTestId(id)).toBeVisible();
  await expect(page.getByRole("contentinfo")).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("[#186 RD-12] at 390px the featured card and all sections render without horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  for (const url of ["/", LIVE]) {
    await page.goto(url);
    for (const id of ["hero", "featured-card", "how-drops-work", "restaurants"]) await expect(page.getByTestId(id)).toBeVisible();
    await expect(page.getByRole("contentinfo")).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  }
});

test("[#186 RD-18] every interactive element incl. the claim control is keyboard reachable, named, focus-visible and 44px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(LIVE);
  const count = await page.locator(INTERACTIVE).count();
  expect(count).toBeGreaterThan(0);
  const names: string[] = [];
  for (let i = 0; i < count; i++) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { name: (el.getAttribute("aria-label") || el.textContent || "").trim(), w: r.width, h: r.height, outline: cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0, focusVisible: el.matches(":focus-visible") };
    });
    names.push(info.name);
    expect(info.name.length).toBeGreaterThan(0);
    expect(info.focusVisible).toBe(true);
    expect(info.outline).toBe(true);
    expect(info.w).toBeGreaterThanOrEqual(44);
    expect(info.h).toBeGreaterThanOrEqual(44);
  }
  expect(names).toContain("Claim this Drop — $25");
});
