/** Issue #226 — canonical public Drop page for Drop #1. */
import { test, expect } from "@playwright/test";

test("[#226 RD-01] Drop page renders exact meal restaurant address window serves cap price", async ({ page }) => {
  await page.clock.setFixedTime(Date.parse("2026-12-13T15:00:00Z"));
  await page.goto("/d/fuzzys-taco-shop-drop-1");
  await expect(page.getByRole("heading", { level: 1, name: "Regular Taco Family Meal", exact: true })).toBeVisible();
  await expect(page.getByTestId("drop-page").getByRole("link", { name: "Fuzzy's Taco Shop", exact: true })).toHaveAttribute("href", "/r/fuzzys-taco-shop");
  await expect(page.getByText(/13881 Midway Rd Ste 105, Farmers Branch, TX 75244/)).toBeVisible();
  const card = page.getByTestId("featured");
  await expect(card.getByText("Thu, Dec 17 · 5–8 PM pickup", { exact: true })).toBeVisible();
  await expect(card.getByText("Serves 4–6 · 25 meals total", { exact: true })).toBeVisible();
  await expect(card.getByTestId("meal-price")).toHaveText("$25");
});

test("[#226 RD-02] no payment URL Opening soon disabled zero Claim zero DropList First Access", async ({ page }) => {
  await page.clock.setFixedTime(Date.parse("2026-12-13T15:00:00Z"));
  await page.goto("/d/fuzzys-taco-shop-drop-1");
  await expect(page.getByTestId("featured").getByRole("button", { name: "Opening soon", exact: true })).toBeDisabled();
  await expect(page.getByRole("link", { name: /Claim this Drop/ })).toHaveCount(0);
  const text = await page.locator("body").innerText();
  // Issue #258 deliberately mounts the DropList heart banner; the First Access promise stays forbidden.
  expect(text).not.toContain("First Access");
});

test("[#226 RD-03] homepage and storefront meal name link to Drop page", async ({ page }) => {
  for (const path of ["/", "/r/fuzzys-taco-shop"]) {
    await page.goto(path);
    await expect(page.getByTestId("featured").getByRole("link", { name: "Regular Taco Family Meal", exact: true }))
      .toHaveAttribute("href", "/d/fuzzys-taco-shop-drop-1");
  }
});

test("[#226 RD-04] unknown Drop id keeps preview shell Drop not found", async ({ page }) => {
  await page.goto("/d/not-a-real-drop-id");
  await expect(page.getByText("Drop not found.", { exact: true })).toBeVisible();
  await expect(page.getByTestId("drop-page")).toHaveCount(0);
});

test("[#226 RD-05] mobile 390 no overflow Opening soon and sticky bar not duplicating", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(Date.parse("2026-12-13T15:00:00Z"));
  await page.goto("/d/fuzzys-taco-shop-drop-1");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(page.getByTestId("mobile-claim")).toHaveCount(0); // #238: no duplicate CTA while the card CTA is on screen
  await expect(page.getByRole("button", { name: "Opening soon", exact: true }).first()).toBeVisible();
});

test("[#226 RD-06] metadata title contains meal and restaurant", async ({ page }) => {
  await page.goto("/d/fuzzys-taco-shop-drop-1");
  await expect(page).toHaveTitle("Regular Taco Family Meal at Fuzzy's Taco Shop — HelloDrop Drop #1");
});
