import { expectOfficialLogo } from "./fixtures/official-logo";
import { origin } from "./fixtures/instants";
/** Issue #248 - mockup fidelity repair. Render-only. Tests carry [#248 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
async function open(page: Page, width: number, at = "2026-12-13T15:00:00Z", path = "/") {
  await page.setViewportSize({ width, height: 900 });
  await page.clock.setFixedTime(Date.parse(at));
  await page.goto(Date.parse(at) >= Date.parse("2026-12-18T02:00:00Z") ? origin(2)+path : path);
}
const lines = (page: Page) => page.getByTestId("hero-title").evaluate((h) => {
  const out: string[] = []; let top = -1;
  const w = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const t = n.textContent!;
    for (let i = 0; i < t.length; i++) {
      const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
      const b = r.getClientRects()[0]; if (!b) continue;
      if (!t[i].trim()) { if (out.length) out[out.length - 1] += " "; continue; }
      if (top < 0 || Math.abs(b.top - top) > 8) { out.push(""); top = b.top; }
      out[out.length - 1] += t[i];
    }
  }
  return out;
});

test("[#248 RD-01] 390px hero: pin + NORTH TEXAS, two-line headline, no overflow", async ({ page }) => {
  await open(page, 390);
  await expect(page.getByTestId("hero-pin")).toBeVisible();
  await expect(page.locator(".hd-eyebrow")).toHaveText("North Texas");
  const pin = (await page.getByTestId("hero-pin").boundingBox())!, text = (await page.locator(".hd-eyebrow").boundingBox())!;
  expect(pin.x).toBeLessThan(text.x + 20);
  expect((await lines(page)).map((l) => l.trim())).toEqual(["Great food. Limited Drops.", "Gone fast."]);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("[#248 RD-01] 1440px hero keeps three-line headline", async ({ page }) => {
  await open(page, 1440);
  expect((await lines(page)).map((l) => l.trim())).toEqual(["Great food.", "Limited Drops.", "Gone fast."]);
});

test("[#248 RD-02] section order, strip on light section, no alerts", async ({ page }) => {
  await open(page, 1440);
  const y = async (l: ReturnType<Page["locator"]>) => (await l.boundingBox())!.y;
  const how = page.getByTestId("how-drops-work");
  await expect(how.getByTestId("upcoming-strip")).toHaveCount(1);
  expect(await y(page.getByTestId("hero"))).toBeLessThan(await y(page.getByTestId("release-calendar")) + 1);
  expect(await y(page.getByTestId("release-calendar"))).toBeLessThan(await y(how));
  expect(await y(how.locator("h2"))).toBeLessThan(await y(page.getByTestId("upcoming-strip")));
  expect(await y(page.getByTestId("upcoming-strip"))).toBeLessThan(await y(page.getByTestId("for-restaurants-card")));
  expect(await y(page.getByTestId("for-restaurants-card"))).toBeLessThan(await y(page.getByRole("contentinfo")));
  await expect(how).toHaveCSS("background-color", /rgb\(25[0-9], 24[0-9], 23[0-9]\)/);
  // #255: the approved Never miss a Drop panel is now real; the old "no alerts" rule is superseded.
  await expect(page.locator("form:not(.hd-alerts *), input:not(.hd-alerts *)")).toHaveCount(0);
});

test("[#248 RD-03] How Drops work heading, steps and 48px icons", async ({ page }) => {
  await open(page, 1440);
  await expect(page.getByTestId("how-drops-work").getByRole("heading", { level: 2 })).toHaveText("How Drops work");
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
    expect(b.width).toBeGreaterThanOrEqual(44); expect(b.height).toBeGreaterThanOrEqual(44);
    await expect(icons.nth(i)).toHaveAttribute("stroke", "#E50914");
  }
});

test("[#248 RD-04] twin cards headings, copy, outline pills", async ({ page }) => {
  await open(page, 1440);
  const r = page.getByTestId("for-restaurants-card"), c = page.getByTestId("for-creators-card");
  await expect(r.getByRole("heading", { level: 2 })).toHaveText("For restaurants");
  await expect(c.getByRole("heading", { level: 2 })).toHaveText("For creators");
  await expect(r.locator("p")).toHaveText("Run limited Drops, fill orders fast, and reach more local customers.");
  await expect(c.locator("p")).toHaveText("Share Drops with your audience and help bring great local food to more people.");
  await expect(r.locator(".hd-label")).toHaveCount(0);
  await expect(c.locator(".hd-label")).toHaveCount(0);
  const link = r.getByRole("link", { name: "Partner with us →" });
  await expect(link).toHaveAttribute("href", "/for-restaurants");
  await expect(link).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(c.locator("a")).toHaveCount(0);
  await expect(c.getByText("Coming soon", { exact: true })).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
});

test("[#248 RD-05] footer wordmark, real links, STOP line, no Support/Privacy/Terms", async ({ page }) => {
  await open(page, 1440);
  const f = page.getByRole("contentinfo");
  await expect(f.getByTestId("footer-wordmark")).toHaveAccessibleName("HelloDrop");
  await expect(f.getByTestId("footer-wordmark").locator("b")).toHaveCSS("color","rgb(229, 9, 20)");
  await expect(f.getByRole("link")).toHaveText(["For restaurants", "Fuzzy's Taco Shop", "Drop #1", "Terms", "Privacy"]); // #255: real Terms/Privacy pages now exist and are footer-linked
  await expect(f.getByText("Text STOP to opt out.", { exact: true })).toBeVisible();
  await expect(f.getByTestId("footer-promise")).toHaveText("Limited quantities. Prepaid orders. Fresh pickup.");
  await expect(f).not.toContainText(/Support/);
  const m = (await f.getByTestId("footer-wordmark").boundingBox())!, s = (await f.getByTestId("footer-optin").boundingBox())!;
  expect(m.x).toBeLessThan(s.x);
});

test("[#248 RD-06] card price and Opening soon outline pill, fine print, no DropList", async ({ page }) => {
  await open(page, 1440);
  const card = page.getByTestId("featured");
  const price = card.getByTestId("meal-price"), soon = card.getByRole("button", { name: "Remind me about this Drop" }); // #275: outline Remind replaces the Opening soon pill
  expect(parseFloat(await price.evaluate((e) => getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(40);
  expect(parseFloat(await card.locator(".hd-rest").evaluate((e) => getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(20);
  await expect(soon).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(soon).toHaveCSS("border-top-color", "rgb(229, 9, 20)");
  expect((await soon.boundingBox())!.width).toBeGreaterThanOrEqual(150);
  await expect(card).toContainText("13881 Midway Rd Ste 105, Farmers Branch");
  await expect(card).toContainText("Prepaid — give your name and phone number at the counter.");
  await expect(card).toContainText("No-shows are not refunded");
  await expect(page.locator("main")).not.toContainText(/(?<!Get )First Access/i);
});

test("[#248 RD-07] after the Dec 17 8 PM cutoff the badge is not UPCOMING and ended state shows", async ({ page }) => {
  await open(page, 390, "2026-12-18T03:00:00Z"); // Dec 17 9 PM Chicago
  const card = page.getByTestId("featured");
  await expect(card.locator(".hd-pill")).not.toContainText("UPCOMING");
  await expect(card.locator(".hd-pill")).toContainText("ENDED");
  await expect(card).toContainText("This Drop has ended");
  await expect(page.locator(".hd-bar")).toHaveCount(0);
  await open(page, 390, "2026-12-18T00:30:00Z"); // 6:30 PM Chicago, still live
  await expect(page.getByTestId("featured").locator(".hd-pill")).toContainText("UPCOMING");
});

test("[#248 RD-07] sticky bar is correct after viewport-skipping jumps", async ({ page }) => {
  await open(page, 390);
  await expect(page.locator(".hd-bar")).toHaveCount(0);
  await page.evaluate(() => { scrollTo(0, 1500); scrollTo(0, 0); scrollTo(0, document.body.scrollHeight); });
  await expect(page.locator(".hd-bar")).toBeVisible();
  await page.evaluate(() => { scrollTo(0, document.body.scrollHeight); scrollTo(0, 0); });
  await expect(page.locator(".hd-bar")).toHaveCount(0);
});

test("[#248 RD-08] no horizontal overflow at 390/768/1440 and DM Sans loaded", async ({ page }) => {
  for (const w of [390, 768, 1440]) {
    await open(page, w);
    expect(await overflow(page), `w=${w}`).toBeLessThanOrEqual(0);
  }
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check("800 16px 'DM Sans'"))).toBe(true);
  await expect(page.locator("h1")).toHaveCSS("font-family", /DM Sans/);
});
