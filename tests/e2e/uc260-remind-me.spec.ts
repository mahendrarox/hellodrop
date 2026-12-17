/** Issue #260 - Remind me signup on the Drop page. */
import { test, expect, type Page, type APIRequestContext } from "@playwright/test";
import { reminderPhone } from "./reminder-phone";

const PATH = "/d/fuzzys-taco-shop-drop-1";
const count = async (r: APIRequestContext) => (await (await r.get("/api/reminders")).json()).count as number;
const PHONE_REFUSAL = "Enter a valid 10-digit US mobile number.";
const CONSENT_REFUSAL = "Please check the box to agree to receive Drop alert texts.";
const SCOPE = "drop:fuzzys-taco-shop-drop-1";

async function open(page: Page) {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(PATH);
  await page.getByRole("button", { name: "Remind me" }).click();
  return page.getByTestId("remind-sheet");
}

test("[#260 RD-01] Remind me renders at 390 with no overflow and opens sheet with unchecked consent", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(PATH);
  await expect(page.getByRole("button", { name: "Remind me" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Remind me" }).click();
  const sheet = page.getByTestId("remind-sheet");
  await expect(sheet.locator("input[name=consent]")).not.toBeChecked();
  await expect(sheet.locator("input[name=phone]")).toBeVisible();
  await expect(sheet.getByText(/not live yet/).first()).toBeVisible();
});

test("[#260 RD-02] valid reminder persists via API and shows confirmed state", async ({ page, request }, info) => {
  const before = await count(request);
  const sheet = await open(page);
  await sheet.locator("input[name=phone]").fill(reminderPhone(info, 0));
  await sheet.locator("input[name=consent]").check();
  await sheet.getByRole("button", { name: "Save my reminder" }).click();
  await expect(page.getByTestId("remind-confirmed")).toBeVisible();
  expect(await count(request)).toBe(before + 1);
});

test("[#260 RD-02] invalid phone or unchecked consent refused with exact notice and nothing persisted", async ({ page, request }, info) => {
  const before = await count(request);
  const sheet = await open(page);
  await sheet.locator("input[name=phone]").fill("12345");
  await sheet.locator("input[name=consent]").check();
  await sheet.getByRole("button", { name: "Save my reminder" }).click();
  await expect(page.getByTestId("remind-error")).toHaveText(PHONE_REFUSAL);
  await sheet.locator("input[name=phone]").fill(reminderPhone(info, 2));
  await sheet.locator("input[name=consent]").uncheck();
  await sheet.getByRole("button", { name: "Save my reminder" }).click();
  await expect(page.getByTestId("remind-error")).toHaveText(CONSENT_REFUSAL);
  await expect(page.getByTestId("remind-confirmed")).toHaveCount(0);
  expect(await count(request)).toBe(before);
  const r = await request.post("/api/reminders", { data: { scope: SCOPE, phone: reminderPhone(info, 3), consent: false } });
  expect(r.status()).toBe(400);
  expect(await count(request)).toBe(before);
});

test("[#260 RD-02] duplicate reminder is idempotent", async ({ request }, info) => {
  const phone = reminderPhone(info, 1);
  const before = await count(request);
  const post = () => request.post("/api/reminders", { data: { scope: SCOPE, phone, consent: true } });
  expect((await post()).ok()).toBe(true);
  expect((await post()).ok()).toBe(true);
  expect(await count(request)).toBe(before + 1);
});
