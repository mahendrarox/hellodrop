/** Issue #253 - homepage mockup end to end: heart DropList, alerts, reminder, Terms/Privacy. */
import { test, expect, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const FILE = process.env.DROPLIST_STORE_FILE || join(tmpdir(), "hellodrop-droplist.json");
const db = (): { active: Record<string, any>; optedOut: Record<string, string> } =>
  existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { active: {}, optedOut: {} };
// Unique valid number per call so parallel projects never share a record.
let n = 0;
const phone = () => { const s = String(Date.now() * 10 + (n++ % 10)).slice(-7); return `(214) 5${s.slice(0, 2)}-${s.slice(2, 6)}`.replace(/\D/g, "").replace(/^(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3"); };
const e164 = (p: string) => "+1" + p.replace(/\D/g, "");
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
async function open(page: Page, width: number, path = "/") {
  await page.setViewportSize({ width, height: 900 });
  await page.clock.setFixedTime(Date.parse("2026-12-13T15:00:00Z"));
  await page.goto(path);
}
const joinBtn = (page: Page) => page.getByRole("button", { name: /Join DropList/ });

for (const w of [390, 1440]) {
  test(`[#253 RD-01] homepage structure and copy at ${w} with no overflow`, async ({ page }) => {
    await open(page, w);
    await expect(page.getByRole("link", { name: "Release calendar" })).toBeVisible();
    await expect(page.locator(".hd-eyebrow")).toHaveText("North Texas");
    await expect(page.getByTestId("hero-title")).toContainText("Gone fast.");
    const card = page.getByTestId("featured");
    await expect(card).toContainText("Fuzzy's Taco Shop");
    await expect(card).toContainText("Farmers Branch, TX");
    await expect(card).toContainText("Regular Taco Family Meal");
    await expect(card).toContainText("Serves 4–6 · 25 meals total");
    await expect(card).toContainText("Thu, Dec 17 · 5–8 PM pickup");
    await expect(card.getByTestId("meal-price")).toHaveText("$25");
    await expect(card.locator(".hd-dl")).toHaveCount(1);
    await expect(card.getByRole("button", { name: /Join DropList/ })).toBeVisible();
    const rest = (await card.locator(".hd-rest").boundingBox())!, dl = (await card.locator(".hd-dl").boundingBox())!;
    expect(dl.y).toBeGreaterThan(rest.y); // banner beneath the restaurant
    await expect(card.getByTestId("reminder-cta")).toBeVisible();
    await expect(page.getByTestId("alerts-panel").getByRole("heading", { name: "Never miss a Drop" })).toBeVisible();
    await expect(page.getByTestId("hero-title")).not.toContainText("First Access");
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
}

test("[#253 RD-02] heart Join DropList: unchecked consent required, persists, confirmed only after success, opt-out removes", async ({ page }) => {
  await open(page, 390);
  await joinBtn(page).click();
  const sheet = page.getByTestId("sheet-droplist");
  await expect(sheet.getByRole("checkbox")).not.toBeChecked();
  const p = phone();
  await sheet.getByLabel("Mobile number").fill(p);
  await sheet.getByRole("button", { name: "Join DropList", exact: true }).click(); // no consent
  await expect(sheet.getByTestId("signup-message")).toHaveText("Please check the box to agree before continuing.");
  expect(db().active["droplist|" + e164(p)]).toBeUndefined();
  await expect(page.getByTestId("featured").getByRole("button", { name: /On the DropList/ })).toHaveCount(0);
  await sheet.getByRole("checkbox").check();
  await sheet.getByRole("button", { name: "Join DropList", exact: true }).click();
  await expect(sheet.getByTestId("state-droplist")).toHaveText("On the DropList");
  const rec = db().active["droplist|" + e164(p)];
  expect(rec.kind).toBe("droplist");
  expect(rec.consentText).toContain("future Drops");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("button", { name: /On the DropList/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: /On the DropList/ })).toBeVisible();
  await page.getByRole("button", { name: /On the DropList/ }).click();
  await page.getByTestId("sheet-droplist").getByRole("button", { name: "Opt out" }).click();
  await expect(page.getByTestId("sheet-droplist").getByTestId("signup-message")).toContainText("opted out");
  expect(db().active["droplist|" + e164(p)]).toBeUndefined();
  expect(db().optedOut["droplist|" + e164(p)]).toBeTruthy();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(joinBtn(page)).toBeVisible();
});

test("[#253 RD-02] a failed save never shows the confirmed state", async ({ page }) => {
  await open(page, 390);
  await page.route("**/api/droplist", (r) => r.fulfill({ status: 500, json: { ok: false, error: "We couldn't save that. Please try again." } }));
  await joinBtn(page).click();
  const sheet = page.getByTestId("sheet-droplist");
  await sheet.getByLabel("Mobile number").fill(phone());
  await sheet.getByRole("checkbox").check();
  await sheet.getByRole("button", { name: "Join DropList", exact: true }).click();
  await expect(sheet.getByTestId("signup-message")).toHaveText("We couldn't save that. Please try again.");
  await expect(sheet.getByTestId("state-droplist")).toHaveCount(0);
});

test("[#253 RD-03] reminder and alerts persist distinct scopes, area change and opt-out work", async ({ page }) => {
  await open(page, 1440);
  const p = phone();
  await page.getByTestId("reminder-cta").click();
  const sheet = page.getByTestId("sheet-reminder");
  await expect(sheet.getByRole("checkbox")).not.toBeChecked();
  await sheet.getByLabel("Mobile number").fill(p);
  await sheet.getByRole("checkbox").check();
  await sheet.getByRole("button", { name: "Remind me", exact: true }).click();
  await expect(sheet.getByTestId("state-reminder")).toHaveText("Reminder set");
  expect(db().active["reminder|" + e164(p)].scope).toBe("drop:fuzzys-taco-shop-drop-1");
  await sheet.getByRole("button", { name: "Close" }).click();

  const panel = page.getByTestId("alerts-panel");
  await expect(panel.getByRole("checkbox")).not.toBeChecked();
  await panel.locator("select[name=area]").selectOption("Plano");
  await panel.getByLabel("Mobile number").fill(p);
  await panel.getByRole("checkbox").check();
  await panel.getByRole("button", { name: "Get alerts" }).click();
  await expect(panel.getByTestId("state-alerts")).toHaveText("Alerts on — Plano");
  expect(db().active["alerts|" + e164(p)].scope).toBe("area:Plano");
  expect(db().active["reminder|" + e164(p)].scope).not.toBe(db().active["alerts|" + e164(p)].scope);

  await panel.locator("select[name=area]").selectOption("Frisco");
  await panel.getByLabel("Mobile number").fill(p);
  await panel.getByRole("checkbox").check();
  await panel.getByRole("button", { name: "Update" }).click();
  await expect(panel.getByTestId("state-alerts")).toHaveText("Alerts on — Frisco");
  expect(db().active["alerts|" + e164(p)].scope).toBe("area:Frisco");

  await panel.getByRole("button", { name: "Stop alerts" }).click();
  await expect(panel.getByTestId("state-alerts")).toHaveCount(0);
  expect(db().active["alerts|" + e164(p)]).toBeUndefined();
  expect(db().active["reminder|" + e164(p)]).toBeDefined(); // distinct consent untouched
  await page.getByTestId("reminder-cta").click();
  await page.getByTestId("sheet-reminder").getByRole("button", { name: "Opt out" }).click();
  await expect.poll(() => db().active["reminder|" + e164(p)]).toBeUndefined();
});

test("[#253 RD-03] invalid phone refused with exact notice and nothing persisted", async ({ page }) => {
  await open(page, 390);
  const panel = page.getByTestId("alerts-panel");
  for (const bad of ["12345", "abc", "(123) 456-7890", ""]) {
    await panel.getByLabel("Mobile number").fill(bad);
    await panel.getByRole("checkbox").check();
    await panel.getByRole("button", { name: "Get alerts" }).click();
    await expect(panel.getByTestId("signup-message")).toHaveText("Enter a valid 10-digit US mobile number.");
    await expect(panel.getByTestId("state-alerts")).toHaveCount(0);
  }
  const res = await page.request.post("/api/droplist", { data: { action: "join", kind: "reminder", phone: "555", consent: true } });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toBe("Enter a valid 10-digit US mobile number.");
  const keys = Object.keys(db().active).join(" ");
  for (const bad of ["+112345", "+11234567890", "+1555"]) expect(keys).not.toContain(bad);
});

test("[#253 RD-04] Terms and Privacy pages exist and are linked from alerts panel and footer", async ({ page }) => {
  await open(page, 390);
  for (const [name, href] of [["Terms", "/terms"], ["Privacy Policy", "/privacy"]]) {
    await expect(page.getByTestId("alerts-panel").getByRole("link", { name })).toHaveAttribute("href", href);
  }
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
  for (const [path, h] of [["/terms", "Terms"], ["/privacy", "Privacy Policy"]]) {
    const res = await page.goto(path);
    expect(res!.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(h);
  }
});

test("[#253 RD-05] media play/pause, mute and share work; card routes to the Drop page", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  await open(page, 390);
  const play = page.getByTestId("media-play"), mute = page.getByTestId("media-mute");
  await expect(play).toHaveAttribute("aria-pressed", "false");
  await play.click();
  await expect(play).toHaveAttribute("aria-pressed", "true");
  await expect(play).toHaveText("Pause");
  await expect.poll(() => page.getByTestId("media-progress").evaluate((e: HTMLProgressElement) => e.value), { timeout: 5000 }).toBeGreaterThan(0);
  await play.click();
  await expect(play).toHaveAttribute("aria-pressed", "false");
  await expect(mute).toHaveText("Unmute");
  await mute.click();
  await expect(mute).toHaveText("Mute");
  await page.evaluate(() => { (navigator as any).share = undefined; });
  await page.getByTestId("media-share").click();
  await expect(page.getByTestId("media-share-status")).not.toBeEmpty();
  await expect(page.getByTestId("media-area")).toContainText("Placeholder preview");
  await expect(page.locator("img, video")).toHaveCount(0);
  await page.getByTestId("featured").getByRole("link", { name: "Regular Taco Family Meal" }).click();
  await expect(page).toHaveURL(/\/d\/fuzzys-taco-shop-drop-1$/);
});

test("[#253 RD-06] Drop page shows accurate details, Opening soon, heart signup and reminder", async ({ page }) => {
  await open(page, 390, "/d/fuzzys-taco-shop-drop-1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Regular Taco Family Meal");
  const card = page.getByTestId("featured");
  await expect(card).toContainText("13881 Midway Rd Ste 105, Farmers Branch");
  await expect(card).toContainText("Thu, Dec 17 · 5–8 PM pickup");
  await expect(card.getByTestId("meal-price")).toHaveText("$25");
  await expect(card.getByRole("button", { name: "Opening soon", exact: true })).toBeDisabled();
  const p = phone();
  await joinBtn(page).click();
  const sheet = page.getByTestId("sheet-droplist");
  await sheet.getByLabel("Mobile number").fill(p);
  await sheet.getByRole("checkbox").check();
  await sheet.getByRole("button", { name: "Join DropList", exact: true }).click();
  await expect(sheet.getByTestId("state-droplist")).toHaveText("On the DropList");
  expect(db().active["droplist|" + e164(p)]).toBeDefined();
  await sheet.getByRole("button", { name: "Opt out" }).click();
  await sheet.getByRole("button", { name: "Close" }).click();
  await page.getByTestId("reminder-cta").click();
  const r = page.getByTestId("sheet-reminder");
  await r.getByLabel("Mobile number").fill(p);
  await r.getByRole("checkbox").check();
  await r.getByRole("button", { name: "Remind me", exact: true }).click();
  await expect(r.getByTestId("state-reminder")).toHaveText("Reminder set");
  expect(db().active["reminder|" + e164(p)].scope).toBe("drop:fuzzys-taco-shop-drop-1");
  await r.getByRole("button", { name: "Opt out" }).click();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
