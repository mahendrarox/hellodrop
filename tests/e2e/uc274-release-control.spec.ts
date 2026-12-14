/** Issue #274 RD-06 - checkout on BOTH the homepage and the canonical Drop page, reconciled with current main. */
import { test, expect } from "@playwright/test";
import { createElement } from "react";
import { Release } from "../../app/release";
const { renderToStaticMarkup } = require("react-dom/server");

const before = Date.parse("2026-12-18T01:59:59.999Z");
const LINK = "https://buy.stripe.com/test_abc";

for (const path of ["/", "/d/fuzzys-taco-shop-drop-1"]) {
  test(`[#274 RD-06] ${path}: approved link gets exactly-once attribution; no link keeps Opening soon, Remind Me and DropList`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.clock.setFixedTime(before);
    await page.goto(path);
    // Unconfigured build: honest Opening soon, no claim link, DropList + Remind Me survive.
    const card = page.getByTestId("featured");
    await expect(card.getByRole("button", { name: "Opening soon", exact: true })).toBeDisabled();
    await expect(page.getByRole("link", { name: /Claim this Drop/ })).toHaveCount(0);
    await expect(page.getByTestId("droplist-join")).toBeVisible();
    await expect(page.getByRole("button", { name: /Remind me/ })).toBeVisible();
    // Configured: simulate with the same component, bound to a staging host.
    const html = renderToStaticMarkup(createElement(Release, { now: before, mobile: false, url: LINK + "?client_reference_id=x", env: "staging", host: "localhost" }));
    await page.getByTestId("release-calendar").evaluate((el, markup) => {
      el.querySelectorAll(":scope > :not(h2)").forEach((n) => n.remove());
      el.insertAdjacentHTML("beforeend", markup);
    }, html as string);
    const href = await card.getByRole("link", { name: "Claim this Drop — $25", exact: true }).getAttribute("href");
    expect(href).toBe(`${LINK}?client_reference_id=hellodrop-site`);
    // Same link on an unbound (production) host is refused.
    const bad = renderToStaticMarkup(createElement(Release, { now: before, mobile: false, url: LINK, env: "staging", host: "www.hellodrop.ai" }));
    expect(bad).not.toContain("buy.stripe.com");
  });
}
