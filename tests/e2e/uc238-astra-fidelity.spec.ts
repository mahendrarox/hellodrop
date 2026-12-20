/** Issue #238 — Astra mockup visual fidelity. Render-only. */
import { test, expect, type Page } from "./fixtures/drop-clock";
import { createElement } from "react";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { DropListBanner, type DropListProps } from "../../app/drop-list-banner";
const { renderToStaticMarkup } = require("react-dom/server");

const FAKE = /(?<!Get )First Access|testimonial|\b\d+\s+(claimed|sold|people|neighbors)\b/i;
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
async function open(page: Page, width: number, path = "/") {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(path);
}

test("[#238 RD-01] hero eyebrow, headline lines and sub at 390 and 1440", async ({ page }) => {
  for (const w of [390, 1440]) {
    await open(page, w);
    await expect(page.locator(".hd-eyebrow")).toHaveText("North Texas");
    await expect(page.locator(".hd-eyebrow")).toHaveCSS("letter-spacing", /[1-9]/);
    await expect(page.locator(".hd-eyebrow")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(page.locator(".hd-badge")).toHaveCount(0);
    await expect(page.getByTestId("hero-title")).toHaveText("Great food. Limited Drops. Gone fast.");
    await expect(page.getByTestId("hero-title").locator("span")).toHaveText("Gone fast.");
    await expect(page.getByTestId("hero-support")).toHaveText("Local meals. Prepaid pickup. No app.");
  }
});

test("[#352 RD-05] [#238 RD-02] drop card hierarchy, pill, disabled CTA, no wrapper or DropList text", async ({ page }) => {
  await open(page, 390);
  const card = page.getByTestId("featured");
  await expect(card.locator(".hd-pill")).toHaveText("DROP #01 · UPCOMING");
  await expect(card.getByRole("button", { name: "Remind me about this Drop" })).toBeVisible();
  const text = (await card.innerText()).replace(/\s+/g, " ");
  const order = ["DROP #01 · UPCOMING", "Fuzzy's Taco Shop", "Farmers Branch, TX", "Regular Taco Family Meal", "Serves 4–6 · 25 meals total", "$25", "Thu, Dec 17 · 5–8 PM pickup", "Remind me about this Drop"];
  let at = -1;
  for (const s of order) { const i = text.toUpperCase().indexOf(s.toUpperCase(), at + 1); expect(i, s).toBeGreaterThan(at); at = i; }
  await expect(card.getByRole("button", { name: "Back soon", exact: true })).toBeDisabled(); // v9 requires disabled Claim alongside the existing reminder
  await expect(card.locator(".hd-pill")).toHaveCSS("background-color", "rgb(0, 0, 0)");
  await expect(page.getByTestId("release-calendar").getByRole("heading", { level: 2 })).toHaveCount(0);
  await expect(page.getByTestId("release-calendar").getByText("Release calendar")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText(FAKE);
  await expect(page.locator("img, video")).toHaveCount(0);
  const price = (await card.getByTestId("meal-price").boundingBox())!, cta = (await card.getByRole("button", { name: "Remind me about this Drop" }).boundingBox())!;
  // #288 RD-05: value and pickup precede the full-width primary action.
  expect(cta.y).toBeGreaterThanOrEqual(price.y + price.height);
  expect(cta.width).toBeGreaterThan((await card.boundingBox())!.width - 50);
});

test("[#238 RD-03] 390 sticky bar never overlaps card or duplicates $25 / Back soon at rest", async ({ page }) => {
  await open(page, 390);
  await expect(page.locator(".hd-bar")).toHaveCount(0);
  await expect(page.getByText("$25", { exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Back soon", exact: true })).toBeDisabled(); // only the card control at rest
  await expect(async () => { await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await expect(page.locator(".hd-bar")).toBeVisible({ timeout: 500 }); }).toPass();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  const bar = (await page.locator(".hd-bar").boundingBox())!;
  const last = (await page.locator("footer p").last().boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(bar.y);
});

test("[#238 RD-04] How Drops work has three icon items and no Step labels", async ({ page }) => {
  await open(page, 1440);
  await expect(page.getByTestId("step-title")).toHaveText(["Choose a Drop", "Prepay online", "Pick up at the counter"]);
  await expect(page.getByTestId("step-icon")).toHaveCount(3);
  await expect(page.getByTestId("how-drops-work")).not.toContainText(/Step\s*\d/i);
});

test("[#238 RD-05] upcoming strip and restaurants/creators cards with truthful links only", async ({ page }) => {
  await open(page, 1440);
  const strip = page.getByTestId("upcoming-strip");
  await expect(strip).toContainText("Upcoming Drops");
  await expect(strip).toContainText("New dates coming soon");
  await expect(strip.locator("a")).toHaveCount(0); // no working alerts path exists yet
  await expect(page.getByTestId("for-restaurants-card").getByRole("link", { name: "Partner with us" })).toHaveAttribute("href", "/for-restaurants");
  await expect(page.getByTestId("for-creators-card")).toContainText("For creators");
  await expect(page.getByTestId("for-creators-card").locator("a")).toHaveCount(0);
  const res = await page.request.get("/for-restaurants");
  expect(res.status()).toBe(200);
  await page.goto("/for-restaurants");
  await expect(page.locator("main")).not.toContainText(/Never miss a Drop/); // #255: the panel lives on the homepage only
});

for (const state of ["invite", "joined", "open"] as const) {
  test(`[#238 RD-06] DropList banner ${state} at 390 is side-by-side`, async ({ page }) => {
    const props = (state === "open" ? { state, publicTime: "5:30 PM CT" } : { state }) as DropListProps extends infer P ? Partial<P> : never;
    const html = renderToStaticMarkup(createElement(DropListBanner, { locationName: "Fuzzy's Taco Shop", onAction: () => {}, ...props } as DropListProps));
    await page.setViewportSize({ width: 390, height: 400 });
    await page.setContent(`<!doctype html><html><head><style>body{margin:0}main{padding:16px}${readFileSync("app/drop-list-banner.css", "utf8")}</style></head><body><main>${html}</main></body></html>`);
    const title = (await page.locator(".hd-dl-title").boundingBox())!, btn = (await page.locator(".hd-dl-btn").boundingBox())!;
    expect(btn.x).toBeGreaterThanOrEqual(title.x + 40);
    expect(btn.y).toBeLessThan(title.y + title.height);
    expect(btn.width).toBeLessThan(250);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
}

test("[#238 RD-06] DropList banner stays unmounted in production pages", async () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : []; });
  for (const f of walk("app")) if (!f.endsWith("drop-list-banner.tsx") && !f.endsWith("droplist-join.tsx")) expect(readFileSync(f, "utf8"), f).not.toMatch(/drop-list-banner"|DropListBanner/);
});

test("[#352 RD-05] [#238 RD-07] storefront, Drop page and for-restaurants render 200 with consistent card and no fakes", async ({ page }) => {
  for (const path of ["/r/fuzzys-taco-shop", "/d/fuzzys-taco-shop-drop-1", "/for-restaurants"]) {
    const res = await page.goto(path);
    expect(res!.status(), path).toBe(200);
    await expect(page.locator("img, video")).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText(FAKE);
    if (path !== "/for-restaurants") {
      await expect(page.getByTestId("featured")).toContainText("DROP #01 · UPCOMING");
      await expect(page.getByTestId("featured")).toContainText("Serves 4–6 · 25 meals total");
    }
    await expect(page.locator("h1")).toHaveCSS("font-family", /DM Sans/);
  }
});

test("[#238 RD-08] no horizontal overflow at 390/768/1440 and DM Sans loaded", async ({ page }) => {
  for (const w of [390, 768, 1440]) {
    await open(page, w);
    expect(await overflow(page), `w=${w}`).toBeLessThanOrEqual(0);
  }
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check("800 16px 'DM Sans'"))).toBe(true);
  await expect(page.locator("h1")).toHaveCSS("font-family", /DM Sans/);
});
