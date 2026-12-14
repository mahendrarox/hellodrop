/** Issue #223 — DropList banner component from Astra visual kit, unmounted. */
import { test, expect, type Page } from "@playwright/test";
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { DropListBanner, type DropListProps } from "../../app/drop-list-banner";
const { renderToStaticMarkup } = require("react-dom/server");

const CSS = readFileSync("app/drop-list-banner.css", "utf8");
async function fixture(page: Page, props: DropListProps, width = 390) {
  const html = renderToStaticMarkup(createElement(DropListBanner, props));
  await page.setViewportSize({ width, height: 400 });
  await page.setContent(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
    <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;600;700;800&display=swap" rel="stylesheet">
    <style>body{margin:0;background:#101012;font-family:'DM Sans',system-ui,sans-serif}main{padding:16px}${CSS}</style></head>
    <body><main>${html}</main></body></html>`);
  await page.evaluate(() => document.fonts.ready);
}
const noop = () => {};

test("[#223 RD-01] invite state exact copy outline heart location label", async ({ page }) => {
  await fixture(page, { locationName: "Fuzzy's Taco Shop", state: "invite", onAction: noop });
  await expect(page.getByText("Get first access", { exact: true })).toBeVisible();
  await expect(page.getByText("To this restaurant’s next Drops.", { exact: true })).toBeVisible();
  const btn = page.getByRole("button", { name: "Join DropList — Fuzzy's Taco Shop", exact: true });
  await expect(btn).toBeVisible();
  await expect(btn.locator("svg")).toHaveAttribute("fill", "none");
});

test("[#223 RD-02] joined state exact copy filled heart", async ({ page }) => {
  await fixture(page, { locationName: "Fuzzy's Taco Shop", state: "joined", onAction: noop });
  await expect(page.getByText("You’re on the list", { exact: true })).toBeVisible();
  await expect(page.getByText("Manage your membership anytime.", { exact: true })).toBeVisible();
  const btn = page.getByRole("button", { name: "On the DropList — manage membership at Fuzzy's Taco Shop", exact: true });
  await expect(btn).toBeVisible();
  await expect(btn.locator("svg")).toHaveAttribute("fill", "currentColor");
});

test("[#223 RD-03] open state exact copy with public time", async ({ page }) => {
  await fixture(page, { locationName: "Fuzzy's Taco Shop", state: "open", publicTime: "5:30 PM CT", onAction: noop });
  await expect(page.getByText("First access is open", { exact: true })).toBeVisible();
  await expect(page.getByText("Public release at 5:30 PM CT.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /On the DropList/ })).toBeVisible();
});

test("[#223 RD-04] pending disables with aria-busy, enabled click fires once", async ({ page }) => {
  await fixture(page, { locationName: "Fuzzy's Taco Shop", state: "invite", pending: true, onAction: noop });
  const btn = page.getByRole("button", { name: /Join DropList/ });
  await expect(btn).toBeDisabled();
  await expect(btn).toHaveAttribute("aria-busy", "true");
  // Enabled click wiring: static markup carries no handler, so prove the
  // component contract in-process with a counting handler via render + props.
  let calls = 0;
  const el = DropListBanner({ locationName: "Fuzzy's Taco Shop", state: "invite", onAction: () => { calls++; } });
  const strip = (el.props as any).children;
  const button = strip.props.children[1];
  button.props.onClick();
  expect(calls).toBe(1);
});

test("[#223 RD-05] banner is mounted only via the DropList signup (Issue #258) on the homepage and Drop page, not the storefront", async ({ page }) => {
  // Stale: this used to assert nothing mounted the banner. Issue #258 deliberately mounts it
  // (homepage + Drop page); it stays off the restaurant storefront and the Studio shell.
  for (const f of ["app/page.tsx", "app/home-sections.tsx", "app/r/[slug]/page.tsx", "app/d/customer-page.tsx"]) {
    expect(readFileSync(f, "utf8"), f).not.toContain("DropListBanner");
  }
  await page.goto("/r/fuzzys-taco-shop");
  expect(await page.locator("body").innerText()).not.toContain("DropList");
});

test("[#223 RD-06] 44px button and no overflow at fixture widths", async ({ page }) => {
  for (const width of [320, 375, 390, 430, 768, 1024, 1440]) {
    await fixture(page, { locationName: "Fuzzy's Taco Shop", state: "invite", onAction: noop }, width);
    const btn = page.getByRole("button", { name: /Join DropList/ });
    const box = await btn.boundingBox();
    expect(box!.height, `width ${width}`).toBeGreaterThanOrEqual(44);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `width ${width}`).toBeLessThanOrEqual(0);
  }
});
