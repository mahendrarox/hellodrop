/** Issue #75 - Drop create form (UC-011-013, UC-020, UC-205, UC-206). Tests carry [#75 RD-NN]. */
import { test, expect, type Page } from "@playwright/test";
import { phoneConfirm, submitDraft } from "./phone-confirm";
import { offerFingerprint } from "../../lib/drops/gates";

async function fill(page: Page, serves = "4") {
  await page.getByTestId("f-restaurant").fill("Spice House");
  await page.getByTestId("f-dish").fill("Biryani Feast");
  await page.getByTestId("f-description").fill("Family biryani");
  await page.getByTestId("f-portion").fill("2 lb rice, 1 lb curry");
  await page.getByTestId("f-serves").selectOption(serves);
  await fillMoney(page);
}
async function fillMoney(page: Page) {
  await page.getByTestId("f-price").fill("24.00");
  await page.getByTestId("f-regular").fill("30.00");
  await page.getByTestId("f-qty").fill("20");
}

test.beforeEach(async ({ page }) => {
  await page.goto("/studio/drops");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test("[#75 RD-01] [#75 RD-05] saving creates an unpublished draft", async ({ page }) => {
  await fill(page);
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await expect(page.getByTestId("drop-card")).toContainText("Unpublished draft");
});

test("[#75 RD-02] cannot save without dish, description, portion", async ({ page }) => {
  await page.getByTestId("f-restaurant").fill("Spice House");
  await page.getByTestId("f-serves").selectOption("2");
  await fillMoney(page);
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(0);
  await expect(page.getByTestId("form-error")).toHaveCount(3);
});

test("[#75 RD-03] only Bundle with serves 2,3,4,5,6+ is offered", async ({ page }) => {
  await expect(page.getByTestId("f-type").locator("option")).toHaveText(["Bundle"]);
  await expect(page.getByTestId("f-serves").locator("option")).toHaveText(["Choose…", "2", "3", "4", "5", "6+"]);
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(0);
});

test("[#75 RD-04] serving shows on card, review, customer page and hero pill; no BUNDLE badge", async ({ page }) => {
  await fill(page, "6+");
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("card-serving")).toHaveText("Bundle · Serves 6+");
  await expect(page.getByTestId("drop-card").getByTestId("serves-pill")).toHaveText("Bundle · Serves 6+");
  await expect(page.getByTestId("review-serving")).toHaveText("Bundle · Serves 6+");
  await expect(page.getByText("BUNDLE", { exact: true })).toHaveCount(0);
  await page.getByTestId("open-customer").click();
  await expect(page.getByTestId("customer-serving")).toHaveText("Bundle · Serves 6+");
  await expect(page.getByTestId("serves-pill")).toHaveText("Bundle · Serves 6+");
});

test("[#75 RD-05] changing portion or serves after confirmation voids it", async ({ page }) => {
  await fill(page);
  await page.getByTestId("save-draft").click();
  await phoneConfirm(page);
  await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
  await page.getByTestId("e-serves").selectOption("5");
  await expect(page.getByTestId("confirmation-state")).toContainText("voided");
  await phoneConfirm(page);
  await page.getByTestId("e-portion").fill("3 lb");
  await expect(page.getByTestId("confirmation-state")).toContainText("voided");
});

test("[#75 RD-06] the Drop record is pickup at launch", async ({ page }) => {
  await fill(page);
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("review-fulfillment")).toHaveText("Fulfillment: pickup");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hellodrop.drops.v1")!)[0].fulfillment_mode)).toBe("pickup");
});

test("[#77 RD-01] clearing the portion cannot persist or confirm; reload keeps saved portion", async ({ page }) => {
  await fill(page);
  await page.getByTestId("save-draft").click();
  await page.getByTestId("e-portion").fill("");
  await phoneConfirm(page);
  await expect(page.getByTestId("portion-error")).toBeVisible();
  await expect(page.getByTestId("confirmation-state")).toHaveText("Not yet confirmed by restaurant");
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("hellodrop.drops.v1")!)[0]);
  expect(stored.portion).toBe("2 lb rice, 1 lb curry");
  expect(stored.restaurantConfirmed).toBe(false);
  await page.reload();
  await page.getByTestId("open-review").click();
  await expect(page.getByTestId("review-portion")).toHaveText("2 lb rice, 1 lb curry");
  await expect(page.getByTestId("confirmation-state")).toHaveText("Not yet confirmed by restaurant");
});

test("[#77 RD-02] two tabs keep each other's drafts; a stale edit is detected", async ({ page, context }) => {
  const page2 = await context.newPage();
  await page2.goto("/studio/drops");
  await fill(page);
  await page.getByTestId("save-draft").click();
  await page2.getByTestId("f-restaurant").fill("Taco Town");
  await page2.getByTestId("f-dish").fill("Taco Box");
  await page2.getByTestId("f-description").fill("Tacos");
  await page2.getByTestId("f-portion").fill("12 tacos");
  await page2.getByTestId("f-serves").selectOption("3");
  await fillMoney(page2);
  await page2.getByTestId("save-draft").click();
  await page.reload();
  await expect(page.getByTestId("drop-card")).toHaveCount(2);
  await expect(page.getByTestId("drop-list")).toContainText("Biryani Feast");
  // stale edit: tab 1 never hears about tab 2's confirmation (storage events blocked)
  await page.addInitScript(() => {
    const orig = window.addEventListener.bind(window);
    window.addEventListener = ((t: string, ...r: unknown[]) => (t === "storage" ? undefined : (orig as (...a: unknown[]) => void)(t, ...r))) as typeof window.addEventListener;
  });
  await page.reload();
  await page.getByTestId("open-review").first().click();
  await page2.reload();
  await page2.getByTestId("open-review").first().click();
  await phoneConfirm(page2);
  await expect(page2.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
  await page.getByTestId("e-serves").selectOption("5");
  await expect(page.getByTestId("conflict-notice")).toBeVisible();
  await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
});

test("[#77 RD-03] customer page is a labelled preview; a fresh browser sees Drop not found", async ({ page, browser }) => {
  await fill(page);
  await page.getByTestId("save-draft").click();
  await page.getByTestId("open-customer").click();
  await expect(page.getByTestId("preview-label")).toHaveText("Customer preview");
  const url = page.url();
  const ctx = await browser.newContext();
  const fresh = await ctx.newPage();
  await fresh.goto(url);
  await expect(fresh.getByText("Drop not found")).toBeVisible();
  await ctx.close();
});

async function addDropVia(page: Page, name: string, portion: string) {
  await page.getByTestId("f-restaurant").fill("Spice House");
  await page.getByTestId("f-dish").fill(name);
  await page.getByTestId("f-description").fill("d");
  await page.getByTestId("f-portion").fill(portion);
  await page.getByTestId("f-serves").selectOption("4");
  await fillMoney(page);
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-list")).toContainText(name);
}
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("hellodrop.drops.v1")!) as Array<{ dishName: string; serves: string; portion: string; restaurantConfirmed: boolean; rev: number }>);

test("[#81 RD-01] competing writes from the same revision: one success, one conflict", async ({ page, context }) => {
  // both tabs hold revision 0: storage events are blocked so neither refreshes
  await context.addInitScript(() => {
    const orig = window.addEventListener.bind(window);
    window.addEventListener = ((t: string, ...r: unknown[]) => (t === "storage" ? undefined : (orig as (...a: unknown[]) => void)(t, ...r))) as typeof window.addEventListener;
  });
  await page.reload();
  await fill(page);
  await page.getByTestId("save-draft").click();
  await page.getByTestId("open-review").click();
  await submitDraft(page); // both tabs must hold the same revision (1) and a submitted Drop
  const b = await context.newPage();
  await b.goto("/studio/drops");
  await page.getByTestId("open-review").click();
  await b.getByTestId("open-review").click();
  await Promise.all([phoneConfirm(page), b.getByTestId("e-serves").selectOption("5")]);
  await expect.poll(async () => (await page.getByTestId("conflict-notice").count()) + (await b.getByTestId("conflict-notice").count())).toBe(1);
  const [d] = await stored(page);
  expect(d.rev).toBe(2);
  // exactly one change landed: the confirmation or the serves edit, never both lost or both applied
  expect(d.restaurantConfirmed !== (d.serves !== "4")).toBe(true);
});

test("[#81 RD-02] edits to different Drops in two tabs both survive reload", async ({ page, context }) => {
  await addDropVia(page, "Alpha", "p1");
  await addDropVia(page, "Beta", "p2");
  const b = await context.newPage();
  await b.goto("/studio/drops");
  await expect(b.getByTestId("drop-card")).toHaveCount(2);
  // list order is newest first: index 0 = Beta, 1 = Alpha
  await page.getByTestId("open-review").nth(0).click();
  await b.getByTestId("open-review").nth(1).click();
  await Promise.all([page.getByTestId("e-serves").selectOption("5"), b.getByTestId("e-serves").selectOption("3")]);
  await expect.poll(async () => (await stored(page)).map((x) => x.serves).sort().join()).toBe("3,5");
  await page.reload();
  const all = await stored(page);
  expect(all.find((x) => x.dishName === "Beta")!.serves).toBe("5");
  expect(all.find((x) => x.dishName === "Alpha")!.serves).toBe("3");
  await expect(page.getByTestId("conflict-notice")).toHaveCount(0);
});

test("[#81 RD-03] storage events on: a mid-edit portion is not re-based onto another tab's confirmation", async ({ page, context }) => {
  await fill(page);
  await page.getByTestId("save-draft").click();
  const b = await context.newPage();
  await b.goto("/studio/drops");
  await page.getByTestId("e-portion").fill("");
  await b.getByTestId("open-review").click();
  await phoneConfirm(b);
  await expect(b.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
  await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization"); // A heard the storage event
  await page.getByTestId("e-portion").fill("replacement portion");
  await expect(page.getByTestId("conflict-notice")).toBeVisible();
  await page.reload();
  const [d] = await stored(page);
  expect(d.portion).toBe("2 lb rice, 1 lb curry");
  expect(d.restaurantConfirmed).toBe(true);
});

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAfbLI3wAAAABJRU5ErkJggg==", "base64");
const storedAll = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("hellodrop.drops.v1")!) as Array<Record<string, unknown>>);

test("[#80 RD-01] a selected photo shows as the Drop's hero on card, review and customer page; video is accepted", async ({ page }) => {
  await fill(page);
  await page.getByTestId("f-media").setInputFiles({ name: "dish.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByTestId("media-selected")).toContainText("dish.png");
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card").getByTestId("hero-media")).toHaveAttribute("src", /^data:image\/png/);
  await expect(page.getByTestId("drop-review").getByTestId("hero-media")).toBeVisible();
  await page.getByTestId("open-customer").click();
  await expect(page.getByTestId("hero").getByTestId("hero-media")).toBeVisible();
  await page.goto("/studio/drops");
  await page.getByTestId("f-media").setInputFiles({ name: "dish.mp4", mimeType: "video/mp4", buffer: Buffer.from("00") });
  await expect(page.getByTestId("media-selected")).toContainText("dish.mp4");
  await page.getByTestId("f-media").setInputFiles({ name: "x.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
  await expect(page.getByTestId("form-error")).toContainText("photo or video");
});

test("[#80 RD-02] cannot save without a selling price above zero; stored as exact cents", async ({ page }) => {
  await fill(page);
  for (const bad of ["", "0", "-3", "abc"]) {
    await page.getByTestId("f-price").fill(bad);
    await page.getByTestId("save-draft").click();
    await expect(page.getByTestId("drop-card")).toHaveCount(0);
    await expect(page.getByTestId("form-error")).toHaveCount(1);
  }
  await page.getByTestId("f-price").fill("19.99");
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  expect((await storedAll(page))[0].priceCents).toBe(1999);
});

test("[#80 RD-03] regular price shown beside selling price; saving is real, and no percent-off appears", async ({ page }) => {
  await fill(page);
  await page.getByTestId("save-draft").click();
  const card = page.getByTestId("drop-card");
  await expect(card.getByTestId("price-selling")).toHaveText("Drop price $24.00");
  await expect(card.getByTestId("price-regular")).toHaveText("Regular menu price $30.00");
  await expect(card.getByTestId("price-saving")).toHaveText("You save $6.00");
  await page.getByTestId("open-customer").click();
  await expect(page.getByTestId("price-saving")).toHaveText("You save $6.00");
  expect(await page.locator("body").innerText()).not.toMatch(/%|off\b/i);
  await page.goto("/studio/drops");
  await fill(page);
  await page.getByTestId("f-regular").fill("");
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("form-error")).toHaveCount(1);
});

test("[#80 RD-04] cannot save without a positive whole-number quantity", async ({ page }) => {
  await fill(page);
  for (const bad of ["", "0", "-2", "1.5", "x"]) {
    await page.getByTestId("f-qty").fill(bad);
    await page.getByTestId("save-draft").click();
    await expect(page.getByTestId("drop-card")).toHaveCount(0);
  }
  await page.getByTestId("f-qty").fill("20");
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("max-qty").first()).toHaveText("Limited to 20");
});

test("[#80 RD-05] price, regular price or quantity change after confirmation voids it; invalid edits are not saved", async ({ page }) => {
  await fill(page);
  await page.getByTestId("save-draft").click();
  for (const [id, v] of [["e-price", "25.00"], ["e-regular", "31.00"], ["e-qty", "5"]] as const) {
    await phoneConfirm(page);
    await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
    await page.getByTestId(id).fill(v);
    await expect(page.getByTestId("confirmation-state")).toContainText("voided");
  }
  await phoneConfirm(page);
  await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
  await page.getByTestId("e-price").fill("0");
  await expect(page.getByTestId("money-error")).toBeVisible();
  await page.getByTestId("e-qty").fill("0");
  await expect(page.getByTestId("qty-error")).toBeVisible();
  await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
  const d = (await storedAll(page))[0];
  expect([d.priceCents, d.maxQty]).toEqual([2500, 5]);
});

test("[#80 RD-06] a price change in one tab and a quantity change in the other: stale edit is detected, saved values survive", async ({ page, context }) => {
  await context.addInitScript(() => {
    const orig = window.addEventListener.bind(window);
    window.addEventListener = ((t: string, ...r: unknown[]) => (t === "storage" ? undefined : (orig as (...a: unknown[]) => void)(t, ...r))) as typeof window.addEventListener;
  });
  await page.reload();
  await fill(page);
  await page.getByTestId("save-draft").click();
  const b = await context.newPage();
  await b.goto("/studio/drops");
  await page.getByTestId("open-review").click();
  await b.getByTestId("open-review").click();
  await page.getByTestId("e-price").fill("26.00");
  await expect.poll(async () => (await storedAll(page))[0].priceCents).toBe(2600);
  await b.getByTestId("e-qty").fill("7");
  await expect(b.getByTestId("conflict-notice")).toBeVisible();
  const d = (await storedAll(page))[0];
  expect([d.priceCents, d.maxQty, d.rev]).toEqual([2600, 20, 1]);
});

/** Holds the cross-tab save lock in this page until released, so saves from this tab queue behind it. */
async function holdSaveLock(page: Page) {
  await page.evaluate(() => new Promise<void>((granted) => {
    void navigator.locks.request("hellodrop.drops.lock", () => new Promise<void>((release) => {
      (window as unknown as { __release: () => void }).__release = release;
      granted();
    }));
  }));
}
const releaseSaveLock = (page: Page) => page.evaluate(() => (window as unknown as { __release: () => void }).__release());

test("[#85 RD-01] [#85 RD-02] [#87 RD-01] [#87 RD-02] a money edit queued behind a pending save, with another tab's confirmation landing between, shows a conflict and keeps the confirmation", async ({ page, context }) => {
  await fill(page);
  await page.getByTestId("save-draft").click();
  const b = await context.newPage();
  await b.goto("/studio/drops");
  await holdSaveLock(page);
  await page.getByTestId("e-serves").selectOption("3"); // pending save, blocked on the lock
  await page.getByTestId("e-qty").fill("7"); // queued behind it; base captured now
  // the other tab confirms in between (written straight to storage while this tab's save is pending)
  // Issue #147: a bare flag is no longer a confirmation, so the other tab writes a real confirmation record
  const fp = offerFingerprint((await storedAll(b))[0] as never);
  await b.evaluate((fingerprint) => {
    const all = JSON.parse(localStorage.getItem("hellodrop.drops.v1")!);
    all[0] = { ...all[0], submitted: true, restaurantConfirmed: true, confirmationVoided: false, rev: all[0].rev + 1, confirmation: { dropId: all[0].id, restaurant: all[0].restaurant, actor: "Operator", role: "operator", callerName: "Spice House", at: "2026-12-11T00:00:00.000Z", channel: "phone", fingerprint, offerVersion: fingerprint } };
    localStorage.setItem("hellodrop.drops.v1", JSON.stringify(all));
  }, fp);
  await releaseSaveLock(page);
  await expect(page.getByTestId("conflict-notice")).toBeVisible();
  await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
  const d = (await storedAll(page))[0];
  expect([d.priceCents, d.maxQty, d.serves, d.restaurantConfirmed, d.rev]).toEqual([2400, 20, "4", true, 1]);
});

test("[#85 RD-02] [#87 RD-01] [#87 RD-02] [#89 RD-05] the queued edit alone cannot adopt a later revision: confirmation survives even when the first save also conflicts", async ({ page, context }) => {
  await fill(page);
  await page.getByTestId("save-draft").click();
  await phoneConfirm(page);
  await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
  const b = await context.newPage();
  await b.goto("/studio/drops");
  await holdSaveLock(page);
  await page.getByTestId("e-serves").selectOption("3");
  await page.getByTestId("e-qty").fill("9");
  await b.evaluate(() => {
    const all = JSON.parse(localStorage.getItem("hellodrop.drops.v1")!);
    // what the production writer produces for a serves change on a confirmed record: it voids the confirmation
    all[0] = { ...all[0], serves: "5", restaurantConfirmed: false, confirmationVoided: true, rev: all[0].rev + 1 };
    localStorage.setItem("hellodrop.drops.v1", JSON.stringify(all));
  });
  await releaseSaveLock(page);
  await expect(page.getByTestId("conflict-notice")).toBeVisible();
  const d = (await storedAll(page))[0];
  expect([d.priceCents, d.maxQty, d.serves, d.restaurantConfirmed, d.rev]).toEqual([2400, 20, "5", false, 3]);
});

test("[#85 RD-01] [#87 RD-01] [#87 RD-02] [#89 RD-05] money edits queued behind this tab's own pending save all apply, with no conflict and no other tab", async ({ page }) => {
  await fill(page);
  await page.getByTestId("save-draft").click();
  await holdSaveLock(page);
  await page.getByTestId("e-price").fill("26.00");
  await page.getByTestId("e-qty").fill("7");
  await page.getByTestId("e-regular").fill("33.00");
  await releaseSaveLock(page);
  await expect.poll(async () => (await storedAll(page))[0].rev).toBe(3);
  const d = (await storedAll(page))[0];
  expect([d.priceCents, d.maxQty, d.regularPriceCents, d.serves, d.restaurantConfirmed, d.rev]).toEqual([2600, 7, 3300, "4", false, 3]);
  await expect(page.getByTestId("conflict-notice")).toHaveCount(0);
});

test("[#85 RD-03] [#87 RD-05] [#89 RD-07] a saved video shows as the Drop's hero on the card, review and customer page", async ({ page }) => {
  await fill(page);
  await page.getByTestId("f-media").setInputFiles({ name: "dish.mp4", mimeType: "video/mp4", buffer: Buffer.from("00") });
  await expect(page.getByTestId("media-selected")).toContainText("dish.mp4");
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  expect((await storedAll(page))[0].mediaKind).toBe("video");
  await expect(page.getByTestId("drop-card").locator("video[data-testid=hero-media]")).toHaveAttribute("src", /^data:video\/mp4/);
  await expect(page.getByTestId("drop-review").locator("video[data-testid=hero-media]")).toHaveAttribute("src", /^data:video\/mp4/);
  await page.getByTestId("open-customer").click();
  await expect(page.getByTestId("hero").locator("video[data-testid=hero-media]")).toHaveAttribute("src", /^data:video\/mp4/);
});

async function twoDrops(page: Page) {
  await fill(page);
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await page.getByTestId("f-dish").fill("Second Dish");
  await page.getByTestId("f-restaurant").fill("Other House");
  await page.getByTestId("f-description").fill("Another");
  await page.getByTestId("f-portion").fill("1 lb");
  await page.getByTestId("f-serves").selectOption("2");
  await fillMoney(page);
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(2);
  // list is newest first: card 0 = "Second Dish" (B), card 1 = "Biryani Feast" (A)
}
const byDish = async (page: Page) => {
  const all = await storedAll(page);
  return { A: all.find((d) => d.dishName === "Biryani Feast")!, B: all.find((d) => d.dishName === "Second Dish")! };
};

test("[#87 RD-03] [#89 RD-06] edit A, switch to B, edit B while A's save is pending: each record keeps its own value", async ({ page }) => {
  await twoDrops(page);
  const reviews = page.getByTestId("open-review");
  await reviews.nth(1).click(); // A
  await holdSaveLock(page);
  await page.getByTestId("e-price").fill("31.00"); // A's own typed price
  await reviews.nth(0).click(); // B, while A's save is still pending
  await page.getByTestId("e-price").fill("33.00");
  await releaseSaveLock(page);
  await expect.poll(async () => { const { A, B } = await byDish(page); return [A.priceCents, B.priceCents]; }).toEqual([3100, 3300]);
  const { A, B } = await byDish(page);
  expect([A.priceCents, A.maxQty, A.serves, A.restaurantConfirmed, A.rev]).toEqual([3100, 20, "4", false, 1]);
  expect([B.priceCents, B.maxQty, B.serves, B.restaurantConfirmed, B.rev]).toEqual([3300, 20, "2", false, 1]);
});

test("[#87 RD-04] [#89 RD-06] cross-tab confirm of A, then edit B while a save is pending: B's edit uses B's base", async ({ page, context }) => {
  await twoDrops(page);
  const b = await context.newPage();
  await b.goto("/studio/drops");
  await page.getByTestId("open-review").nth(1).click(); // A
  await holdSaveLock(page);
  await page.getByTestId("e-serves").selectOption("3"); // A's pending save
  await b.evaluate(() => {
    const all = JSON.parse(localStorage.getItem("hellodrop.drops.v1")!);
    const i = all.findIndex((d: { dishName: string }) => d.dishName === "Biryani Feast");
    all[i] = { ...all[i], operatorNote: "from the other tab", rev: all[i].rev + 1 };
    localStorage.setItem("hellodrop.drops.v1", JSON.stringify(all));
  });
  await page.getByTestId("open-review").nth(0).click(); // B
  await page.getByTestId("e-price").fill("27.00");
  await releaseSaveLock(page);
  await expect.poll(async () => (await byDish(page)).B.priceCents).toBe(2700);
  const { A, B } = await byDish(page);
  expect([B.priceCents, B.serves, B.rev, B.restaurantConfirmed]).toEqual([2700, "2", 1, false]);
  expect([A.priceCents, A.serves, A.operatorNote, A.rev]).toEqual([2400, "4", "from the other tab", 1]);
});

const rawDrops = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("hellodrop.drops.v1")!) as Array<Record<string, unknown>>);

test("[#89 RD-01] an unfinished price edit keeps its base: another tab's confirmation is not adopted or voided", async ({ page, context }) => {
  await fill(page);
  await page.getByTestId("save-draft").click();
  const b = await context.newPage();
  await b.goto("/studio/drops");
  await page.getByTestId("e-price").fill(""); // unfinished: invalid value stays on screen
  await expect(page.getByTestId("money-error")).toBeVisible();
  await page.waitForTimeout(300); // let the queued handler finish and the queue drain
  await b.getByTestId("open-review").click();
  await phoneConfirm(b);
  await expect(b.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
  await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization"); // storage event reached A
  await page.getByTestId("e-price").fill("31.00");
  await expect(page.getByTestId("conflict-notice")).toBeVisible();
  await page.reload();
  const d = (await storedAll(page))[0];
  expect([d.priceCents, d.maxQty, d.restaurantConfirmed, d.rev]).toEqual([2400, 20, true, 2]);
});

test("[#89 RD-02] an H8-shaped draft (stored before the money fields) is completed through the form and confirmed", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("hellodrop.drops.v1", JSON.stringify([{
    id: "h8", restaurant: "Spice House", dishName: "Old Draft", description: "d", portion: "1 lb", dropType: "bundle", serves: "4",
    fulfillment_mode: "pickup", status: "draft", restaurantConfirmed: false, confirmationVoided: false, rev: 0,
  }])));
  await page.reload();
  await page.getByTestId("open-review").click();
  await page.getByTestId("e-price").fill("24.00");
  await page.getByTestId("e-regular").fill("30.00");
  expect(((await rawDrops(page))[0] as { priceCents?: number }).priceCents).toBeUndefined(); // nothing committed piecemeal
  await page.getByTestId("e-qty").fill("20");
  await expect.poll(async () => (await rawDrops(page))[0].maxQty).toBe(20);
  await phoneConfirm(page);
  await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
  await page.reload();
  const d = (await rawDrops(page))[0];
  expect([d.priceCents, d.regularPriceCents, d.maxQty, d.restaurantConfirmed, d.rev, d.id]).toEqual([2400, 3000, 20, true, 3, "h8"]);
});

test("[#89 RD-03] [#99 RD-01] [#99 RD-02] confirmation is refused while a displayed money field is invalid", async ({ page }) => {
  await fill(page);
  await page.getByTestId("save-draft").click();
  await page.getByTestId("e-price").fill("");
  await phoneConfirm(page);
  await expect(page.getByTestId("confirmation-state")).toHaveText("Not yet confirmed by restaurant");
  await page.reload();
  expect((await storedAll(page))[0].restaurantConfirmed).toBe(false);
  await page.getByTestId("open-review").click();
  await page.getByTestId("e-qty").fill("0");
  await phoneConfirm(page);
  await expect(page.getByTestId("confirmation-state")).toHaveText("Not yet confirmed by restaurant");
  await page.reload();
  const d = (await storedAll(page))[0];
  expect([d.restaurantConfirmed, d.priceCents, d.maxQty]).toEqual([false, 2400, 20]);
  // queued money save while the save lock is held: the refusal itself must be observed
  await page.getByTestId("open-review").click();
  await holdSaveLock(page);
  await page.getByTestId("e-price").fill("26.00"); // queued behind the lock
  await phoneConfirm(page);
  await expect(page.getByTestId("conflict-notice")).toHaveText("Fix the price, quantity and timing fields before confirming.");
  await releaseSaveLock(page);
  await expect.poll(async () => { const r = (await storedAll(page))[0]; return [r.priceCents, r.restaurantConfirmed, r.rev]; }).toEqual([2600, false, 2]);
  await page.reload();
  expect((await storedAll(page))[0].restaurantConfirmed).toBe(false);
});

test("[#89 RD-04] a conflict on a deselected Drop shows its notice when that Drop is reopened", async ({ page, context }) => {
  await twoDrops(page);
  const b = await context.newPage();
  await b.goto("/studio/drops");
  const reviews = page.getByTestId("open-review");
  await reviews.nth(1).click(); // A
  await holdSaveLock(page);
  await page.getByTestId("e-price").fill("31.00"); // pending, base rev 0
  await reviews.nth(0).click(); // B
  await b.evaluate(() => {
    const all = JSON.parse(localStorage.getItem("hellodrop.drops.v1")!);
    const i = all.findIndex((d: { dishName: string }) => d.dishName === "Biryani Feast");
    all[i] = { ...all[i], restaurantConfirmed: true, rev: all[i].rev + 1 };
    localStorage.setItem("hellodrop.drops.v1", JSON.stringify(all));
  });
  await releaseSaveLock(page);
  await reviews.nth(1).click(); // back to A
  await expect(page.getByTestId("conflict-notice")).toBeVisible();
  await reviews.nth(0).click();
  await expect(page.getByTestId("conflict-notice")).toHaveCount(0);
  const { A } = await byDish(page);
  expect([A.priceCents, A.restaurantConfirmed, A.rev]).toEqual([2400, true, 1]);
});

/** Issue #92 - timing + draft (UC-018, UC-019, UC-020). */
async function fillTiming(page: Page, t = { date: "2026-12-20", start: "16:00", end: "18:00", cDate: "2026-12-19", cTime: "20:00" }) {
  await page.getByTestId("f-pickup-date").fill(t.date);
  await page.getByTestId("f-pickup-start").fill(t.start);
  await page.getByTestId("f-pickup-end").fill(t.end);
  await page.getByTestId("f-cutoff-date").fill(t.cDate);
  await page.getByTestId("f-cutoff-time").fill(t.cTime);
}
const stored92 = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("hellodrop.drops.v1")!) as Array<Record<string, unknown>>);
/** Waits on the app's own queue-settled signal (no queued action unfinished), never a fixed sleep. */
const settled = (page: Page) => expect(page.getByTestId("queue-state")).toHaveAttribute("data-pending", "0");
const timingOf = (d: Record<string, unknown>) => [d.pickupDate, d.pickupStart, d.pickupEnd, d.cutoffDate, d.cutoffTime, d.restaurantConfirmed, d.rev];

test("[#92 RD-01] the pickup window uses date and time pickers with the timezone shown, not free text", async ({ page }) => {
  for (const [id, type] of [["f-pickup-date", "date"], ["f-pickup-start", "time"], ["f-pickup-end", "time"], ["f-cutoff-date", "date"], ["f-cutoff-time", "time"]]) {
    await expect(page.getByTestId(id)).toHaveAttribute("type", type);
  }
  await expect(page.getByTestId("f-timezone")).toContainText("America/Chicago");
});

test("[#92 RD-02] [#94 RD-01] a window whose end is not after its start is refused; stored window unchanged after reload", async ({ page }) => {
  await fill(page);
  await fillTiming(page, { date: "2026-12-20", start: "18:00", end: "18:00", cDate: "", cTime: "" });
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("form-error")).toContainText("end time must be after");
  await expect(page.getByTestId("drop-card")).toHaveCount(0);
  await page.getByTestId("f-pickup-end").fill("18:30");
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await page.getByTestId("open-review").click();
  await page.getByTestId("e-pickup-end").fill("15:00");
  await expect(page.getByTestId("timing-error")).toContainText("end time must be after");
  await phoneConfirm(page); // invalid timing still displayed
  await expect(page.getByTestId("conflict-notice")).toHaveText("Fix the price, quantity and timing fields before confirming.");
  await expect(page.getByTestId("confirmation-state")).toHaveText("Not yet confirmed by restaurant");
  await settled(page);
  await page.reload();
  expect(timingOf((await stored92(page))[0])).toEqual(["2026-12-20", "18:00", "18:30", "", "", false, 1]);
});

test("[#92 RD-03] a cutoff at or after pickup start is refused; stored cutoff unchanged after reload", async ({ page }) => {
  await fill(page);
  await fillTiming(page, { date: "2026-12-20", start: "16:00", end: "18:00", cDate: "2026-12-20", cTime: "16:00" });
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("form-error")).toContainText("cutoff must be before");
  await page.getByTestId("f-cutoff-time").fill("15:00");
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await page.getByTestId("open-review").click();
  await page.getByTestId("e-cutoff-time").fill("17:00");
  await expect(page.getByTestId("timing-error")).toContainText("cutoff must be before");
  await settled(page);
  await page.reload();
  expect(timingOf((await stored92(page))[0])).toEqual(["2026-12-20", "16:00", "18:00", "2026-12-20", "15:00", false, 0]);
});

test("[#92 RD-04] [#105 RD-14] a saved draft reloads intact in another tab: identity, serves, money and timing", async ({ page, context }) => {
  await fill(page);
  await fillTiming(page);
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  const b = await context.newPage();
  await b.goto("/studio/drops");
  const d = (await stored92(b))[0];
  expect([d.restaurant, d.dishName, d.serves, d.priceCents, d.regularPriceCents, d.maxQty, d.timezone]).toEqual(["Spice House", "Biryani Feast", "4", 2400, 3000, 20, "America/Chicago"]);
  expect([d.status, d.description, d.portion]).toEqual(["draft", "Family biryani", "2 lb rice, 1 lb curry"]);
  expect(timingOf(d)).toEqual(["2026-12-20", "16:00", "18:00", "2026-12-19", "20:00", false, 0]);
  await expect(b.getByTestId("drop-card")).toContainText("Biryani Feast");
  await expect(b.getByTestId("timing-window")).toContainText("2026-12-20 16:00–18:00");
});

test("[#92 RD-05] edit timing on A, switch to B, edit B while A's save is pending: each keeps its own edit", async ({ page }) => {
  await fill(page);
  await fillTiming(page);
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await page.getByTestId("f-dish").fill("Second Dish");
  await page.getByTestId("f-restaurant").fill("Other House");
  await page.getByTestId("f-description").fill("Another");
  await page.getByTestId("f-portion").fill("1 lb");
  await page.getByTestId("f-serves").selectOption("2");
  await fillMoney(page);
  await fillTiming(page, { date: "2026-12-22", start: "12:00", end: "13:00", cDate: "", cTime: "" });
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(2);
  const reviews = page.getByTestId("open-review");
  await reviews.nth(1).click(); // A
  await holdSaveLock(page);
  await page.getByTestId("e-pickup-end").fill("19:00");
  await reviews.nth(0).click(); // B, while A's save is pending
  await page.getByTestId("e-pickup-end").fill("14:00");
  await releaseSaveLock(page);
  await expect.poll(async () => (await stored92(page)).map((d) => d.pickupEnd).sort()).toEqual(["14:00", "19:00"]);
  const all = await stored92(page);
  const A = all.find((d) => d.dishName === "Biryani Feast")!, B = all.find((d) => d.dishName === "Second Dish")!;
  expect(timingOf(A)).toEqual(["2026-12-20", "16:00", "19:00", "2026-12-19", "20:00", false, 1]);
  expect(timingOf(B)).toEqual(["2026-12-22", "12:00", "14:00", "", "", false, 1]);
});

test("[#92 RD-06] [#105 RD-13] an unfinished timing edit keeps its base after the queue drains: another tab's confirmation stands, the edit conflicts", async ({ page, context }) => {
  await fill(page);
  await fillTiming(page);
  await page.getByTestId("save-draft").click();
  const b = await context.newPage();
  await b.goto("/studio/drops");
  await page.getByTestId("open-review").click();
  await page.getByTestId("e-pickup-end").fill("15:00"); // unfinished: end before start, refused, stays on screen
  await expect(page.getByTestId("timing-error")).toBeVisible();
  await settled(page); // queue drains
  await b.getByTestId("open-review").click();
  await phoneConfirm(b);
  await expect(b.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
  await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization"); // storage event reached A
  await page.getByTestId("e-pickup-end").fill("19:00"); // complete the field
  await expect(page.getByTestId("conflict-notice")).toBeVisible();
  await page.reload();
  expect(timingOf((await stored92(page))[0])).toEqual(["2026-12-20", "16:00", "18:00", "2026-12-19", "20:00", true, 2]);
});

test("[#92 RD-07] changing the pickup window on a confirmed Drop voids the confirmation and stores the new timing", async ({ page }) => {
  await fill(page);
  await fillTiming(page);
  await page.getByTestId("save-draft").click();
  await phoneConfirm(page);
  await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
  await page.getByTestId("e-pickup-end").fill("19:00");
  await expect(page.getByTestId("confirmation-state")).toContainText("voided");
  await page.reload();
  const d = (await stored92(page))[0];
  expect(timingOf(d)).toEqual(["2026-12-20", "16:00", "19:00", "2026-12-19", "20:00", false, 3]);
  expect(d.confirmationVoided).toBe(true);
});

test("[#94 RD-02] confirmation is refused while a valid timing save is unresolved; the edit then settles unconfirmed", async ({ page }) => {
  await fill(page);
  await fillTiming(page);
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await page.getByTestId("open-review").click();
  await submitDraft(page);
  await holdSaveLock(page);
  await page.getByTestId("e-pickup-end").fill("19:00"); // valid edit, queued behind the lock
  await phoneConfirm(page);
  await expect(page.getByTestId("conflict-notice")).toHaveText("Fix the price, quantity and timing fields before confirming.");
  await expect(page.getByTestId("confirmation-state")).toHaveText("Not yet confirmed by restaurant");
  await releaseSaveLock(page);
  await expect.poll(async () => timingOf((await stored92(page))[0])).toEqual(["2026-12-20", "16:00", "19:00", "2026-12-19", "20:00", false, 2]);
  await page.reload();
  expect((await stored92(page))[0].restaurantConfirmed).toBe(false);
});

/** Issue #105 - timing base per field kind, zone-real validation, store-level validation. */
async function oneDropWithTiming(page: Page, t?: Parameters<typeof fillTiming>[1]) {
  await fill(page);
  await fillTiming(page, t);
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await page.getByTestId("open-review").click();
}
const SPRING = { date: "2027-03-14", start: "03:30", end: "05:00", cDate: "2027-03-13", cTime: "20:00" };

test("[#105 RD-01] [#105 RD-02] an unfinished timing edit does not adopt a money save's revision: completing it conflicts", async ({ page }) => {
  await oneDropWithTiming(page);
  await page.getByTestId("e-pickup-end").fill("15:00"); // refused, stays on screen
  await expect(page.getByTestId("timing-error")).toBeVisible();
  await settled(page);
  await page.getByTestId("e-price").fill("26.00");
  await settled(page);
  let d = (await stored92(page))[0];
  expect([d.priceCents, d.pickupEnd, d.rev, d.restaurantConfirmed]).toEqual([2600, "18:00", 1, false]);
  await page.getByTestId("e-pickup-end").fill("19:00");
  await settled(page);
  await expect(page.getByTestId("conflict-notice")).toHaveText("This Drop was changed in another tab. Your edit was not applied; the latest version is shown.");
  await page.reload();
  d = (await stored92(page))[0];
  expect([d.priceCents, d.pickupEnd, d.rev]).toEqual([2600, "18:00", 1]);
});

test("[#105 RD-06] the confirm callback's click-time capture refuses a confirmation that would land on a newer window", async ({ page, context }) => {
  await fill(page);
  await fillTiming(page);
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await twoMore(page);
  await page.getByTestId("open-review").nth(1).click();
  await submitDraft(page); // D1 is submitted first, so the queued confirmation is the only save left behind the lock
  const b = await context.newPage();
  await b.goto("/studio/drops");
  const reviews = page.getByTestId("open-review");
  await holdSaveLock(page);
  await reviews.nth(0).click(); // D2 (newest first): an earlier action held in A's queue on a different Drop
  await page.getByTestId("e-serves").selectOption("3");
  await reviews.nth(1).click(); // D1, old window displayed
  await expect(page.getByTestId("e-pickup-end")).toHaveValue("18:00");
  await phoneConfirm(page); // queued behind D2's save
  await b.evaluate(() => { // B's timing write lands: a new window, one revision later
    const all = JSON.parse(localStorage.getItem("hellodrop.drops.v1")!);
    const i = all.findIndex((x: { dishName: string }) => x.dishName === "Biryani Feast");
    all[i] = { ...all[i], pickupEnd: "19:00", rev: all[i].rev + 1 };
    localStorage.setItem("hellodrop.drops.v1", JSON.stringify(all));
  });
  await expect(page.getByTestId("e-pickup-end")).toHaveValue("19:00"); // A now shows the new window
  await releaseSaveLock(page); // D2's save finishes and refreshes A; only then does the confirm callback run
  await settled(page);
  await expect(page.getByTestId("conflict-notice")).toBeVisible();
  await expect(page.getByTestId("confirmation-state")).toHaveText("Not yet confirmed by restaurant");
  await page.reload();
  const d = (await stored92(page)).find((x) => x.dishName === "Biryani Feast")!;
  expect(timingOf(d)).toEqual(["2026-12-20", "16:00", "19:00", "2026-12-19", "20:00", false, 2]);
});
async function twoMore(page: Page) {
  await page.getByTestId("f-dish").fill("Second Dish");
  await page.getByTestId("f-restaurant").fill("Other House");
  await page.getByTestId("f-description").fill("Another");
  await page.getByTestId("f-portion").fill("1 lb");
  await page.getByTestId("f-serves").selectOption("2");
  await fillMoney(page);
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(2);
}

test("[#105 RD-07] two timing-field edits behind a held lock: the displayed window commits once, or the original stays with a visible notice", async ({ page }) => {
  await oneDropWithTiming(page);
  await holdSaveLock(page);
  await page.getByTestId("e-pickup-start").fill("17:00");
  await page.getByTestId("e-pickup-end").fill("19:00");
  await releaseSaveLock(page);
  await settled(page);
  const d = (await stored92(page))[0]; // read before any reload
  const tuple = [d.pickupStart, d.pickupEnd, d.rev];
  if (tuple[0] === "17:00") expect(tuple).toEqual(["17:00", "19:00", 1]);
  else {
    expect(tuple).toEqual(["16:00", "18:00", 0]);
    await expect(page.getByTestId("conflict-notice")).toBeVisible();
  }
  await page.reload();
  const r = (await stored92(page))[0];
  expect([r.pickupStart, r.pickupEnd, r.rev]).toEqual(tuple);
});

test("[#105 RD-08] a nonexistent pickup time (Mar 14, 2027, 02:15) is refused in the UI; stored window unchanged", async ({ page }) => {
  await oneDropWithTiming(page, SPRING);
  await page.getByTestId("e-pickup-start").fill("02:15");
  await page.getByTestId("e-pickup-end").fill("03:30");
  await expect(page.getByTestId("timing-error")).toContainText("does not exist");
  await settled(page);
  await page.reload();
  expect(timingOf((await stored92(page))[0])).toEqual(["2027-03-14", "03:30", "05:00", "2027-03-13", "20:00", false, 0]);
});

test("[#105 RD-09] a nonexistent cutoff time (Mar 14, 2027, 02:15) is refused in the UI; stored cutoff unchanged", async ({ page }) => {
  await oneDropWithTiming(page, SPRING);
  await page.getByTestId("e-cutoff-date").fill("2027-03-14");
  await page.getByTestId("e-cutoff-time").fill("02:15");
  await expect(page.getByTestId("timing-error")).toContainText("cutoff time does not exist");
  await settled(page);
  await page.reload();
  expect(timingOf((await stored92(page))[0])).toEqual(["2027-03-14", "03:30", "05:00", "2027-03-13", "20:00", false, 0]);
});

test("[#105 RD-10] a valid window on the spring-forward day saves and confirms", async ({ page }) => {
  await fill(page);
  await fillTiming(page, SPRING);
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await phoneConfirm(page);
  await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
  await settled(page);
  expect(timingOf((await stored92(page))[0]).slice(0, 3)).toEqual(["2027-03-14", "03:30", "05:00"]);
});

test("[#105 RD-11] a valid window on the fall-back day saves and confirms", async ({ page }) => {
  await fill(page);
  await fillTiming(page, { date: "2027-11-07", start: "01:30", end: "03:30", cDate: "2027-11-06", cTime: "20:00" });
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await phoneConfirm(page);
  await expect(page.getByTestId("confirmation-state")).toHaveText("Confirmed — awaiting operator authorization");
  await settled(page);
  expect(timingOf((await stored92(page))[0]).slice(0, 3)).toEqual(["2027-11-07", "01:30", "03:30"]);
});

test("[#105 RD-12] an entirely untimed draft still saves, with no timing error", async ({ page }) => {
  await fill(page);
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("form-error")).toHaveCount(0);
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await expect(page.getByTestId("timing-error")).toHaveCount(0);
});

test("[#105 RD-15] a pending timing edit survives switching Drops: it commits whole, or the original stays with a visible notice", async ({ page }) => {
  await fill(page);
  await fillTiming(page);
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await twoMore(page);
  const reviews = page.getByTestId("open-review");
  await reviews.nth(1).click(); // Drop A (Biryani Feast), 16:00-18:00
  await holdSaveLock(page);
  await page.getByTestId("e-pickup-end").fill("19:00");
  await expect(page.getByTestId("queue-state")).toHaveAttribute("data-pending", "1"); // that save is waiting for the lock
  await page.getByTestId("e-pickup-start").fill("17:00");
  await reviews.nth(0).click(); // select Drop B
  await releaseSaveLock(page);
  await settled(page);
  const A = (await stored92(page)).find((x) => x.dishName === "Biryani Feast")!; // read before any reload
  const tuple = [A.pickupStart, A.pickupEnd, A.rev];
  if (tuple[0] === "17:00") expect(tuple).toEqual(["17:00", "19:00", 1]);
  else {
    expect(tuple).toEqual(["16:00", "18:00", 0]);
    await reviews.nth(1).click();
    await expect(page.getByTestId("conflict-notice")).toBeVisible();
  }
  await page.reload();
  const r = (await stored92(page)).find((x) => x.dishName === "Biryani Feast")!;
  expect([r.pickupStart, r.pickupEnd, r.rev]).toEqual(tuple);
});

test("[#97 RD-01] a serves-1 bundle is refused with a visible error and nothing is stored", async ({ page }) => {
  await fill(page);
  await page.getByTestId("f-serves").evaluate((el) => { const o = document.createElement("option"); o.value = "1"; o.text = "1"; el.appendChild(o); });
  await page.getByTestId("f-serves").selectOption("1");
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("form-error")).toContainText("A Drop must serve 2 or more people");
  await expect(page.getByTestId("drop-card")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("hellodrop.drops.v1"))).toBeNull();
});

test("[#97 RD-02] a Drop created as serves 4 shows serves 4 on the Drop page after reload; an edit is shown after reload too", async ({ page }) => {
  await fill(page, "4");
  await page.getByTestId("save-draft").click();
  await page.getByTestId("open-customer").click();
  await expect(page.getByTestId("customer-serving")).toHaveText("Bundle · Serves 4");
  await page.reload();
  await expect(page.getByTestId("customer-serving")).toHaveText("Bundle · Serves 4");
  await page.goto("/studio/drops");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await fill(page, "4");
  await page.getByTestId("save-draft").click();
  await page.getByTestId("e-serves").selectOption("6+");
  await expect.poll(async () => (await page.evaluate(() => JSON.parse(localStorage.getItem("hellodrop.drops.v1") || "[]")[0].serves))).toBe("6+");
  await page.getByTestId("open-customer").click();
  await page.reload();
  await expect(page.getByTestId("customer-serving")).toHaveText("Bundle · Serves 6+");
});

test("[#97 RD-05] a bundle priced at the sum of its singles saves, and no discount headline appears", async ({ page }) => {
  await fill(page);
  await page.getByTestId("f-price").fill("30.00");
  await page.getByTestId("save-draft").click();
  await expect(page.getByTestId("drop-card")).toHaveCount(1);
  await expect(page.getByTestId("price-saving")).toHaveCount(0);
  await page.getByTestId("open-customer").click();
  await expect(page.getByTestId("price-saving")).toHaveCount(0);
  expect(await page.locator("body").innerText()).not.toMatch(/%|off\b|save/i);
});
