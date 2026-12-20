import { expect, test } from "@playwright/test";
test("[#324 RD-01] K-14 K-17 T-52 T-53 T-106 sample creator link to another DFW Drop and sample pass", async ({
  page,
}) => {
  await page.goto("/creator-preview");
  await expect(page.getByText("$1.50", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Get my link" }).click();
  await expect(page.getByRole("button", { name: "Copy my page link" })).toBeVisible();
  await page.getByRole("link", { name: "Open sample Drop link" }).click();
  await expect(page).toHaveURL(/@marco\/taco-family-box$/);
  await page.getByRole("button", { name: "Browse Prosper" }).click();
  await expect(page.getByText(/@marco · DFW/)).toBeVisible();
  await page.getByRole("link", { name: "View sample biryani pass" }).click();
  await expect(page.getByRole("img", { name: "Pickup pass QR code" })).toBeVisible();
});
test("[#324 RD-02] E-7 E-9 T-65 T-91 sample weekly totals and manual reconciliation", async ({ page }) => {
  await page.goto("/creator-preview");
  await page.getByRole("button", { name: "Earnings" }).click();
  await expect(page.getByText("Reconciled · $9.00")).toBeVisible();
  await page.getByRole("button", { name: /Simulate interrupted/ }).click();
  await expect(page.getByRole("button", { name: /Mark paid/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Reconcile as unpaid" }).click();
  await page.getByRole("button", { name: /Mark paid/ }).click();
  await expect(page.getByText(/Recorded once/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Mark paid/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
