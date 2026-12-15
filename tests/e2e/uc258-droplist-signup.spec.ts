/** Issue #258 - heart Join DropList signup end-to-end. */
import { test, expect, type Page, type APIRequestContext } from "@playwright/test";

const count = async (r: APIRequestContext) => (await (await r.get("/api/droplist")).json()).count as number;
const PHONE_REFUSAL = "Enter a valid 10-digit US mobile number.";
const CONSENT_REFUSAL = "Please check the box to agree to receive Drop alert texts.";
const SCOPE = "restaurant:fuzzys-taco-shop";
const uniq = () => `(214) 555-${String(Math.floor(1000 + Math.random() * 8999))}`;

async function open(page: Page, path: string) {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(path);
  await page.getByRole("button", { name: /Join DropList/ }).click();
  return page.getByTestId("droplist-sheet");
}

for (const path of ["/", "/d/fuzzys-taco-shop-drop-1"]) {
  test(`[#258 RD-01] heart banner beneath restaurant on ${path} at 390, no overflow, sheet has unchecked consent`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(path);
    const rest = page.getByTestId("featured").locator(".hd-rest");
    const banner = page.getByTestId("droplist-join");
    await expect(banner).toBeVisible();
    const a = await rest.boundingBox(), b = await banner.boundingBox();
    expect(b!.y).toBeGreaterThan(a!.y);
    await expect(banner.locator("svg path")).toHaveCount(1);
    await expect(banner.getByText("Never miss their next Drop", { exact: true })).toHaveCount(1); // Issue #288 truthful future-Drop copy
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await banner.getByRole("button", { name: /Join DropList/ }).click();
    const sheet = page.getByTestId("droplist-sheet");
    await expect(sheet.locator("input[name=consent]")).not.toBeChecked();
    await expect(sheet.locator("input[name=phone]")).toBeVisible();
  });
}

test("[#258 RD-02] valid signup persists via API and shows On the DropList", async ({ page, request }) => {
  const before = await count(request);
  const sheet = await open(page, "/");
  await expect(page.getByRole("button", { name: /On the DropList/ })).toHaveCount(0);
  await sheet.locator("input[name=phone]").fill(uniq());
  await sheet.locator("input[name=consent]").check();
  await sheet.getByRole("button", { name: "Join DropList", exact: true }).click();
  await expect(page.getByRole("button", { name: /On the DropList/ })).toBeVisible();
  expect(await count(request)).toBe(before + 1);
});

test("[#258 RD-02] invalid phone or unchecked consent refused with exact notice and nothing persisted", async ({ page, request }) => {
  const before = await count(request);
  const sheet = await open(page, "/");
  await sheet.locator("input[name=phone]").fill("12345");
  await sheet.locator("input[name=consent]").check();
  await sheet.getByRole("button", { name: "Join DropList", exact: true }).click();
  await expect(page.getByTestId("droplist-error")).toHaveText(PHONE_REFUSAL);
  await sheet.locator("input[name=phone]").fill(uniq());
  await sheet.locator("input[name=consent]").uncheck();
  await sheet.getByRole("button", { name: "Join DropList", exact: true }).click();
  await expect(page.getByTestId("droplist-error")).toHaveText(CONSENT_REFUSAL);
  await expect(page.getByRole("button", { name: /On the DropList/ })).toHaveCount(0);
  expect(await count(request)).toBe(before);
  const r = await request.post("/api/droplist", { data: { scope: SCOPE, phone: uniq(), consent: false } });
  expect(r.status()).toBe(400);
  expect(await count(request)).toBe(before);
});

test("[#258 RD-03] duplicate signup is idempotent and opt-out removes it", async ({ page, request }) => {
  const phone = uniq();
  const before = await count(request);
  const post = () => request.post("/api/droplist", { data: { scope: SCOPE, phone, consent: true } });
  expect((await post()).ok()).toBe(true);
  expect((await post()).ok()).toBe(true);
  expect(await count(request)).toBe(before + 1);
  const del = await request.delete("/api/droplist", { data: { scope: SCOPE, phone } });
  expect(del.ok()).toBe(true);
  expect(await count(request)).toBe(before);

  const sheet = await open(page, "/");
  await sheet.locator("input[name=phone]").fill(phone);
  await sheet.locator("input[name=consent]").check();
  await sheet.getByRole("button", { name: "Join DropList", exact: true }).click();
  await page.getByRole("button", { name: /On the DropList/ }).click();
  expect(await count(request)).toBe(before + 1);
  await page.getByRole("button", { name: "Leave the DropList" }).click();
  await expect(page.getByRole("button", { name: /Join DropList/ })).toBeVisible();
  expect(await count(request)).toBe(before);
});
