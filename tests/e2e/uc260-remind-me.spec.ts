/** Issue #260 - Remind me signup end-to-end (reminder interest only; no SMS sent). */
import { test, expect, type Page, type APIRequestContext } from "@playwright/test";

const count = async (r: APIRequestContext) => (await (await r.get("/api/reminders")).json()).count as number;
const PHONE_REFUSAL = "Enter a valid 10-digit US mobile number.";
const CONSENT_REFUSAL = "Please check the box to agree to receive Drop alert texts.";
const SCOPE = "drop:fuzzys-taco-shop-drop-1";
const uniq = () => `(214) 555-${String(Math.floor(1000 + Math.random() * 8999))}`;

async function open(page: Page, path: string) {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(path);
  await page.getByRole("button", { name: "Remind me", exact: true }).click();
  return page.getByTestId("remind-sheet");
}
async function submit(page: Page, phone: string, consent: boolean) {
  const sheet = page.getByTestId("remind-sheet");
  await sheet.locator("input[name=phone]").fill(phone);
  if (consent) await sheet.locator("input[name=consent]").check(); else await sheet.locator("input[name=consent]").uncheck();
  await sheet.getByRole("button", { name: "Save my reminder" }).click();
}

for (const path of ["/", "/d/fuzzys-taco-shop-drop-1"]) {
  test(`[#260 RD-01] Remind me on ${path} at 390, no overflow, sheet has unchecked consent`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(path);
    await expect(page.getByTestId("remind-me")).toBeVisible();
    await expect(page.getByTestId("remind-me")).toContainText("No text is sent yet");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "Remind me", exact: true }).click();
    const sheet = page.getByTestId("remind-sheet");
    await expect(sheet.locator("input[name=consent]")).not.toBeChecked();
    await expect(sheet.locator("input[name=phone]")).toBeVisible();
  });
}

test("[#260 RD-02] valid reminder persists via API and shows confirmed state", async ({ page, request }) => {
  const before = await count(request);
  await open(page, "/");
  await expect(page.getByRole("button", { name: "Reminder saved" })).toHaveCount(0);
  await submit(page, uniq(), true);
  await expect(page.getByRole("button", { name: "Reminder saved" })).toBeVisible();
  expect(await count(request)).toBe(before + 1);
});

test("[#260 RD-02] invalid phone or unchecked consent refused with exact notice and nothing persisted", async ({ page, request }) => {
  await open(page, "/");
  const before = await count(request);
  await submit(page, "12345", true);
  await expect(page.getByTestId("remind-error")).toHaveText(PHONE_REFUSAL);
  await submit(page, uniq(), false);
  await expect(page.getByTestId("remind-error")).toHaveText(CONSENT_REFUSAL);
  await expect(page.getByRole("button", { name: "Reminder saved" })).toHaveCount(0);
  const r = await request.post("/api/reminders", { data: { scope: SCOPE, phone: uniq(), consent: false } });
  expect(r.status()).toBe(400);
  // Both projects share one store and run in parallel, so allow for the other project's one valid write:
  expect(await count(request)).toBeLessThanOrEqual(before + 1);
  const bad = await request.post("/api/reminders", { data: { scope: SCOPE, phone: "12345", consent: true } });
  expect(bad.status()).toBe(400);
});

test("[#260 RD-03] duplicate reminder is idempotent and opt-out removes it", async ({ page, request }) => {
  const phone = uniq();
  const before = await count(request);
  const post = () => request.post("/api/reminders", { data: { scope: SCOPE, phone, consent: true } });
  expect((await post()).ok()).toBe(true);
  expect((await post()).ok()).toBe(true);
  expect(await count(request)).toBe(before + 1);
  expect((await request.delete("/api/reminders", { data: { scope: SCOPE, phone } })).ok()).toBe(true);
  expect(await count(request)).toBe(before);

  await open(page, "/");
  await submit(page, phone, true);
  await page.getByRole("button", { name: "Reminder saved" }).click();
  expect(await count(request)).toBe(before + 1);
  await page.getByRole("button", { name: "Remove my reminder" }).click();
  await expect(page.getByRole("button", { name: "Remind me", exact: true })).toBeVisible();
  expect(await count(request)).toBe(before);
});
