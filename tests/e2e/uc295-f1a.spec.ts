import { test, expect, type Page } from "@playwright/test";
import { legacyClaimHref } from "../../lib/release/legacy-claim";

const BEFORE = Date.parse("2026-12-17T18:00:00Z");
const PAY = "https://pay.example.invalid/f1a";
const REF = "client_reference_id=hellodrop-site";
const paths = ["/", "/d/fuzzys-taco-shop-drop-1", "/r/fuzzys-taco-shop"];
const card = (p: Page) => p.getByTestId("featured");
const sticky = (p: Page) => p.getByTestId("mobile-claim");
const claim = (p: Page) => p.locator("a.hd-action[href]");

async function open(page: Page, path = "/") {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.clock.setFixedTime(BEFORE);
  const response = page.waitForResponse(r => r.url().endsWith("/api/legacy-claim"));
  await page.goto(path);
  const decision = await response;
  expect(decision.ok()).toBe(true);
  return decision;
}

async function scrollPast(page: Page) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(sticky(page)).toBeVisible();
}

async function blocked(page: Page) {
  await expect(card(page).getByRole("button", { name: "Back soon", exact: true })).toBeDisabled();
  await expect(claim(page)).toHaveCount(0);
  await scrollPast(page);
  await expect(sticky(page).getByRole("button", { name: "Back soon", exact: true })).toBeDisabled();
  await expect(claim(page)).toHaveCount(0);
}

// The managed real server is running with a configured fake URL AND off.
// No request is made to the fake payment provider. Exercise every public
// surface, with actual client hydration, not an injected replacement DOM.
test("[#295 RD-01] configured URL, real server off: card and sticky disabled on all routes", async ({ page }, testInfo) => {
  for (const path of paths) {
    const response = await open(page, path);
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(await response.json()).toEqual({ href: null });
    await expect(card(page).getByRole("button", { name: "Back soon", exact: true })).toBeDisabled();
    await expect(claim(page)).toHaveCount(0);
    if (path === "/d/fuzzys-taco-shop-drop-1") {
      await testInfo.attach("F1a payment URL configured but off — Drop card", {
        body: await card(page).screenshot(), contentType: "image/png",
      });
    }
    await blocked(page);
    expect(await page.content()).not.toContain(PAY);
  }
});

// For alternate launch settings, use the production pure server decision
// with a synthetic environment and exercise the unchanged mounted UI.
async function mode(page: Page, live: string | undefined, pause?: string, url = PAY) {
  const href = legacyClaimHref({ LIVE_PAYMENTS: live, CLAIMS_PAUSED: pause, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: url });
  await page.route("**/api/legacy-claim", route => route.fulfill({
    json: { href }, headers: { "cache-control": "no-store" },
  }));
  return href;
}

test("[#295 RD-02] owner-only mode never produces an enabled legacy claim", async ({ page }) => {
  expect(await mode(page, "owner_only")).toBeNull();
  await open(page);
  await blocked(page);
});

test("[#295 RD-03] on mode renders one exact attribution on card and sticky", async ({ page }) => {
  const url = PAY + "?a=%2f&client_reference_id=other&client%5Freference%5Fid=old#frag";
  const expected = PAY + "?a=%2f&" + REF + "#frag";
  expect(await mode(page, "on", "off", url)).toBe(expected);
  await open(page);
  await expect(card(page).locator("a.hd-action")).toHaveAttribute("href", expected);
  await scrollPast(page);
  await expect(sticky(page).locator("a.hd-action")).toHaveAttribute("href", expected);
  for (const href of await claim(page).evaluateAll(as => as.map(a => (a as HTMLAnchorElement).href))) {
    expect(new URL(href).searchParams.getAll("client_reference_id")).toEqual(["hellodrop-site"]);
  }
});

test("[#295 RD-04] pause wins over on mode and both claim controls remain disabled", async ({ page }) => {
  expect(await mode(page, "on", "on")).toBeNull();
  await open(page);
  await blocked(page);
});

test("[#295 RD-05] invalid and missing modes remain blocked at hydrated UI", async ({ page }) => {
  for (const live of ["invalid", undefined]) {
    await page.unroute("**/api/legacy-claim");
    expect(await mode(page, live)).toBeNull();
    await open(page);
    await blocked(page);
  }
});

test("[#295 RD-04] resuming a page revokes a previously enabled link on a new blocked decision", async ({ page }) => {
  let href = legacyClaimHref({ LIVE_PAYMENTS: "on", NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: PAY });
  await page.route("**/api/legacy-claim", route => route.fulfill({ json: { href } }));
  await open(page);
  await expect(card(page).locator("a.hd-action")).toHaveAttribute("href", PAY + "?" + REF);
  href = null;
  const response = page.waitForResponse(r => r.url().endsWith("/api/legacy-claim"));
  await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  await response;
  await blocked(page);
});
