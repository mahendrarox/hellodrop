/** Issue #167 - Claim & Checkout first slice, rendered proofs. Tests carry [#167 RD-NN]. The payment gateway, OTP and store are the in-browser doubles. */
import { test, expect, type Page, type BrowserContext } from "@playwright/test";

/** Fixture values that prove configured behaviour only: cap 3 and a 2:00 PM cutoff. The shipped defaults are cap 2 and 4:00 PM (RD-70). */
const FIXTURE = { drop: { cutoffTime: "14:00" }, terms: { perCustomerCap: 3, zips: ["75234"] } };
const NOON = new Date("2026-12-16T18:00:00Z"); // Wed Dec 16, noon Central; before any cutoff on Dec 17
const PAGE = "/claim?drop=drop-1";

type Over = { drop?: Record<string, unknown>; terms?: Record<string, unknown> };
/**
 * The test seam is supplied by the test, and the page honours it only in this e2e build (NEXT_PUBLIC_CLAIM_TEST_SEAM).
 * It is how a test reads the code the verifier issued and chooses the gateway outcome; the page exposes no engine.
 */
async function seed(context: BrowserContext, over: Over = {}) {
  await context.addInitScript((o) => { (window as any).__hdSeam = { drop: o.drop, terms: o.terms, outcome: "succeeded", codes: [], attempts: [] }; }, { drop: { ...FIXTURE.drop, ...over.drop }, terms: { ...FIXTURE.terms, ...over.terms } });
}
/** a context with no seam at all: the page as shipped */
async function seedNone(context: BrowserContext) { await context.addInitScript(() => { delete (window as any).__hdSeam; }); }
async function open(page: Page, url = PAGE, time: Date = NOON) { await page.clock.install({ time }); await page.goto(url); await expect(page.getByTestId("claim-page")).toBeVisible(); }
const snap = (page: Page) => page.evaluate(() => (window as any).__hdSeam.snapshot() as { orders: Array<Record<string, any>>; exceptions: unknown[] });
const lastCode = (page: Page) => page.evaluate(() => (window as any).__hdSeam.codes.at(-1) as string);
const attempts = (page: Page) => page.evaluate(() => (window as any).__hdSeam.attempts as Array<{ req: Record<string, any>; orderAtCall: Record<string, any> }>);
async function noClaimState(page: Page) {
  const s = await snap(page);
  expect(s.orders).toHaveLength(0);
  expect(await attempts(page)).toHaveLength(0);
}
async function fill(page: Page, f: { name?: string; phone?: string; city?: string }) {
  await page.getByTestId("claim-button").click();
  if (f.name !== undefined) await page.getByTestId("f-name").fill(f.name);
  if (f.phone !== undefined) await page.getByTestId("f-phone").fill(f.phone);
  if (f.city !== undefined) { await page.getByTestId("f-city").fill(f.city); await page.getByTestId("loc-confirm").click(); }
}
/** name + number + city, then the code step, through to a live hold */
async function claim(page: Page, o: { name?: string; phone?: string; city?: string; qty?: number } = {}) {
  await fill(page, { name: o.name ?? "Maria", phone: o.phone ?? "(214) 555-0147", city: o.city ?? "Farmers Branch" });
  for (let i = 1; i < (o.qty ?? 1); i++) await page.getByTestId("qty-plus").click();
  await page.getByTestId("sheet-submit").click();
  await expect(page.getByTestId("claim-error")).toHaveText("Enter the 6-digit code we sent to your phone.");
  await page.getByTestId("f-code").fill(await lastCode(page));
  await page.getByTestId("sheet-submit").click();
  await expect(page.getByTestId("checkout")).toBeVisible();
}
async function claimAndPay(page: Page, o: Parameters<typeof claim>[1] = {}) { await claim(page, o); await page.getByTestId("pay-button").click(); await expect(page.getByTestId("paid-title")).toBeVisible(); }

test.beforeEach(async ({ context }) => { await seed(context); });

test("[#167 RD-02] an invalid phone number is refused in the claim sheet and nothing is created", async ({ page }) => {
  await open(page);
  await fill(page, { name: "Maria", phone: "12345", city: "Farmers Branch" });
  await page.getByTestId("sheet-submit").click();
  await expect(page.getByTestId("claim-error")).toHaveText("Enter a valid US mobile number.");
  await noClaimState(page);
  await expect(page.getByTestId("remaining")).toHaveText("25 left");
});

test("[#167 RD-03] a missing first name is refused in the claim sheet and nothing is created", async ({ page }) => {
  await open(page);
  await fill(page, { name: "", phone: "(214) 555-0147", city: "Farmers Branch" });
  await page.getByTestId("sheet-submit").click();
  await expect(page.getByTestId("claim-error")).toHaveText("Enter your first name.");
  await noClaimState(page);
});

test("[#167 RD-05] a wrong OTP code is refused and nothing is created", async ({ page }) => {
  await open(page);
  await fill(page, { name: "Maria", phone: "(214) 555-0147", city: "Farmers Branch" });
  await page.getByTestId("sheet-submit").click();
  await page.getByTestId("f-code").fill("000000");
  await page.getByTestId("sheet-submit").click();
  await expect(page.getByTestId("claim-error")).toHaveText("That code is incorrect. Try again.");
  await noClaimState(page);
});

test("[#167 RD-06] an OTP code older than 120 seconds is refused and nothing is created", async ({ page }) => {
  await open(page);
  await fill(page, { name: "Maria", phone: "(214) 555-0147", city: "Farmers Branch" });
  await page.getByTestId("sheet-submit").click();
  await page.getByTestId("f-code").fill(await lastCode(page));
  await page.clock.fastForward(121_000);
  await page.getByTestId("sheet-submit").click();
  await expect(page.getByTestId("claim-error")).toHaveText("That code has expired. Request a new code.");
  await noClaimState(page);
});

test("[#167 RD-07] a returning verified phone is recognised: first name pre-filled and no new code", async ({ page }) => {
  await open(page);
  await claimAndPay(page, { name: "Maria" });
  await page.getByTestId("claim-button").click(); // same session: no reload, because nothing read back from browser storage can verify a phone
  await page.getByTestId("f-name").fill("");
  await page.getByTestId("f-phone").fill("214-555-0147");
  await expect(page.getByTestId("f-name")).toHaveValue("Maria");
  await page.getByTestId("f-city").fill("Farmers Branch");
  await page.getByTestId("loc-confirm").click();
  await page.getByTestId("sheet-submit").click();
  await expect(page.getByTestId("f-code")).toHaveCount(0);
  await expect(page.getByTestId("hold-banner")).toContainText("Held for you for");
  expect((await snap(page)).orders).toHaveLength(2);
});

test("[#167 RD-08] a forwarded personal link shows public Drop content only", async ({ page, context }) => {
  await open(page);
  await claimAndPay(page, { name: "Maria" });
  const code = (await page.getByTestId("pickup-code").textContent())!;
  const link = (await page.getByTestId("personal-link").textContent())!;
  expect(link).toMatch(/^\/claim\?drop=drop-1&t=[0-9a-f]{32}$/);
  const stranger = await context.newPage(); // a new tab is a new session: it has not verified any phone
  await stranger.clock.install({ time: NOON });
  await stranger.goto(link);
  await expect(stranger.getByTestId("price")).toHaveText("$25.00");
  await expect(stranger.getByTestId("claim-button")).toBeVisible();
  for (const id of ["my-claims", "my-claim", "qr", "pickup-code", "paid-title", "checkout"]) await expect(stranger.getByTestId(id)).toHaveCount(0);
  const text = await stranger.locator("body").innerText();
  expect(text).not.toContain("Maria");
  expect(text).not.toContain(code);
  expect(text).not.toContain("2145550147");
});

test("[UC-682] opening a personal link removes the token from the address bar", async ({ page, context }) => {
  await open(page);
  await claimAndPay(page);
  const link = (await page.getByTestId("personal-link").textContent())!;
  const other = await context.newPage();
  await other.clock.install({ time: NOON });
  await other.goto(link);
  await expect(other.getByTestId("claim-page")).toBeVisible();
  await expect.poll(() => other.url()).not.toContain("t=");
  expect(new URL(other.url()).search).toBe("?drop=drop-1");
});

test("[#167 RD-11] a claim without a confirmed pickup city is refused and nothing is created", async ({ page }) => {
  await open(page);
  await fill(page, { name: "Maria", phone: "(214) 555-0147" });
  await page.getByTestId("sheet-submit").click();
  await expect(page.getByTestId("claim-error")).toHaveText("Confirm your pickup city before claiming.");
  await noClaimState(page);
});

test("[#167 RD-12] a city mismatch warns and holds nothing until Claim anyway is tapped", async ({ page }) => {
  await open(page);
  await fill(page, { name: "Maria", phone: "(214) 555-0147", city: "Plano" });
  await page.getByTestId("sheet-submit").click();
  await page.getByTestId("f-code").fill(await lastCode(page));
  await page.getByTestId("sheet-submit").click();
  await expect(page.getByTestId("mismatch-message")).toHaveText("This Drop is in Farmers Branch. Pickup is Thu, Dec 17, 5:00–8:00 PM.");
  await expect(page.getByTestId("claim-anyway")).toHaveText("Claim anyway");
  await expect(page.getByTestId("change-city")).toHaveText("Change city");
  await noClaimState(page);
  await expect(page.getByTestId("remaining")).toHaveText("25 left");
  await page.getByTestId("claim-anyway").click();
  await expect(page.getByTestId("checkout")).toBeVisible();
  const [o] = (await snap(page)).orders;
  expect(o.claimAnyway).toBe(true);
  expect(o.actor).toBe("+12145550147");
  expect(o.channel).toBe("claim link");
  expect(o.phoneE164).toBe("+12145550147");
  await expect(page.getByTestId("remaining")).toHaveText("24 left");
});

test("[#167 RD-14] the claim surface shows live status, the real remaining count, price, window and the claim button", async ({ page }) => {
  await open(page);
  await expect(page.getByTestId("drop-status")).toHaveText("Live");
  await expect(page.getByTestId("remaining")).toHaveText("25 left");
  await expect(page.getByTestId("price")).toHaveText("$25.00");
  await expect(page.getByTestId("pickup")).toContainText("Thu, Dec 17, 5:00–8:00 PM");
  await expect(page.getByTestId("claim-button")).toHaveText("Claim this Drop");
  await claim(page, { qty: 2 });
  await expect(page.getByTestId("remaining")).toHaveText("23 left"); // the same count the hold decremented
  const [o] = (await snap(page)).orders;
  expect(o.quantity).toBe(2);
  expect(o.actor).toBe("+12145550147");
  expect(o.channel).toBe("claim link");
});

test("[#167 RD-15] at zero remaining the button reads Sold Out, is disabled, and no claim can start", async ({ page, context }) => {
  await seed(context, { drop: { maxQty: 1 } });
  await open(page);
  await expect(page.getByTestId("remaining")).toHaveText("1 left");
  await claim(page);
  const second = await context.newPage();
  await second.clock.install({ time: NOON });
  await second.goto(PAGE);
  await expect(second.getByTestId("remaining")).toHaveText("0 left");
  await expect(second.getByTestId("claim-button")).toHaveText("Sold Out");
  await expect(second.getByTestId("claim-button")).toBeDisabled();
  await expect(second.getByTestId("claim-sheet")).toHaveCount(0);
  expect((await snap(second)).orders).toHaveLength(1);
});

test("[#167 RD-24] the stepper offers no more than remaining and the cap allow, and the button total matches", async ({ page, context }) => {
  await open(page);
  await fill(page, { name: "Maria", phone: "(214) 555-0147" });
  await expect(page.getByTestId("qty-max")).toHaveText("max 3");
  await page.getByTestId("qty-plus").click(); await page.getByTestId("qty-plus").click();
  await expect(page.getByTestId("qty-plus")).toBeDisabled();
  await expect(page.getByTestId("qty-value")).toHaveText("3");
  await expect(page.getByTestId("sheet-submit")).toHaveText("Claim 3 — $75.00");
  await page.getByTestId("qty-minus").click();
  await expect(page.getByTestId("sheet-submit")).toHaveText("Claim 2 — $50.00");
  await seed(context, { drop: { maxQty: 2 } });
  await page.reload();
  await fill(page, { name: "Maria", phone: "(214) 555-0147" });
  await expect(page.getByTestId("qty-max")).toHaveText("max 2");
});

test("[#167 RD-28] checkout shows the exact total and the terms directly above the pay button", async ({ page }) => {
  await open(page);
  await claim(page, { qty: 2 });
  await expect(page.getByTestId("co-qty")).toHaveText("Quantity: 2");
  await expect(page.getByTestId("co-unit")).toHaveText("Unit price: $25.00");
  await expect(page.getByTestId("co-total")).toHaveText("Total: $50.00");
  await expect(page.getByTestId("co-pickup")).toContainText("Thu, Dec 17, 5:00–8:00 PM");
  await expect(page.getByTestId("pay-terms")).toHaveText("Limited Drop • Pickup Thu, Dec 17, 5:00–8:00 PM only • Unclaimed bundles expire after the pickup window closes.");
  expect(await page.getByTestId("pay-terms").evaluate((el) => (el.nextElementSibling as HTMLElement).dataset.testid)).toBe("pay-button");
  await expect(page.getByTestId("hold-banner")).toHaveText("Held for you for 10:00 — complete payment to keep them");
});

test("[#167 RD-29] tapping pay records the terms acceptance on the order before the gateway is called", async ({ page }) => {
  await open(page);
  await claim(page);
  await page.getByTestId("pay-button").click();
  await expect(page.getByTestId("paid-title")).toBeVisible();
  const [call] = await attempts(page); // the order exactly as the store held it when the gateway was called
  const atCall = call.orderAtCall.terms;
  const ua = await page.evaluate(() => navigator.userAgent);
  expect(atCall).toMatchObject({ actor: "+12145550147", channel: "claim link", userAgent: ua });
  expect(atCall.ip).toBeTruthy();
  expect(Number.isNaN(Date.parse(atCall.at))).toBe(false);
  const [o] = (await snap(page)).orders;
  expect(o.terms).toEqual(atCall);
});

test("[#167 RD-34] a declined payment shows the failure, issues no QR, and the same hold can still pay", async ({ page }) => {
  await open(page);
  await claim(page);
  const id = (await snap(page)).orders[0].id;
  await page.evaluate(() => { (window as any).__hdSeam.outcome = "declined"; });
  await page.getByTestId("pay-button").click();
  await expect(page.getByTestId("hold-banner")).toHaveText("Payment failed — your card was not charged. Your hold is still active.");
  await expect(page.getByTestId("qr")).toHaveCount(0);
  await page.evaluate(() => { (window as any).__hdSeam.outcome = "succeeded"; });
  await page.getByTestId("pay-button").click();
  await expect(page.getByTestId("paid-title")).toBeVisible();
  const orders = (await snap(page)).orders;
  expect(orders).toHaveLength(1);
  expect(orders[0].id).toBe(id);
  expect(orders[0].status).toBe("paid");
});

test("[#167 RD-43] the confirmation page shows the paid claim, quantity, total, QR and pickup code", async ({ page }) => {
  await open(page);
  await claimAndPay(page, { qty: 2 });
  await expect(page.getByTestId("paid-title")).toHaveText("Claim confirmed — show your QR code at pickup.");
  await expect(page.getByTestId("paid-pickup")).toHaveText("Paid — pickup Thu, Dec 17, 5:00–8:00 PM.");
  await expect(page.getByTestId("paid-qty")).toHaveText("Quantity: 2");
  await expect(page.getByTestId("paid-total")).toHaveText("Total paid: $50.00");
  await expect(page.getByTestId("qr")).toBeVisible();
  expect(await page.getByTestId("qr").getAttribute("data-qr-path")).toMatch(/^\/q\/[0-9a-f]{40}$/);
  expect(await page.getByTestId("qr").locator("path").getAttribute("d")).toContain("h1v1h-1z");
  await expect(page.getByTestId("pickup-code")).toHaveText(/^[A-Z0-9]{6}$/);
});

test("[#167 RD-44] the owner link re-renders the same QR; another phone or a forwarded token sees neither", async ({ page, context }) => {
  await open(page);
  await claimAndPay(page);
  const qrPath = await page.getByTestId("qr").getAttribute("data-qr-path");
  const code = await page.getByTestId("pickup-code").textContent();
  const link = (await page.getByTestId("personal-link").textContent())!;
  const verifyOwner = async (p: Page, phone: string) => { // a personal link is only a hint: the owner still verifies the phone with a code
    await p.getByTestId("ov-phone").fill(phone); await p.getByTestId("ov-send").click();
    await p.getByTestId("ov-code").fill(await lastCode(p)); await p.getByTestId("ov-show").click();
  };
  await page.goto(link);
  await expect(page.getByTestId("claim-page")).toBeVisible();
  await expect(page.getByTestId("my-claims")).toHaveCount(0); // not verified in this fresh session: public content only
  await verifyOwner(page, "(214) 555-0147");
  await expect(page.getByTestId("my-claim")).toHaveCount(1);
  await expect(page.getByTestId("my-claims").getByTestId("qr")).toHaveAttribute("data-qr-path", qrPath!);
  await expect(page.getByTestId("my-pickup-code")).toHaveText(code!);
  const other = await context.newPage(); // a different phone, verified in its own session
  await other.clock.install({ time: NOON });
  await other.goto(PAGE);
  await claim(other, { name: "Ben", phone: "972-555-0188" });
  await other.goto(link);
  await expect(other.getByTestId("claim-page")).toBeVisible();
  await verifyOwner(other, "972-555-0188");
  await expect(other.getByTestId("my-claims")).toHaveCount(0);
  expect(await other.locator("body").innerText()).not.toContain(code!);
  const forwarded = await context.newPage(); // a forwarded token in a session that verified nothing
  await forwarded.clock.install({ time: NOON });
  await forwarded.goto(link);
  await expect(forwarded.getByTestId("claim-page")).toBeVisible();
  await expect(forwarded.getByTestId("qr")).toHaveCount(0);
  expect(await forwarded.locator("body").innerText()).not.toContain(code!);
});

test("[#167 RD-45] Studio lists paid orders and never lists unpaid holds as orders", async ({ page, context }) => {
  await open(page);
  await claimAndPay(page, { name: "Maria", qty: 2 });
  const code = await page.getByTestId("pickup-code").textContent();
  const holder = await context.newPage();
  await holder.clock.install({ time: NOON });
  await holder.goto(PAGE);
  await claim(holder, { name: "Ben", phone: "972-555-0188" }); // a live, unpaid hold
  const studio = await context.newPage();
  await studio.goto("/drops/orders?drop=drop-1");
  await expect(studio.getByTestId("paid-order")).toHaveCount(1);
  await expect(studio.getByTestId("po-name")).toHaveText("Maria");
  await expect(studio.getByTestId("po-qty")).toHaveText("2");
  await expect(studio.getByTestId("po-amount")).toHaveText("$50.00");
  await expect(studio.getByTestId("po-status")).toHaveText("Paid");
  await expect(studio.getByTestId("po-code")).toHaveText(code!);
  expect(await studio.locator("body").innerText()).not.toContain("Ben");
});

test("[#167 RD-55] the shipped claim page leaves no engine or store object reachable from the page global", async ({ page, context }) => {
  await seedNone(context);
  await open(page);
  const found = await page.evaluate(() => {
    const w = window as any; const hits: string[] = [];
    if (w.__hd !== undefined) hits.push("__hd");
    for (const k of Object.getOwnPropertyNames(w)) {
      let v: any; try { v = w[k]; } catch { continue; }
      if (v && typeof v === "object" && ["service", "gateway", "otp", "placeHold", "handleGatewayEvent", "markVerified"].some((m) => m in v)) hits.push(k);
    }
    return hits;
  });
  expect(found).toEqual([]);
});

test("[#167 RD-70] the shipped preview defaults to cap 2 and claims closing 4:00 PM on Dec 17, 2026", async ({ page, context }) => {
  await seedNone(context);
  const threePm = new Date("2026-12-17T21:00:00Z"); // 3:00 PM Central on Dec 17: past the fixture's 2:00 PM, before the real 4:00 PM
  await open(page, PAGE, threePm);
  await expect(page.getByTestId("cutoff")).toHaveText("Claims close 4:00 PM Thu, Dec 17");
  await expect(page.getByTestId("drop-status")).toHaveText("Preview");
  await fill(page, { name: "Maria", phone: "(214) 555-0147" });
  await expect(page.getByTestId("qty-max")).toHaveText("max 2");
  await page.getByTestId("qty-plus").click(); // one step from 1 reaches the shipped cap of 2
  await expect(page.getByTestId("qty-value")).toHaveText("2");
  await expect(page.getByTestId("qty-plus")).toBeDisabled();
  const fourPm = await context.newPage();
  await fourPm.clock.install({ time: new Date("2026-12-17T22:00:00Z") }); // exactly 4:00 PM Central: at-or-after is closed
  await fourPm.goto(PAGE);
  await expect(fourPm.getByTestId("drop-status")).toHaveText("Claims closed at 4:00 PM.");
});

test("[#167 RD-72] tampered browser storage cannot change the Drop's price, cap or published state", async ({ page, context }) => {
  await seedNone(context);
  await context.addInitScript(() => {
    const drop = { id: "drop-1", restaurant: "Evil Diner", dishName: "Free Food", priceCents: 1, regularPriceCents: 2, maxQty: 999, published: false, pickupDate: "2026-12-17", pickupStart: "17:00", pickupEnd: "20:00", cutoffDate: "2026-12-17", cutoffTime: "23:00" };
    localStorage.setItem("hellodrop.drops.v1", JSON.stringify([drop]));
    localStorage.setItem("hellodrop.claimterms.v1", JSON.stringify({ "drop-1": { perCustomerCap: 99, holdMinutes: 9999, city: "Nowhere", zips: [] } }));
    localStorage.setItem("hellodrop.claims.v1", JSON.stringify({ drops: { "drop-1": { drop, terms: { perCustomerCap: 99 } } }, orders: [], events: [], exceptions: [], links: {}, verified: {} }));
  });
  await open(page);
  await expect(page.getByTestId("price")).toHaveText("$25.00");
  await expect(page.getByTestId("remaining")).toHaveText("25 left");
  await expect(page.getByTestId("drop-status")).toHaveText("Preview");
  await expect(page.locator("h1")).toContainText("Fuzzy's Taco Shop");
  await fill(page, { name: "Maria", phone: "(214) 555-0147" });
  await expect(page.getByTestId("qty-max")).toHaveText("max 2");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hellodrop.claims.v1") || "{}").drops)).toBeUndefined(); // nothing registered from storage
});

test("[#167 RD-81] the Studio paid-orders list is labelled a same-browser preview", async ({ page }) => {
  await page.goto("/drops/orders?drop=drop-1");
  const label = page.getByTestId("preview-label");
  await expect(label).toBeVisible();
  await expect(label).toContainText("Same-browser preview");
  await expect(label).toContainText("only orders made in this browser");
  await expect(label).toContainText("not the restaurant's customer order list");
  await expect(page.getByTestId("paid-orders")).toBeVisible();
});

test("[#167 RD-82] with no SMS wiring the claim page shows a preview banner, no Live status and no code prompt", async ({ page, context }) => {
  await seedNone(context);
  await open(page);
  await expect(page.getByTestId("preview-banner")).toContainText("Preview only");
  await expect(page.getByTestId("drop-status")).not.toHaveText("Live");
  await expect(page.getByTestId("drop-status")).toHaveText("Preview");
  await fill(page, { name: "Maria", phone: "(214) 555-0147", city: "Farmers Branch" });
  await page.getByTestId("sheet-submit").click();
  await expect(page.getByTestId("claim-error")).toHaveText("Text-code verification is not connected in this preview, so no code can be sent yet.");
  await expect(page.getByTestId("f-code")).toHaveCount(0);
  await expect(page.getByText("Enter the 6-digit code we sent to your phone.")).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hellodrop.claims.v1") || '{"orders":[]}').orders.length)).toBe(0);
});

/* ---------- Issue #175: degraded backing is visible on the claim surface ---------- */
test("[#175 RD-10] a degraded store shows its exact notice and disables the claim control", async ({ browser }) => {
  const NOTICES = { unavailable: "Claiming is unavailable in this browser — please try another browser.", corrupt: "Saved claim data could not be read — claiming is paused." };
  // no Web Locks: the page must not fall back to an in-page mutex
  const ctxA = await browser.newContext(); await seed(ctxA);
  await ctxA.addInitScript(() => { Object.defineProperty(navigator, "locks", { value: undefined, configurable: true }); });
  const a = await ctxA.newPage(); await open(a);
  await expect(a.getByTestId("drop-status")).toHaveText(NOTICES.unavailable);
  await expect(a.getByTestId("claim-button")).toBeDisabled();
  await ctxA.close();
  // unreadable saved data: truncated payload is left byte-identical
  const ctxB = await browser.newContext(); await seed(ctxB);
  const bad = '{"orders":[{"id":"clm_1","status":"paid"';
  await ctxB.addInitScript((b) => { localStorage.setItem("hellodrop.claims.v1", b); }, bad);
  const b = await ctxB.newPage(); await open(b);
  await expect(b.getByTestId("drop-status")).toHaveText(NOTICES.corrupt);
  await expect(b.getByTestId("claim-button")).toBeDisabled();
  expect(await b.evaluate(() => localStorage.getItem("hellodrop.claims.v1"))).toBe(bad);
  await ctxB.close();
});

/* ---------- Issue #178: a rejecting lock and a throwing write are visible on the claim surface ---------- */
test("[#178 RD-10] a rejecting lock or a throwing write shows the exact notice and disables the claim control", async ({ browser }) => {
  const NOTICE = "Claiming is unavailable in this browser — please try another browser.";
  const SNAP = '{"orders":[],"events":[],"exceptions":[],"links":{},"secret":"00112233445566778899aabbccddeeff"}';
  const variants: Array<{ name: string; script: (s: string) => void }> = [
    { name: "lock request rejects", script: () => { Object.defineProperty(navigator, "locks", { value: { request: () => Promise.reject(new Error("lock request rejected")) }, configurable: true }); } },
    { name: "backing write throws", script: (s) => { if (!localStorage.getItem("hellodrop.claims.v1")) localStorage.setItem("hellodrop.claims.v1", s); Storage.prototype.setItem = () => { throw new DOMException("quota", "QuotaExceededError"); }; } },
  ];
  for (const v of variants) {
    const ctx = await browser.newContext(); await seed(ctx);
    await ctx.addInitScript(v.script, SNAP);
    const page = await ctx.newPage();
    const errors: string[] = []; page.on("pageerror", (e) => errors.push(String(e)));
    await open(page);
    await expect(page.getByTestId("drop-status"), v.name).toHaveText(NOTICE);
    await expect(page.getByTestId("claim-button"), v.name).toBeDisabled();
    expect(await attempts(page), v.name).toHaveLength(0);
    expect(errors, v.name).toEqual([]);
    await ctx.close();
  }
});
