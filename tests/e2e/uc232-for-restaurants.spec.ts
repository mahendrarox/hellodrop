/** Issue #232 — /for-restaurants + footer links + metadata. */
import { test, expect } from "@playwright/test";

test("[#232 RD-01] for-restaurants renders H1 pitch steps CTAs no fake claims", async ({ page }) => {
  await page.goto("/for-restaurants");
  await expect(page.getByRole("heading", { level: 1, name: "Know what to sell before you cook.", exact: true })).toBeVisible();
  await expect(page.getByText(/AI partner: we market for you, bring you new/)).toBeVisible();
  for (const step of ["1. We propose a Drop", "2. You approve it", "3. Customers prepay", "4. They pick up, you get paid"]) {
    await expect(page.getByText(step, { exact: false })).toBeVisible();
  }
  await expect(page.getByTestId("for-restaurants").getByRole("link", { name: "See a live Drop", exact: true }))
    .toHaveAttribute("href", "/d/fuzzys-taco-shop-drop-1");
  await expect(page.getByTestId("for-restaurants").getByRole("link", { name: "See a restaurant storefront", exact: true }))
    .toHaveAttribute("href", "/r/fuzzys-taco-shop");
  await expect(page.getByRole("banner").getByRole("link", { name: "Release calendar", exact: true }))
    .toHaveAttribute("href", "/#release-calendar");
  const text = await page.locator("body").innerText();
  expect(text).not.toContain("DropList");
  expect(text).not.toContain("First Access");
  expect(text.toLowerCase()).not.toContain("testimonial");
});

test("[#232 RD-02] footer links exact promise and opt-in unchanged", async ({ page }) => {
  await page.goto("/");
  const footer = page.locator("footer");
  await expect(footer.getByRole("link", { name: "For restaurants", exact: true })).toHaveAttribute("href", "/for-restaurants");
  await expect(footer.getByRole("link", { name: "Fuzzy's Taco Shop", exact: true })).toHaveAttribute("href", "/r/fuzzys-taco-shop");
  await expect(footer.getByRole("link", { name: "Drop #1", exact: true })).toHaveAttribute("href", "/d/fuzzys-taco-shop-drop-1");
  await expect(page.getByTestId("footer-promise")).toHaveText("Limited quantities. Prepaid orders. Fresh pickup.");
  await expect(page.getByTestId("footer-optin")).toHaveText("Text alerts are opt-in. Reply STOP at any time to opt out.");
});

test("[#232 RD-03] canonical and og metadata on all customer pages", async ({ page }) => {
  const pages: Array<[string, string]> = [
    ["/", "https://www.hellodrop.ai"],
    ["/r/fuzzys-taco-shop", "https://www.hellodrop.ai/r/fuzzys-taco-shop"],
    ["/d/fuzzys-taco-shop-drop-1", "https://www.hellodrop.ai/d/fuzzys-taco-shop-drop-1"],
    ["/for-restaurants", "https://www.hellodrop.ai/for-restaurants"],
  ];
  for (const [path, canonical] of pages) {
    await page.goto(path);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", canonical);
    const ogTitle = await page.locator('meta[property="og:title"]').getAttribute("content");
    expect(ogTitle).toBe(await page.title());
    const ogDesc = await page.locator('meta[property="og:description"]').getAttribute("content");
    expect(ogDesc).toBe(await page.locator('meta[name="description"]').getAttribute("content"));
    expect(ogDesc!.length).toBeGreaterThan(20);
  }
});

test("[#232 RD-04] for-restaurants 390 and 1440 no overflow H1 CTA visible", async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/for-restaurants");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "See a live Drop", exact: true })).toBeVisible();
  }
});
