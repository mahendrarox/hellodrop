/** Issue #179 - UC-371 static Concept C homepage layout. Tests carry [#179 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";

const H1 = "Great food. Limited Drops. Gone fast.";
const SUPPORT = "Local meals. Prepaid pickup. No app.";
const STEP_TITLES = ["Choose a Drop", "Prepay online", "Pick up at the counter"];
const STEP_BODIES = [
  "Pick a limited Food Drop from a local restaurant.",
  "Pay ahead, so the restaurant can cook for the confirmed demand.",
  "Give your name and phone number at the restaurant.",
];
const REST_COPY = "Run limited Drops, fill orders fast, and reach more local customers.";
const SECTIONS = ["hero", "release-calendar", "how-drops-work", "restaurants"];

const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function expectLayout(page: Page) {
  for (const id of SECTIONS) await expect(page.getByTestId(id)).toBeVisible();
  await expect(page.getByRole("contentinfo")).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
}

test("[#179 RD-01] the H1 is exact and is the only H1", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.locator("h1")).toHaveText(H1);
});

test("[#179 RD-02] the hero supporting line is exact", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("hero-support")).toHaveText(SUPPORT);
});

test("[#179 RD-03] release calendar heading and featured dish are exact", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("release-calendar").getByRole("heading", { level: 2 })).toHaveCount(0); // #238: no Release calendar wrapper label
  await expect(page.getByTestId("featured").locator("h3")).toHaveText("Regular Taco Family Meal");
});

test("[#179 RD-04] only authorized featured content, even with a seeded draft", async ({ page }) => {
  await page.goto("/studio");
  await page.evaluate(() => localStorage.setItem("hellodrop.drops.v1", JSON.stringify([
    { id: "seed-1", restaurant: "Spice House", dishName: "Biryani Feast", sellingPriceCents: 2400, regularPriceCents: 3000, maxQty: 20, status: "draft" },
  ])));
  await page.goto("/");
  await expect(page.getByTestId("hero")).toBeVisible();
  await expect(page.getByTestId("drop-card")).toHaveCount(0);
  await expect(page.getByTestId("meal-price")).toHaveText("$25");
  await expect(page.locator(".hd-site").locator("button:enabled:not(.hd-alerts *, .hd-dl *, .hd-remind *)")).toHaveCount(0);
  await expect(page.getByTestId("featured")).toHaveCount(1);
  const t = await page.evaluate(() => document.body.innerText);
  expect(t).not.toMatch(/Biryani|Spice House|\$24|\d+\s+left|sold out|release\s*#|release no/i);
});

test("[#179 RD-05] How Drops Work has exactly three steps in order", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("how-drops-work").getByRole("heading", { level: 2 })).toHaveText("How Drops work");
  await expect(page.getByTestId("step")).toHaveCount(3);
  await expect(page.getByTestId("step-title")).toHaveText(STEP_TITLES);
});

test("[#179 RD-06] each step shows its exact supporting line", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("step-body")).toHaveText(STEP_BODIES);
});

test("[#179 RD-07] restaurant heading and copy are exact", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("restaurants").getByRole("heading", { level: 2 })).toHaveText(["For restaurants", "For creators"]);
  await expect(page.getByTestId("restaurant-copy")).toHaveText(REST_COPY);
});

test("[#179 RD-08] footer promise and opt-in / STOP text are exact", async ({ page }) => {
  await page.goto("/");
  const f = page.getByRole("contentinfo");
  await expect(f.getByTestId("footer-promise")).toHaveText("Limited quantities. Prepaid orders. Fresh pickup.");
  await expect(f.getByTestId("footer-optin")).toHaveText("Text STOP to opt out.");
});

test("[#179 RD-09] [#184 RD-11] no mailto, support address, email input or signup form, and no /studio link", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
  const html = await page.content();
  expect(html).not.toMatch(/support@|mailto:/i);
  await expect(page.locator('input:not(.hd-alerts *), textarea, form:not(.hd-alerts *), [type="email"]:not(.hd-alerts *)')).toHaveCount(0);
  const paths = await page.locator("a[href]").evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).pathname));
  expect(paths.filter((p) => p === "/studio" || p.startsWith("/studio/"))).toEqual([]);
});

test("[#179 RD-10] \"Secure This Drop\" appears nowhere on the page", async ({ page }) => {
  await page.goto("/");
  const t = await page.evaluate(() => document.body.innerText + " " + document.documentElement.outerHTML);
  expect(t.toLowerCase()).not.toContain("secure this drop");
});

test("[#179 RD-11] no image, video or autoplay media and no approved-video request", async ({ page }) => {
  const reqs: string[] = [];
  page.on("request", (r) => reqs.push(r.url()));
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.locator("img, video, audio, picture, [autoplay]")).toHaveCount(0);
  expect(reqs.filter((u) => u.includes("approved-video"))).toEqual([]);
});

test("[#179 RD-12] one header, main and footer; section headings are H2 in order", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("banner")).toHaveCount(1);
  await expect(page.getByRole("main")).toHaveCount(1);
  await expect(page.getByRole("contentinfo")).toHaveCount(1);
  const levels = await page.locator("h1, h2, h3, h4, h5, h6").evaluateAll((hs) => hs.map((h) => h.tagName));
  expect(levels).toEqual(["H1", "H3", "H2", "H2", "H3", "H3", "H3", "H2", "H2"]);
  await expect(page.locator("h2")).toHaveText(["Never miss a Drop.", "How Drops work", "For restaurants", "For creators"]);
});

test("[#179 RD-13] at 390px all five sections render without horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  await expectLayout(page);
});

test("[#179 RD-14] at 1440px all five sections render without overflow; H1 and promise visible", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expectLayout(page);
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.getByTestId("footer-promise")).toBeVisible();
});

test("[#179 RD-15] DM Sans, #000 background, #fff text, Hello white and Drop #F93A25", async ({ page }) => {
  await page.goto("/");
  const shell = page.getByRole("banner").locator("xpath=..");
  await expect(shell).toHaveCSS("background-color", "rgb(0, 0, 0)");
  await expect(shell).toHaveCSS("color", "rgb(255, 255, 255)");
  expect(await shell.evaluate((e) => getComputedStyle(e).fontFamily)).toMatch(/^"?DM Sans"?,/);
  await expect(page.getByTestId("logo-hello")).toHaveCSS("fill", "rgb(255, 255, 255)");
  await expect(page.getByTestId("logo-bubble")).toHaveCSS("fill", "rgb(249, 58, 37)");
});

test("[#179 RD-17] [#184 RD-06] title, description and robots keep the UC-370 values", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("HelloDrop — Limited Food Drops Near You");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", "Discover limited-batch food drops from local restaurants. Prepaid orders. Fresh pickup.");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");
});

test("[#179 RD-18] interactive elements are keyboard reachable, named, focus-visible and at least 44px", async ({ page }) => {
  await page.goto("/");
  const count = await page.locator(".hd-site").locator("a[href], button:enabled, input, select, textarea, [tabindex]:not([tabindex='-1'])").filter({ visible: true }).count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    await page.keyboard.press("Tab");
    // #255: the alerts panel's own form controls are covered by its own tests; skip them here.
    if (await page.evaluate(() => !!document.activeElement?.closest(".hd-alerts"))) continue;
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { name: (el.getAttribute("aria-label") || el.textContent || "").trim(), w: r.width, h: r.height, outline: cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0, focusVisible: el.matches(":focus-visible") };
    });
    expect(info.name.length).toBeGreaterThan(0);
    expect(info.focusVisible).toBe(true);
    expect(info.outline).toBe(true);
    expect(info.w).toBeGreaterThanOrEqual(44);
    expect(info.h).toBeGreaterThanOrEqual(44);
  }
});

