import { test, expect, type Page } from "@playwright/test";
import { origin } from "./fixtures/instants";
import { PNG } from "pngjs";
import { readFileSync } from "node:fs";

test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
test.setTimeout(90000);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const save = (page: Page) => page.getByRole("link", { name: "Save PNG" });
const batch = (page: Page) => page.getByRole("region", { name: "Restaurant demand" });
async function lastOrder(page: Page) {
  await page.goto(origin(4) + "/prosper?via=marco");
  await button(page, "Reserve for $32").click();
  await button(page, "Simulate 8 sold · leave 1").click({ timeout: 30000 });
  await expect(page.getByText("1 left", { exact: true })).toBeVisible();
  await expect(button(page, "Add one")).toBeDisabled();
  await button(page, "Reserve for $32.00").click();
  await expect(page.getByText("1 held · 0 still available")).toBeVisible();
  await expect(save(page)).toHaveCount(0);
  await page.getByText(/Back to food feed/).click();
  await expect(page.locator('[data-testid="p1a-slide"][data-active="true"]').getByTestId("p1a-fact")).toHaveText("All being claimed");
  await button(page, "Resume checkout").click();
  await button(page, "Simulate payment · $32.00").click();
  await expect(page.getByRole("img", { name: "Test pickup QR code" })).toBeVisible();
  await expect(save(page)).toBeVisible();
  await expect(batch(page)).toContainText("9 of 9 sold · 3 orders · 3 buyers");
  return batch(page).getByRole("heading").innerText();
}
test("[#372 RD-01] [#372 RD-02] [#372 RD-03] D-16 T-113 T-115 T-116 T-33 T-63 final payment to restaurant PNG, QR and creator earnings", async ({
  page,
}, info) => {
  const title = await lastOrder(page);
  expect(title).toMatch(/^Sold out in /);
  await page.getByRole("link", { name: /See card/ }).click();
  await button(page, "Simulate “Tell me next time”").click();
  await expect(batch(page)).toContainText("0 confirmed next-Drop requests");
  await button(page, "Simulate non-buyer YES").click();
  const image = batch(page).getByRole("img", {
    name: /Demo.*Saffron Table.*Prosper.*Biryani Family Tray.*9 of 9 sold.*1 asked/,
  });
  await expect(image).toBeVisible();
  await expect(batch(page).getByText("1 confirmed next-Drop request", { exact: true })).toBeVisible();
  await expect(image).not.toHaveAttribute("alt", /marco|55501|pass|claim|earnings/i);
  await info.attach("restaurant-batch", {
    body: await batch(page).screenshot({ scale: "css" }),
    contentType: "image/png",
  });
  const download = page.waitForEvent("download");
  await save(page).click();
  const file = await download;
  const png = PNG.sync.read(readFileSync(await file.path()));
  expect([png.width, png.height]).toEqual([1080, 1920]);
  // Check the exported pixels, including the cream glyphs inside the dark demo pill.
  let ink = 0, lettering = 0;
  for (let y = 1710; y < 1758; y++) for (let x = 268; x < 812; x++) {
    const i = (y * png.width + x) * 4;
    const [r, g, b] = png.data.subarray(i, i + 3);
    if (r < 70 && g < 60 && b < 50) ink++;
    if (r > 220 && g > 205 && b > 175) lettering++;
  }
  expect(ink).toBeGreaterThan(12000);
  expect(lettering).toBeGreaterThan(900);
  // The footer must contain no public URL, with the permanent demo marker retained.
  let footerInk = 0;
  for (let y = 1585; y < 1650; y++) for (let x = 150; x < 930; x++) {
    const i = (y * png.width + x) * 4;
    if (png.data[i] !== 255 || png.data[i + 1] !== 246 || png.data[i + 2] !== 220) footerInk++;
  }
  expect(footerInk).toBe(0);
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.reload();
  await expect(image).toBeVisible({ timeout: 30000 });
  await expect(page.getByText("$32.00 paid", { exact: true })).toBeVisible();
  await button(page, "Switch to cashier").click();
  await button(page, "Scan displayed QR").click();
  await expect(page.getByText("Pickup confirmed")).toBeVisible();
  await button(page, "Scan again").click();
  await expect(page.getByText(/Already redeemed/)).toBeVisible();
  await button(page, "View creator earnings").click();
  await button(page, "Reconcile test payment").click();
  await expect(page.getByText("Payment matched · 1 pickup")).toBeVisible();
  await expect(page.getByText("$1.50", { exact: true }).first()).toBeVisible();
  await expect(batch(page).getByRole("heading")).toHaveText(title);
  await page.getByText(/Back to food feed/).click();
  await expect(
    page.locator('[data-testid="p1a-slide"][data-active="true"]').getByTestId("p1a-fact"),
  ).toHaveText(title);
  await button(page, "View test order").click();
  await expect(image).toBeVisible({ timeout: 30000 });
});
test("[#372 RD-03] T-114 T-117 pre-cutoff refund and same-batch resale keep the first duration", async ({
  page,
}) => {
  const title = await lastOrder(page);
  await button(page, "Switch to cashier").click();
  await button(page, "Sold out · simulate full refund").click();
  await expect(batch(page)).toContainText("Reopened · card paused");
  await expect(save(page)).toHaveCount(0);
  await expect(page.getByText("Void", { exact: true })).toBeVisible();
  await button(page, "Resell to another test buyer").click();
  await expect(save(page)).toBeVisible();
  await expect(batch(page).getByRole("heading")).toHaveText(title);
  await expect(page.getByText("Order refunded")).toBeVisible();
  await expect(page.getByText("Void", { exact: true })).toBeVisible();
});
