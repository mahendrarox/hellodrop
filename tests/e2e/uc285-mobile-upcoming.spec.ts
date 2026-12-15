import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";

const before = Date.parse("2026-12-17T12:00:00-06:00");

for (const width of [320, 390, 430]) {
  test(`[#285 RD-01] compact upcoming homepage at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.clock.setFixedTime(before);
    await page.goto("/");
    const card = page.getByTestId("featured");
    const price = await card.getByTestId("meal-price").boundingBox();
    const reminder = await card.getByRole("button", { name: "Remind me about this Drop" }).boundingBox();
    const panel = await page.getByTestId("alerts-panel").boundingBox();
    const ticket = await card.boundingBox();
    expect(price && reminder && panel && ticket).toBeTruthy();
    // #288 RD-05 supersedes compact side-by-side geometry.
    expect(reminder!.y).toBeGreaterThanOrEqual(price!.y + price!.height);
    expect(reminder!.width).toBeGreaterThan(ticket!.width - 50);
    expect(panel!.y - ticket!.y - ticket!.height).toBeGreaterThanOrEqual(0);
    expect(panel!.y - ticket!.y - ticket!.height).toBeLessThan(25);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    if (width === 390) {
      mkdirSync("test-results", { recursive: true });
      await page.screenshot({ path: "test-results/issue-285-390.png", fullPage: true });
    }
  });
}

test("[#285 RD-02] real offer, no media or payment claim, unchecked opt-in and working sheets", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(before);
  await page.goto("/");
  const card = page.getByTestId("featured");
  await expect(card.getByText("Regular Taco Family Meal", { exact: true })).toBeVisible();
  await expect(card.getByText("Serves 4–6 · 25 meals total", { exact: true })).toBeVisible();
  await expect(card.locator("video,img")).toHaveCount(0);
  await expect(card.getByRole("link", { name: /Claim this Drop/ })).toHaveCount(0);
  await expect(page.getByTestId("alerts-panel").locator("input[name=consent]")).not.toBeChecked();
  await card.getByRole("button", { name: /Join DropList/ }).click();
  await expect(page.getByTestId("droplist-sheet")).toBeVisible();
  await page.getByTestId("droplist-sheet").getByRole("button", { name: "Close" }).click();
  await card.getByRole("button", { name: "Remind me about this Drop" }).click();
  await expect(page.getByTestId("remind-sheet")).toBeVisible();
});

test("[#285 RD-03] desktop homepage and canonical Drop page remain usable", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(before);
  await page.goto("/");
  await expect(page.getByTestId("featured")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/d/fuzzys-taco-shop-drop-1");
  await expect(page.getByTestId("featured")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
