import { test, expect } from "@playwright/test";
const path = "/droplist-preview";
test("[#323 RD-01] C-5 M-8 M-16 M-17 T-43 T-44 T-50 optional checkout and simulated replies", async ({
  page,
}) => {
  await page.goto(path);
  const box = page.getByRole("checkbox", { name: /Join DropList/ });
  const pass = page.getByRole("button", { name: "Show sample pass" });
  await expect(box).not.toBeChecked();
  await expect(page.getByLabel("Sample mobile number")).toHaveAttribute("readonly", "");
  await expect(page.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");
  await pass.click();
  await expect(page.getByText("Your sample pass is ready")).toBeVisible();
  await expect(page.getByText(/Reply YES/)).toHaveCount(0);
  await page.getByRole("button", { name: "Reset" }).click();
  await box.check();
  await pass.click();
  await expect(page.getByText(/Reply YES to our text to join/)).toBeVisible();
  await page.getByRole("button", { name: "Reply YES" }).click();
  await expect(page.getByText(/You're on the DropList/)).toBeVisible();
  await page.getByRole("button", { name: "Reply STOP" }).click();
  await expect(page.getByText(/We'll email your pass/)).toBeVisible();
  await page.getByRole("button", { name: "Reply START" }).click();
  await expect(page.getByText(/Prosper and Spice Table/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test("[#323 RD-02] M-9 M-12 M-24 T-45 T-86 T-88 sample failed save and area choice", async ({ page }) => {
  await page.goto(path);
  await page.getByRole("button", { name: "Sold out" }).click();
  await expect(page.getByText("Be the first to hear about their next Drop.")).toBeVisible();
  const fail = page.getByLabel("Simulate a failed save");
  await fail.check();
  await page.getByRole("button", { name: "Tell me next time" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /Nothing was sent/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reply YES" })).toHaveCount(0);
  await fail.uncheck();
  await page.getByRole("button", { name: "Tell me next time" }).click();
  await expect(page.getByText(/Check your texts to confirm/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Reply YES" })).toHaveCount(1);
  await page.getByRole("group").getByRole("button", { name: "Change area" }).click();
  await expect(page.getByLabel("Also get texts for Frisco")).not.toBeChecked();
  await page.locator("section").first().getByRole("button", { name: "Change area" }).click();
  await expect(page.getByText("No confirmation requested.")).toBeVisible();
});
