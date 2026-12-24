/** Issue #272 - homepage Drop card + alerts panel at 390 (mobile mockup). */
import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";

const overflow = (page: import("@playwright/test").Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// Exercise the upcoming test Drop independently of today’s date.
test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date("2026-12-13T15:00:00Z")); });

test("[#272 RD-01] 390px card shows calendar icon, Thu Dec 17 5-8 PM, $25, outline Remind me about this Drop, One-time reminder only., no overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const card = page.getByTestId("featured");
  await expect(card.locator(".hd-when svg")).toBeVisible();
  await expect(card.locator(".hd-when")).toContainText(/Thu,? Dec 17 · 5–8 PM/);
  await expect(card.getByTestId("meal-price")).toHaveText("$25");
  const btn = card.getByRole("button", { name: "Remind me about this Drop" });
  await expect(btn).toBeVisible();
  await expect(btn).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(btn).toHaveCSS("border-top-color", "rgb(249, 58, 37)");
  await expect(card.getByText("One-time reminder only.", { exact: true })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  mkdirSync("test-results", { recursive: true });
  await page.screenshot({ path: "test-results/issue-272-390.png", fullPage: true });
});

test("[#272 RD-02] 390px alerts panel sits directly below the card with mockup copy, consent unchecked, signup still works", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Remind me about this Drop" })).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const card = (await page.getByTestId("featured").boundingBox())!;
  const panelBox = page.getByTestId("alerts-panel");
  const b = (await panelBox.boundingBox())!;
  expect(b.y).toBeGreaterThanOrEqual(card.y + card.height);
  expect(b.y - (card.y + card.height)).toBeLessThan(120);
  await expect(panelBox.locator(".hd-alerts-bell")).toBeVisible();
  await expect(panelBox.getByRole("heading", { name: "Never miss a Drop." })).toBeVisible();
  await expect(panelBox.getByText("Get texts about new Drops near you. No purchase needed.")).toBeVisible();
  await expect(panelBox.getByTestId("alerts-area")).toContainText("Suggested area: Prosper, TX");
  await expect(panelBox.getByRole("button", { name: "Change" })).toBeVisible();
  await expect(panelBox.locator("input[name=phone]")).toBeVisible();
  await expect(panelBox.locator("input[name=consent]")).not.toBeChecked();
  const cta = panelBox.getByRole("button", { name: "Get Free Drop Alerts" });
  await expect(cta).toHaveCSS("background-color", "rgb(249, 58, 37)");
  await expect(panelBox.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
  await expect(panelBox.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  const before = (await (await request.get("/api/alerts")).json()).count as number;
  await panelBox.locator("input[name=phone]").fill("(214) 555-0142");
  await panelBox.locator("input[name=consent]").check();
  await cta.click();
  await expect(page.getByTestId("alerts-confirmed")).toContainText("You're on the list");
  expect((await (await request.get("/api/alerts")).json()).count).toBe(before + 1);
});
