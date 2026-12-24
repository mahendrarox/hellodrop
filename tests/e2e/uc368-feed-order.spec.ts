import { expectOfficialLogo } from "./fixtures/official-logo";
import { test, expect, type Page } from "@playwright/test";
const active = (p: Page) => p.locator('[data-testid="p1a-slide"][data-active="true"]');
const button = (p: Page, name: string) => p.getByRole("button", { name, exact: true });
const start = "/prosper?via=marco";
test.use({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });

test("[#368 RD-01] [#368 RD-02] D-15 D-16 D-22 T-3 changing dish keeps the referral, clock and correct CTA", async ({
  page,
}) => {
  await page.goto(start);
  const slide = active(page);
  await expect(slide.getByTestId("p1a-price")).toHaveCSS("color", "rgb(255, 218, 117)");
  const timer = slide.getByRole("timer");
  await expect(timer).toHaveAccessibleName(/^Claims close in 2 days /);
  const time = await timer.getAttribute("aria-label");
  await expect(timer).not.toHaveAccessibleName(time!);
  await button(page, "Thali").click();
  await expect(timer).toHaveAccessibleName(/^Claims close in 18 days /);
  await expect(page).toHaveURL(/\/prosper\/saffron-table\/thali\?via=marco$/);
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [430, 932],
  ]) {
    await page.setViewportSize({ width, height });
    const cta = button(page, "Claim for $24");
    await expect(cta).toBeInViewport({ ratio: 1 });
    expect((await cta.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await slide.getByTestId("p1a-quiet").click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Claim for $24" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await button(page, "Pizza").click();
  await expect(button(page, "Coming soon")).toBeDisabled();
  await page.goto("/frisco/jade-lantern/dim-sum?via=marco");
  await expect(button(page, "Sold out")).toBeDisabled();
  for (const id of ["pizza", "dim-sum", "bogus", "taco&offer=biryani"])
    expect((await page.request.get("/rehearsal/@marco?offer=" + id)).status()).toBe(404);
  await page.goto("/frisco?via=unknown");
  await expect(active(page).getByTestId("p1a-action")).toBeDisabled();
  await page.goto("/frisco?via=marco");
  await expect(button(page, "Claim for $25")).toBeEnabled();
  await page.evaluate(() => localStorage.setItem("hd-food-clock-v1", String(Date.now() - 28 * 3600000)));
  await expect(button(page, "Closed")).toBeDisabled();
  await page.reload();
  await expect(button(page, "Closed")).toBeDisabled();
});

test("[#381 RD-03] [#368 RD-03] [#368 RD-02] X-7 A-8 E-1 T-34 T-63 one selected food order through QR, repeat scan and earnings", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const click = async (name: string) => {
    const target = button(page, name);
    if (info.project.use.hasTouch) await target.tap();
    else await target.click();
  };
  await page.goto(start);
  await expect(button(page, "Claim for $32")).toBeEnabled();
  await info.attach("food-feed", { body: await page.screenshot({ scale: "css" }), contentType: "image/png" });
  await click("Claim for $32");
  await expect(page).toHaveURL(/\/rehearsal\/@marco\?offer=biryani$/);
  await expect(button(page, "Add one")).toBeVisible({ timeout: 25000 });
  await expectOfficialLogo(page.getByTestId("logo-lockup"));
  await info.attach("official-checkout", { body: await page.screenshot({ scale: "css" }), contentType: "image/png" });
  await expect(page.getByText("9 left", { exact: true })).toBeVisible();
  await expect(page.getByText("Saffron Table · Prosper", { exact: true })).toBeVisible();
  await expect(page.getByText("Via @marco", { exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await click("Add one");
  await click("Claim for $64.00");
  await expect(page.getByText("2 held · 7 still available")).toBeVisible();
  await click("Simulate payment · $64.00");
  await expect(page.getByRole("img", { name: "Test pickup QR code" })).toBeVisible();
  await expectOfficialLogo(page.getByTestId("logo-lockup"));
  await expect(page.getByText("2 × Biryani Family Tray")).toBeVisible();
  const id = await page.getByText(/^Order /).innerText();
  await click("Switch to cashier");
  await expectOfficialLogo(page.getByTestId("logo-lockup"));
  await click("Scan displayed QR");
  await expect(page.getByText("Pickup confirmed")).toBeVisible();
  await click("Scan again");
  await expect(page.getByText(/Already redeemed/)).toBeVisible();
  await click("View creator earnings");
  await expectOfficialLogo(page.getByTestId("logo-lockup"));
  await expect(page.getByText("Pending reconciliation")).toBeVisible();
  await expect(page.getByText("$54.40", { exact: true })).toBeVisible();
  await click("Reconcile test payment");
  await expect(page.getByText("Payment matched · 1 pickup")).toBeVisible();
  await expect(page.locator("strong")).toHaveText("$1.50");
  await page.getByText("Back to food feed", { exact: false }).click();
  await expect(button(page, "View test order")).toBeVisible();
  await expect(active(page).getByTestId("p1a-fact")).toHaveText("7 left");
  await click("Thali");
  await expect(button(page, "Claim for $24")).toBeEnabled();
  await click("Biryani");
  await click("View test order");
  await expect(button(page, "View creator earnings")).toBeVisible({ timeout: 25000 });
  await click("View creator earnings");
  await expect(page.getByText(id)).toBeVisible();
  await expect(page.getByText("Payable")).toBeVisible();
});
