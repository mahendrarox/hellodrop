import { test, expect } from "@playwright/test";
import { disposableCheckout } from "../../scripts/direct-checkout/database";
import { startBuyer } from "../../scripts/direct-checkout/server";

test("[#385 RD-01] [#385 RD-02] [#385 RD-03] C-1 C-7 C-9 D-19 T-12 T-21 T-26 T-42 direct buyer and fresh browser share real stock", async ({ page, browser }) => {
  test.setTimeout(90000);
  const db = await disposableCheckout();
  try {
    const app = await startBuyer(db.store);
    try {
      await page.goto(app.origin);
      const card = page.locator("article [data-stock]");
      const list = page.locator("details [data-stock]");
      const sheet = page.getByRole("dialog");
      await expect(card).toHaveText("5 left");
      await expect(page.locator("body")).not.toContainText(/@marco|Earnings|5 MB|cashier|Staging|test order/i);
      await page.locator("summary").click();
      await expect(list).toHaveText("5 left");
      await page.getByRole("button", { name: "Reserve for $25.00" }).click();
      await expect(sheet.getByRole("heading")).toHaveText("Family Biryani");
      await expect(sheet.locator("[data-time]")).toHaveText(/20\d\d.*[AP]M.*C[DS]T.*Restaurant pickup/);
      await expect(sheet.locator("[data-seller]")).toHaveText("Synthetic seller");
      await expect(sheet.locator("[data-stock]")).toHaveText("5 left");
      await expect(sheet.locator("#total")).toHaveText("$25.00");
      const plus = sheet.getByRole("button", { name: "Increase quantity" });
      for (let i = 0; i < 3; i++) await plus.click();
      await expect(plus).toBeDisabled();
      await expect(sheet.locator("#total")).toHaveText("$100.00");
      await sheet.getByLabel("Mobile number").fill("202-555-0100");
      await sheet.getByRole("button", { name: "Hold for 5 minutes" }).click();
      await expect(sheet.locator("#result")).toContainText("4 held for $100.00");
      await expect(sheet.locator("[data-stock]")).toHaveText("1 left");
      await sheet.getByRole("button", { name: "Close checkout" }).click();
      await expect(list).toHaveText("1 left");
      await expect(card).toHaveText("1 left");
      await page.reload();
      await expect(page.getByRole("button", { name: "View hold" })).toBeVisible();

      const other = await browser.newPage({ viewport: { width: 390, height: 780 } });
      try {
        await other.goto(app.origin);
        await expect(other.locator("article [data-stock]")).toHaveText("1 left");
        await other.getByRole("button", { name: "Reserve for $25.00" }).click();
        await expect(other.locator("#step")).toBeHidden();
        await expect(other.locator("#single")).toBeVisible();
        await other.getByLabel("Mobile number").fill("2025550100");
        await other.locator("#reserve").click();
        await expect(other.locator("#error")).toContainText("already open");
        await expect(other.locator("#result")).not.toContainText("4 held");
        await other.getByLabel("Mobile number").fill("2025550101");
        await other.locator("#reserve").click();
        await expect(other.locator("#result")).toContainText("1 held for $25.00");
        await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
        await expect(card).toHaveText("All being claimed");
        await page.locator("summary").click();
        await expect(list).toHaveText("All being claimed");
      } finally { await other.close(); }
    } finally { await app.close(); }
  } finally { db.close(); }
});
