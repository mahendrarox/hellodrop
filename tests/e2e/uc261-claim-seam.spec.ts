/** Issue #261 - Claim this Drop payment seam. Configured URL is simulated by rendering Release with a url (never a real checkout URL). */
import { test, expect, type Page } from "@playwright/test";
import { createElement } from "react";
import { Release } from "../../app/release";
const { renderToStaticMarkup } = require("react-dom/server");

const before = Date.parse("2026-12-18T01:59:59.999Z");
const REF = "client_reference_id=hellodrop-site";
const PAY = "https://buy.stripe.com/test_abc"; // approved staging (test-mode) destination (Issue #274)
const LABEL = "Claim this Drop — $25";

async function open(page: Page, path: string) {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.clock.setFixedTime(before);
  await page.goto(path);
}
async function fixture(page: Page, url?: string) {
  const html = renderToStaticMarkup(createElement(Release, { now: before, mobile: false, url, env: "staging", host: "localhost" }));
  await page.getByTestId("release-calendar").evaluate((el, markup) => {
    el.querySelectorAll(":scope > :not(h2)").forEach((n) => n.remove());
    el.insertAdjacentHTML("beforeend", markup);
  }, html as string);
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const path of ["/", "/d/fuzzys-taco-shop-drop-1"]) {
  test(`[#261 RD-01] configured URL shows Claim this Drop with exact attributed href at 390 on ${path}`, async ({ page }) => {
    await open(page, path); await fixture(page, PAY);
    await expect(page.getByTestId("featured").getByRole("link", { name: LABEL, exact: true })).toHaveAttribute("href", `${PAY}?${REF}`);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });

  test(`[#261 RD-02] unset URL has no claim link and shows Opening soon on ${path}`, async ({ page }) => {
    await open(page, path);
    const soon = page.getByTestId("featured").getByRole("button", { name: "Opening soon", exact: true });
    if (path === "/") await expect(soon).toHaveCount(0); // #275: homepage shows Remind instead
    else await expect(soon).toBeDisabled();
    await expect(page.getByRole("link", { name: /Claim this Drop/ })).toHaveCount(0);
    expect(await page.content()).not.toContain("client_reference_id");
  });
}

test("[#261 RD-02] Drop page offers the honest Remind me state when unset", async ({ page }) => {
  await open(page, "/d/fuzzys-taco-shop-drop-1");
  await expect(page.getByRole("button", { name: "Remind me" })).toBeVisible();
});

test("[#261 RD-03] attribution appears exactly once, even if the configured URL already has it", async ({ page }) => {
  await open(page, "/");
  for (const [input, want] of [
    [`${PAY}?a=1`, `${PAY}?a=1&${REF}`],
    [`${PAY}?${REF}`, `${PAY}?${REF}`],
    [`${PAY}?client_reference_id=other&a=1`, `${PAY}?a=1&${REF}`],
    [`${PAY}?a=1#frag`, `${PAY}?a=1&${REF}#frag`],
  ]) {
    await fixture(page, input);
    const href = await page.getByTestId("featured").getByRole("link", { name: LABEL, exact: true }).getAttribute("href");
    expect(href).toBe(want);
    expect(href!.split("client_reference_id").length - 1).toBe(1);
  }
});

test("[#261 RD-03] malformed URL config renders no broken claim link", async ({ page }) => {
  await open(page, "/");
  for (const s of ["https://", "http://pay.example.invalid/x", "https:bad", "https://a b", "javascript:alert(1)", "https://u:p@pay.example.invalid/x"]) {
    await fixture(page, s);
    const soon = page.getByTestId("featured").getByRole("button", { name: "Opening soon", exact: true });
    await expect(soon).toBeDisabled(); // fixture renders the plain card (no homepage Remind)
    await expect(page.locator(".hd-action[href]")).toHaveCount(0);
  }
});
