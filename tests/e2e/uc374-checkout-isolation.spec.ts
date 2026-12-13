import { test, expect, type Page } from "@playwright/test";
import { createElement } from "react";
import { Release } from "../../app/release";
const { renderToStaticMarkup } = require("react-dom/server");

// Environment isolation repair (#225, spec §76 UC-797–UC-800): checkout renders only when
// the payment URL, the NEXT_PUBLIC_DEALSPRO_ENV marker and the browser host agree.
const before = Date.parse("2026-12-18T01:59:59.999Z");
const label = "Claim this Drop — $25";
const card = (page: Page) => page.getByTestId("featured");
const HOSTS = { staging: "staging.hellodrop.ai", production: "www.hellodrop.ai" };

async function render(page: Page, url: string | undefined, appEnv: string | undefined, host: string) {
  await page.clock.setFixedTime(before);
  await page.goto("/");
  const html = renderToStaticMarkup(createElement(Release, { now: before, mobile: true, url, appEnv, host }));
  await page.getByTestId("release-calendar").evaluate((el, markup) => {
    el.querySelectorAll(":scope > :not(h2)").forEach(n => n.remove());
    el.insertAdjacentHTML("beforeend", markup);
  }, html as string);
}
async function expectDisabled(page: Page) {
  await expect(card(page).getByRole("button", { name: "Opening soon", exact: true })).toBeDisabled();
  await expect(page.locator(".hd-action[href]")).toHaveCount(0);
  expect(await page.content()).not.toContain("buy.stripe.com");
}
async function expectEnabled(page: Page, query: Record<string, string>, extra?: (u: URL) => void) {
  const a = card(page).getByRole("link", { name: label, exact: true });
  const u = new URL((await a.getAttribute("href"))!);
  expect(u.searchParams.getAll("client_reference_id")).toEqual(["hellodrop-site"]);
  for (const [k, v] of Object.entries(query)) expect(u.searchParams.get(k)).toBe(v);
  extra?.(u);
}

test("[#225 RD-01] staging: test_ link enables Claim with one attribution; live link is Opening soon", async ({ page }) => {
  const cases: [string, Record<string, string>][] = [
    ["https://buy.stripe.com/test_abc", {}],
    ["https://buy.stripe.com/test_abc?foo=?", { foo: "?" }],
    ["https://buy.stripe.com/test_abc?foo=bar", { foo: "bar" }],
    ["https://buy.stripe.com/test_abc?", {}],
    ["https://buy.stripe.com/test_abc?client_reference_id=other&foo=bar", { foo: "bar" }],
  ];
  for (const [url, q] of cases) {
    await render(page, url, "staging", HOSTS.staging);
    await expectEnabled(page, q, u => expect(u.pathname).toBe("/test_abc"));
  }
  await render(page, "https://buy.stripe.com/abc123", "staging", HOSTS.staging);
  await expectDisabled(page);
});

test("[#225 RD-02] production: live link enables Claim with one attribution; test_ link is Opening soon", async ({ page }) => {
  const cases: [string, Record<string, string>][] = [
    ["https://buy.stripe.com/abc123", {}],
    ["https://buy.stripe.com/abc123?foo=?", { foo: "?" }],
    ["https://buy.stripe.com/abc123?foo=bar", { foo: "bar" }],
    ["https://buy.stripe.com/abc123?", {}],
  ];
  for (const [url, q] of cases) {
    await render(page, url, "production", HOSTS.production);
    await expectEnabled(page, q, u => expect(u.pathname).toBe("/abc123"));
  }
  await render(page, "https://buy.stripe.com/test_abc", "production", HOSTS.production);
  await expectDisabled(page);
});

test("[#225 RD-03] unapproved destinations are Opening soon in both environments", async ({ page }) => {
  const bad = [
    "https://example.invalid/abc", "https://checkout.stripe.com/abc", "https://evil.buy.stripe.com/abc",
    "https://buy.stripe.com.evil.com/abc", "https://buy-stripe.com/abc", "http://buy.stripe.com/abc",
    "https://user:pw@buy.stripe.com/abc", "https://user@buy.stripe.com/abc", "https://buy.stripe.com/",
    "https://buy.stripe.com", "https://buy.stripe.com/a/b", "https://buy.stripe.com/abc/", "https://buy.stripe.com:444/abc",
    "https://buy.stripe.com/te-st", "https://buy.stripe.com/abc def",
  ];
  for (const appEnv of ["staging", "production"] as const) {
    for (const url of bad) {
      await render(page, url, appEnv, HOSTS[appEnv]);
      await expectDisabled(page);
    }
  }
});

test("[#225 RD-04] missing URL, missing/invalid marker, or wrong browser host disables checkout", async ({ page }) => {
  await render(page, undefined, "staging", HOSTS.staging); await expectDisabled(page);
  await render(page, "", "production", HOSTS.production); await expectDisabled(page);
  for (const marker of [undefined, "", "Staging", "prod", "development", "production "]) {
    await render(page, "https://buy.stripe.com/test_abc", marker, HOSTS.staging); await expectDisabled(page);
    await render(page, "https://buy.stripe.com/abc", marker, HOSTS.production); await expectDisabled(page);
  }
  // Valid link and marker but the browser is on the other environment's host.
  await render(page, "https://buy.stripe.com/abc", "production", HOSTS.staging); await expectDisabled(page);
  await render(page, "https://buy.stripe.com/test_abc", "staging", HOSTS.production); await expectDisabled(page);
  await render(page, "https://buy.stripe.com/abc", "production", undefined as unknown as string); await expectDisabled(page);
});
