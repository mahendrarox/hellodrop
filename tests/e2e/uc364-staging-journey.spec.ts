import { test, expect, type Page } from "@playwright/test";
import { origin } from "./fixtures/instants";
const url = origin(4) + "/rehearsal/@marco";
const button = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
async function open(p: Page) {
  await p.goto(url);
  await expect(button(p, "Reserve for $25.00")).toBeVisible({ timeout: 20000 });
  await expect(p.getByText("Via @marco")).toBeVisible();
  await expect(p.getByRole("checkbox")).not.toBeChecked();
}
test.setTimeout(60000);
test("[#364 RD-01] [#364 RD-02] T-52 T-53 T-63 T-107 T-108 creator sale, QR, repeat scan and reconciled earnings", async ({
  page,
}) => {
  const external: string[] = [];
  // The shared layout links DM Sans. Block the font download and reject
  // any other external traffic, including APIs on otherwise trusted hosts.
  const font = "https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;600;700;800&display=swap";
  await page.route("**/*", async (route) => {
    const r = route.request();
    if (!/^https?:/.test(r.url()) || new URL(r.url()).origin === origin(4)) return route.continue();
    if (r.url() !== font || r.method() !== "GET" || r.resourceType() !== "stylesheet")
      external.push(new URL(r.url()).origin);
    return route.abort();
  });
  await open(page);
  const click = (n: string) => button(page, n).click();
  await click("Add tray");
  await click("Reserve for $50.00");
  await expect(page.getByText("2 held · 23 still available")).toBeVisible();
  await click("Simulate payment · $50.00");
  await expect(page.getByRole("img", { name: "Test pickup QR code" })).toBeVisible();
  const id = await page.getByText(/^Order /).innerText();
  await expect(page.getByText(/Simulate YES/)).toHaveCount(0);
  await click("Switch to cashier");
  await page.getByLabel("Pickup code").fill("wrong");
  await click("Redeem code");
  await expect(page.getByText("Code doesn’t match this order")).toBeVisible();
  await click("Scan displayed QR");
  await expect(page.getByText("Pickup confirmed")).toBeVisible();
  await click("Scan again");
  await expect(page.getByText(/Already redeemed/)).toBeVisible();
  await click("View creator earnings");
  await expect(page.getByText("Pending reconciliation")).toBeVisible();
  await expect(page.locator("strong")).toHaveText("$1.50");
  await expect(page.getByText("$42.50", { exact: true })).toBeVisible();
  await click("Reconcile test payment");
  await expect(page.getByText("Payment matched · 1 pickup")).toBeVisible();
  await page.reload();
  await expect(button(page, "View creator earnings")).toBeVisible({ timeout: 20000 });
  await click("View creator earnings");
  await expect(page.getByText(id)).toBeVisible();
  await expect(page.getByText("Payable")).toBeVisible();
  await click("New referral · returning buyer");
  await click("Reserve for $25.00");
  await click("Simulate payment · $25.00");
  await expect(page.getByText(/Creator reward · \$0.75 pending/)).toBeVisible();
  expect(external).toEqual([]);
});
test("[#364 RD-03] T-43 T-44 T-59 cancel, consent, refund and reset", async ({ page }) => {
  expect((await page.goto(origin(4) + "/rehearsal/@unknown"))?.status()).toBe(404);
  await page.goto(origin(4) + "/creator-preview");
  await page.getByRole("link", { name: "Test a full order with @marco" }).click();
  await expect(page).toHaveURL(url);
  await expect(button(page, "Reserve for $25.00")).toBeVisible({ timeout: 20000 });
  const click = (n: string) => button(page, n).click();
  await click("Reserve for $25.00");
  await click("Release hold");
  await expect(page.getByText("25 of 25 left")).toBeVisible();
  await page.getByRole("checkbox").check();
  await click("Reserve for $25.00");
  await click("Simulate payment · $25.00");
  await click("Simulate YES to join DropList");
  await expect(page.getByText(/on the sample DropList/)).toBeVisible();
  await click("Switch to cashier");
  await click("Sold out · simulate full refund");
  await expect(page.getByText("Order refunded")).toBeVisible();
  await expect(page.locator("strong")).toHaveText("$0.00");
  await click("Start with a new buyer");
  await expect(page.getByRole("checkbox")).not.toBeChecked();
});
