/** Issue #248 — mockup fidelity repair. Render-only. */
import { test, expect, type Page } from "@playwright/test";
import { createElement } from "react";
import { Release } from "../../app/release";
const { renderToStaticMarkup } = require("react-dom/server");

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const NOON = Date.parse("2026-12-13T15:00:00Z");
const AFTER = Date.parse("2026-12-18T02:00:01Z"); // 8:00:01 PM CST, Dec 17
async function open(page: Page, width: number, at = NOON, path = "/") {
  await page.setViewportSize({ width, height: 900 });
  await page.clock.setFixedTime(at);
  await page.goto(path);
}

test("[#248 RD-01] 390 hero: pin + NORTH TEXAS, two-line headline, no overflow", async ({ page }) => {
  await open(page, 390);
  await expect(page.getByTestId("hero-pin")).toBeVisible();
  await expect(page.locator(".hd-eyebrow")).toHaveText("North Texas");
  const h1 = page.getByTestId("hero-title");
  const lines = await h1.evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); const out: Record<string, number> = {};
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = (n.textContent ?? "").trim(); if (!t) continue;
      const rr = document.createRange(); rr.selectNodeContents(n); out[t] = Math.round(rr.getBoundingClientRect().top);
    }
    return { count: new Set(Object.values(out).map((t) => Math.round(t / 4))).size, out };
  });
  expect(lines.count).toBe(2);
  expect(lines.out["Great food."]).toBe(lines.out["Limited Drops."]);
  expect(lines.out["Gone fast."]).toBeGreaterThan(lines.out["Limited Drops."]);
  await expect(h1).toContainText("Great food. Limited Drops.");
  await expect(h1.locator("span")).toHaveText("Gone fast.");
  const box = (await h1.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("[#248 RD-02] order: hero/card, How Drops work, Upcoming strip on light section, twin cards, footer; no alerts", async ({ page }) => {
  await open(page, 1440);
  const y = async (sel: string) => (await page.locator(sel).first().boundingBox())!.y;
  const order = [await y('[data-testid="hero"]'), await y("#how-drops-work"), await y('[data-testid="upcoming-strip"]'), await y("#restaurants"), await y("footer")];
  expect([...order].sort((a, b) => a - b)).toEqual(order);
  await expect(page.locator('#how-drops-work [data-testid="upcoming-strip"]')).toHaveCount(1);
  await expect(page.locator("#how-drops-work")).toHaveCSS("background-color", "rgb(251, 243, 234)");
  await expect(page.locator("body")).not.toContainText(/get alerts|never miss a drop/i);
  await expect(page.locator("form, input")).toHaveCount(0);
});

test("[#248 RD-03] How Drops work heading, exact steps, 48px icons", async ({ page }) => {
  await open(page, 1440);
  await expect(page.locator("#how-h")).toHaveText("How Drops work");
  await expect(page.getByTestId("step-title")).toHaveText(["Choose a Drop", "Prepay online", "Pick up at the counter"]);
  await expect(page.getByTestId("step-body")).toHaveText([
    "Pick a limited Food Drop from a local restaurant.",
    "Pay ahead, so the restaurant can cook for the confirmed demand.",
    "Give your name and phone number at the restaurant.",
  ]);
  const icons = page.getByTestId("step-icon");
  await expect(icons).toHaveCount(3);
  for (let i = 0; i < 3; i++) {
    const b = (await icons.nth(i).boundingBox())!;
    expect(b.width).toBeGreaterThanOrEqual(44);
    expect(b.height).toBeGreaterThanOrEqual(44);
    await expect(icons.nth(i)).toHaveAttribute("stroke", "#e5321d");
  }
});

test("[#248 RD-04] twin cards: headings, exact copy, outline pills", async ({ page }) => {
  await open(page, 1440);
  const r = page.getByTestId("for-restaurants-card"), c = page.getByTestId("for-creators-card");
  await expect(r.getByRole("heading", { level: 2 })).toHaveText("For restaurants");
  await expect(c.getByRole("heading", { level: 2 })).toHaveText("For creators");
  await expect(r.locator("p")).toHaveText("Run limited Drops, fill orders fast, and reach more local customers.");
  await expect(c.locator("p")).toHaveText("Share Drops with your audience and help bring great local food to more people.");
  const link = r.getByRole("link", { name: "Partner with us →" });
  await expect(link).toHaveAttribute("href", "/for-restaurants");
  await expect(link).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(link).toHaveCSS("border-top-width", "2px");
  await expect(c.locator("a")).toHaveCount(0);
  await expect(c.getByText("Coming soon", { exact: true })).toHaveCSS("border-top-width", "2px");
  await expect(page.locator("#restaurants .hd-label")).toHaveCount(0);
});

test("[#248 RD-05] footer: wordmark, three real links, Text STOP, no Support/Privacy/Terms", async ({ page }) => {
  await open(page, 1440);
  const f = page.locator("footer");
  await expect(f.getByTestId("footer-wordmark")).toHaveText("helloDROP");
  await expect(f.getByRole("link")).toHaveText(["For restaurants", "Fuzzy's Taco Shop", "Drop #1"]);
  await expect(f.getByTestId("footer-optin")).toHaveText("Text STOP to opt out.");
  await expect(f.getByTestId("footer-promise")).toHaveText("Limited quantities. Prepaid orders. Fresh pickup.");
  await expect(f).not.toContainText(/support|privacy|terms/i);
  const w = (await f.getByTestId("footer-wordmark").boundingBox())!, n = (await f.locator("nav").boundingBox())!, s = (await f.getByTestId("footer-optin").boundingBox())!;
  expect(w.x).toBeLessThan(n.x); expect(n.x + n.width).toBeLessThanOrEqual(s.x + 1);
});

test("[#248 RD-06] card scale, Opening soon outline pill, fine print, no DropList", async ({ page }) => {
  await open(page, 390);
  const card = page.getByTestId("featured");
  const px = async (l: ReturnType<Page["locator"]>) => parseFloat(await l.evaluate((e) => getComputedStyle(e).fontSize));
  expect(await px(card.getByTestId("meal-price"))).toBeGreaterThanOrEqual(40);
  expect(await px(card.locator(".hd-rest"))).toBeGreaterThanOrEqual(20);
  expect(await px(card.locator("h3"))).toBeGreaterThanOrEqual(28);
  const pill = card.getByRole("button", { name: "Opening soon", exact: true });
  await expect(pill).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(pill).toHaveCSS("color", "rgb(249, 58, 37)");
  await expect(pill).toHaveCSS("border-top-color", "rgb(249, 58, 37)");
  const pb = (await pill.boundingBox())!, price = (await card.getByTestId("meal-price").boundingBox())!;
  expect(pb.width).toBeGreaterThan(150); expect(pb.x).toBeGreaterThan(price.x + price.width);
  await expect(card).toContainText("13881 Midway Rd Ste 105, Farmers Branch");
  await expect(card).toContainText("Prepaid — give your name and phone number at the counter.");
  await expect(card).toContainText("No-shows are not refunded — your meal is made for you.");
  await expect(page.locator("main")).not.toContainText(/DropList|First Access/i);
  // With a live payment link the claim stays solid red.
  const html = renderToStaticMarkup(createElement(Release, { now: NOON, mobile: false, url: "https://pay.example.invalid/b/abc" }));
  await page.getByTestId("release-calendar").evaluate((el, m) => { el.innerHTML = m; }, html as string);
  await expect(card.getByRole("link", { name: /Claim this Drop/ })).toHaveCSS("background-color", "rgb(249, 58, 37)");
});

test("[#248 RD-07] after the Dec 17 8 PM cutoff the badge is not UPCOMING and ended state shows", async ({ page }) => {
  await open(page, 390, AFTER);
  const card = page.getByTestId("featured");
  await expect(card.locator(".hd-pill")).toHaveText("DROP #01 · ENDED");
  await expect(card).not.toContainText(/UPCOMING/);
  await expect(card).toContainText("This Drop has ended");
  await expect(page.getByTestId("mobile-claim")).toHaveCount(0);
  await open(page, 390, NOON);
  await expect(page.getByTestId("featured").locator(".hd-pill")).toHaveText("DROP #01 · UPCOMING");
});

test("[#248 RD-07] sticky bar is correct after a viewport-skipping jump and back", async ({ page }) => {
  await open(page, 390);
  await expect(page.locator(".hd-bar")).toHaveCount(0);
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(page.locator(".hd-bar")).toBeVisible();
  await page.evaluate(() => { scrollTo(0, document.body.scrollHeight / 2); scrollTo(0, 0); });
  await expect(page.locator(".hd-bar")).toHaveCount(0);
  await page.evaluate(() => { scrollTo(0, 0); scrollTo(0, document.body.scrollHeight); });
  await expect(page.locator(".hd-bar")).toBeVisible();
});

test("[#248 RD-08] no overflow at 390/768/1440 and DM Sans loaded", async ({ page }) => {
  for (const w of [390, 768, 1440]) {
    await open(page, w);
    expect(await overflow(page), `w=${w}`).toBeLessThanOrEqual(0);
  }
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check("800 16px 'DM Sans'"))).toBe(true);
  await expect(page.locator("h1")).toHaveCSS("font-family", /DM Sans/);
});
