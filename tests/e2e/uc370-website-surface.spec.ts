/** Issue #169 - UC-370 website surface separate from Studio. Tests carry [#169 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";

const DRAFT_SEED = [{ id: "seed-1", restaurant: "Spice House", dishName: "Biryani Feast", sellingPriceCents: 2400, regularPriceCents: 3000, maxQty: 20, status: "draft" }];

async function seedAndOpenHome(page: Page) {
  await page.goto("/studio");
  await page.evaluate((s) => localStorage.setItem("hellodrop.drops.v1", JSON.stringify(s)), DRAFT_SEED);
  await page.goto("/");
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const text = (page: Page) => page.evaluate(() => document.body.innerText + " " + document.documentElement.outerHTML);

test("[#169 RD-01] / renders the homepage shell, not the Studio", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("banner")).toBeVisible();
  await expect(page.getByRole("main")).toBeVisible();
  await expect(page.getByRole("contentinfo")).toBeVisible();
  await expect(page.getByTestId("studio-nav")).toHaveCount(0);
  await expect(page.getByTestId("studio-tab")).toHaveCount(0);
  await expect(page.getByTestId("meal-price")).toHaveText("$25");
  await expect(page.locator("button:enabled:not(.hd-alerts *, .hd-dl *, .hd-remind *, .hd-share > button[aria-label='Share this Drop'])")).toHaveCount(0);
});

test("[#169 RD-02] /studio renders the Studio shell with its operator controls", async ({ page }) => {
  await page.goto("/studio");
  await expect(page.getByTestId("studio-nav")).toBeVisible();
  await expect(page.getByTestId("studio-tab")).toHaveText(["Discover", "Agents", "Merchants", "Demand", "Customers"]);
  await page.getByTestId("studio-tab").nth(1).click();
  await expect(page.getByTestId("coming-soon")).toContainText("Agents");
});

test("[#169 RD-03] every pre-existing Studio route renders its screen under /studio", async ({ page }) => {
  await page.goto("/studio");
  await expect(page.getByTestId("studio-nav")).toBeVisible();
  await page.goto("/studio/discover");
  await expect(page.getByTestId("studio-nav")).toBeVisible();
  await page.goto("/studio/drops");
  await expect(page.getByTestId("save-draft")).toBeVisible();
  await page.goto("/confirm");
  await expect(page.getByTestId("confirm-invalid")).toHaveText("This confirm link is not valid.");
  // Legacy deep links redirect to their /studio equivalents.
  await page.goto("/drops");
  await expect(page).toHaveURL(/\/studio\/drops$/);
  await page.goto("/discover");
  await expect(page).toHaveURL(/\/studio\/discover$/);
});

test("[#169 RD-04] creating a draft at /studio/drops stores the exact draft record", async ({ page }) => {
  await page.goto("/studio/drops");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByTestId("f-restaurant").fill("Spice House");
  await page.getByTestId("f-dish").fill("Biryani Feast");
  await page.getByTestId("f-description").fill("Family biryani");
  await page.getByTestId("f-portion").fill("2 lb rice, 1 lb curry");
  await page.getByTestId("f-serves").selectOption("4");
  await page.getByTestId("f-price").fill("24.00");
  await page.getByTestId("f-regular").fill("30.00");
  await page.getByTestId("f-qty").fill("20");
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toContainText("Unpublished draft");
  const d = await page.evaluate(() => JSON.parse(localStorage.getItem("hellodrop.drops.v1")!)[0]);
  expect({ ...d, id: "ID" }).toEqual({
    id: "ID", restaurant: "Spice House", dishName: "Biryani Feast", description: "Family biryani",
    portion: "2 lb rice, 1 lb curry", dropType: "bundle", serves: "4", fulfillment_mode: "pickup",
    mediaUrl: "", mediaKind: "", priceCents: 2400, regularPriceCents: 3000, maxQty: 20, status: "draft",
    restaurantConfirmed: false, confirmationVoided: false, rev: 0, timezone: "America/Chicago",
    pickupDate: "", pickupStart: "", pickupEnd: "", cutoffDate: "", cutoffTime: "",
  });
});

test("[#169 RD-05] /studio/ resolves by redirect to /studio and shows the Studio", async ({ page }) => {
  await page.goto("/studio/");
  await expect(page).toHaveURL(/\/studio$/);
  await expect(page.getByTestId("studio-nav")).toBeVisible();
});

test("[#169 RD-06] an unknown top-level path is a 404 with no Studio or drop surface", async ({ page }) => {
  const res = await page.goto("/no-such-page");
  expect(res!.status()).toBe(404);
  await expect(page.getByTestId("studio-nav")).toHaveCount(0);
  await expect(page.getByTestId("drop-card")).toHaveCount(0);
  await expect(page.getByTestId("save-draft")).toHaveCount(0);
});

test("[#169 RD-07] the wordmark reads Hello + Drop, Drop in #F93A25, Hello in white", async ({ page }) => {
  await page.goto("/");
  // #194: the text wordmark is replaced by the vector lockup (white lettering on a #F93A25 bubble).
  await expect(page.getByRole("banner").getByTestId("wordmark")).toHaveCount(0);
  await expect(page.getByTestId("logo-hello")).toHaveCSS("fill", "rgb(255, 255, 255)");
  await expect(page.getByTestId("logo-bubble")).toHaveCSS("fill", "rgb(249, 58, 37)");
});

test("[#169 RD-08] the shell uses DM Sans on a #000 background with #fff text", async ({ page }) => {
  await page.goto("/");
  const shell = page.getByRole("banner").locator("xpath=..");
  await expect(shell).toHaveCSS("background-color", "rgb(0, 0, 0)");
  await expect(shell).toHaveCSS("color", "rgb(255, 255, 255)");
  expect(await shell.evaluate((e) => getComputedStyle(e).fontFamily)).toMatch(/^"?DM Sans"?,/);
});

test("[#169 RD-09] the footer has opt-in / STOP info", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("contentinfo").getByTestId("footer-optin")).toHaveText("Text STOP to opt out.");
});

test("[#172 RD-05] homepage footer promise text is exact", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("contentinfo").getByTestId("footer-promise")).toHaveText("Limited quantities. Prepaid orders. Fresh pickup.");
});

test("[#172 RD-06] homepage renders no mailto link and no support address", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
  expect(await page.content()).not.toContain("support@hellodrop.ai");
});

test("[#169 RD-10] the homepage has no email field or signup form", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('input[type="email"], input[name*="email" i], form:not(.hd-alerts *)')).toHaveCount(0);
  await expect(page.locator("input:not(.hd-alerts *), textarea")).toHaveCount(0);
});

test("[#169 RD-11] a seeded draft Drop never appears on the homepage", async ({ page }) => {
  await seedAndOpenHome(page);
  await expect(page.getByRole("banner")).toBeVisible();
  await expect(page.getByTestId("drop-card")).toHaveCount(0);
  await expect(page.getByTestId("meal-price")).toHaveText("$25");
  await expect(page.locator("button:enabled:not(.hd-alerts *, .hd-dl *, .hd-remind *, .hd-share > button[aria-label='Share this Drop'])")).toHaveCount(0);
  const t = await page.evaluate(() => document.body.innerText);
  expect(t).not.toMatch(/Biryani|Spice House|\$24|left|sold out/i);
});

test("[#169 RD-12] \"Secure This Drop\" appears nowhere on the homepage", async ({ page }) => {
  await page.goto("/");
  expect((await text(page)).toLowerCase()).not.toContain("secure this drop");
});

test("[#169 RD-13] the homepage links nowhere to /studio", async ({ page }) => {
  await page.goto("/");
  const hrefs = await page.locator("a[href]").evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).pathname));
  expect(hrefs.filter((p) => p === "/studio" || p.startsWith("/studio/"))).toEqual([]);
});

test("[#169 RD-14] the homepage loads no video or approved-video media", async ({ page }) => {
  const reqs: string[] = [];
  page.on("request", (r) => reqs.push(r.url()));
  await page.goto("/", { waitUntil: "networkidle" });
  expect(reqs.filter((u) => u.includes("approved-video"))).toEqual([]);
  await expect(page.locator("video, audio, [autoplay]")).toHaveCount(0);
});

test("[#169 RD-15] header, main and footer landmarks each appear exactly once", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("banner")).toHaveCount(1);
  await expect(page.getByRole("main")).toHaveCount(1);
  await expect(page.getByRole("contentinfo")).toHaveCount(1);
});

test("[#169 RD-16] at 390px the shell does not overflow horizontally", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  await expect(page.getByRole("contentinfo")).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("[#169 RD-17] at 1440px the shell does not overflow and wordmark and footer are visible", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await expect(page.getByTestId("logo-lockup")).toBeVisible();
  await expect(page.getByTestId("footer-promise")).toBeVisible();
  await expect(page.getByTestId("footer-optin")).toBeVisible();
});

test("[#172 RD-01] homepage document title is exact", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("HelloDrop — Limited Food Drops Near You");
});

test("[#172 RD-02] homepage meta description is exact", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", "Discover limited-batch food drops from local restaurants. Prepaid orders. Fresh pickup.");
});

test("[#172 RD-03] homepage robots meta is index, follow", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");
});

test("[#172 RD-04] Studio page and a Studio subroute are noindex, nofollow", async ({ page }) => {
  for (const path of ["/studio", "/studio/drops"]) {
    await page.goto(path);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  }
});

test("[#172 RD-07] the confirm route serves the confirmation page at its canonical path", async ({ page }) => {
  await page.goto("/confirm?drop=x&v=y");
  await expect(page).toHaveURL(/\/confirm\?drop=x&v=y$/);
  await expect(page.getByTestId("confirm-invalid")).toBeVisible();
});

test("[#172 RD-09] a studio-prefixed confirm path redirects to /confirm keeping the query", async ({ page }) => {
  await page.goto("/studio/confirm?drop=x&v=y");
  await expect(page).toHaveURL(/\/confirm\?drop=x&v=y$/);
  await expect(page).not.toHaveURL(/\/studio\//);
});

