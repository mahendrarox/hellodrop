/** Issue #274 RD-06 - checkout on BOTH the homepage and the canonical Drop page, reconciled with current main. */
import { test, expect } from "@playwright/test";
import { createElement } from "react";
import { Release } from "../../app/release";
const { renderToStaticMarkup } = require("react-dom/server");

const before = Date.parse("2026-12-18T01:59:59.999Z");
const LINK = "https://buy.stripe.com/test_abc";

for (const path of ["/", "/d/fuzzys-taco-shop-drop-1"]) {
  test(`[#274 RD-06] ${path}: unconfigured keeps Remind Me and DropList; unbound host refused`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.clock.setFixedTime(before);
    await page.goto(path);
    // Unconfigured build: honest Opening soon, no claim link, DropList + Remind Me survive.
    const card = page.getByTestId("featured");
    // Issue #275: the homepage card shows the outline Remind pill instead of a duplicate Opening soon pill.
    if (path === "/") await expect(card.getByRole("button", { name: "Remind me about this Drop" })).toBeVisible();
    else await expect(card.getByRole("button", { name: "Opening soon", exact: true })).toBeDisabled();
    await expect(page.getByRole("link", { name: /Claim this Drop/ })).toHaveCount(0);
    await expect(page.getByTestId("droplist-join")).toBeVisible();
    await expect(page.getByRole("button", { name: /Remind me/ }).first()).toBeVisible();
    // Same link on an unbound (production) host is refused.
    const bad = renderToStaticMarkup(createElement(Release, { now: before, mobile: false, url: LINK, env: "staging", host: "www.hellodrop.ai" }));
    expect(bad).not.toContain("buy.stripe.com");
  });
}
