/** Issue #221 — Fuzzy's permanent storefront. LOW render-only. */
import { test, expect } from "@playwright/test";

test("[#221 RD-01] storefront renders exact name, address, phone and hours", async ({ page }) => {
  await page.goto("/r/fuzzys-taco-shop");
  await expect(page.getByRole("heading", { level: 1, name: "Fuzzy's Taco Shop", exact: true })).toBeVisible();
  await expect(page.getByText("13881 Midway Rd Ste 105, Farmers Branch, TX 75244", { exact: true })).toBeVisible();
  await expect(page.getByTestId("phone-link")).toHaveAttribute("href", "tel:+19726777047");
  await expect(page.getByTestId("phone-link")).toHaveText("(972) 677-7047");
  const hours = page.getByTestId("restaurant-hours");
  await expect(hours.getByText("Sun 8 AM–9 PM", { exact: true })).toBeVisible();
  await expect(hours.getByText("Mon/Wed 7 AM–9 PM", { exact: true })).toBeVisible();
  await expect(hours.getByText("Tue/Thu/Fri/Sat 7 AM–10 PM", { exact: true })).toBeVisible();
});

test("[#221 RD-02] storefront Drop #1 card exact, Opening soon disabled, no Claim link", async ({ page }) => {
  await page.clock.setFixedTime(Date.parse("2026-12-13T15:00:00Z"));
  await page.goto("/r/fuzzys-taco-shop");
  const card = page.getByTestId("featured");
  await expect(card.getByText("Regular Taco Family Meal", { exact: true })).toBeVisible();
  await expect(card.getByText("Thu Dec 17 · 5–8 PM pickup", { exact: true })).toBeVisible();
  await expect(card.getByText("Serves 4–6", { exact: true })).toBeVisible();
  await expect(card.getByText("Only 25 available", { exact: true })).toBeVisible();
  await expect(card.getByTestId("meal-price")).toHaveText("$25");
  await expect(card.getByRole("button", { name: "Opening soon", exact: true })).toBeDisabled();
  await expect(page.getByRole("link", { name: /Claim this Drop/ })).toHaveCount(0);
});

test("[#221 RD-03] storefront has zero DropList First Access Following guaranteed waitlist text", async ({ page }) => {
  await page.goto("/r/fuzzys-taco-shop");
  const text = await page.locator("body").innerText();
  for (const banned of ["DropList", "First Access", "Following", "guaranteed", "waitlist"]) {
    expect(text).not.toContain(banned);
  }
});

test("[#221 RD-04] homepage Drop #1 restaurant name links to storefront", async ({ page }) => {
  await page.goto("/");
  const link = page.getByTestId("featured").getByRole("link", { name: "Fuzzy's Taco Shop", exact: true });
  await expect(link).toHaveAttribute("href", "/r/fuzzys-taco-shop");
});

test("[#221 RD-05] unknown restaurant slug 404 without Fuzzy storefront content", async ({ page }) => {
  const res = await page.goto("/r/not-a-restaurant");
  expect(res?.status()).toBe(404);
  await expect(page.getByTestId("restaurant-storefront")).toHaveCount(0);
});

test("[#221 RD-06] directions link maps query contains exact address", async ({ page }) => {
  await page.goto("/r/fuzzys-taco-shop");
  const href = await page.getByTestId("directions-link").getAttribute("href");
  expect(href).toBe("https://www.google.com/maps/search/?api=1&query=Fuzzy's%20Taco%20Shop%2C%2013881%20Midway%20Rd%20Ste%20105%2C%20Farmers%20Branch%2C%20TX%2075244");
});

test("[#221 RD-07] mobile 390px no horizontal overflow and Opening soon visible", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(Date.parse("2026-12-13T15:00:00Z"));
  await page.goto("/r/fuzzys-taco-shop");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(page.getByRole("button", { name: "Opening soon", exact: true }).first()).toBeVisible();
});
