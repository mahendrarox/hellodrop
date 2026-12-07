/** Issue #75 - Drop create form rules. Tests carry [#75 RD-NN]. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseMoneyToCents, parseQuantity, savingCents, formatCents, createDrop, confirmDrop, editDrop, validateDrop, servesOptions, servingLabel, FULFILLMENT_MODES, ENABLED_FULFILLMENT_MODES } from "../../lib/drops/drop";

const ok = { restaurant: "Spice House", dishName: "Biryani Feast", description: "Family biryani", portion: "2 lb rice, 1 lb curry", dropType: "bundle", serves: "4", mediaUrl: "", mediaKind: "", priceText: "24.00", regularPriceText: "30.00", maxQtyText: "20" };

describe("Drop record", () => {
  it("[#75 RD-01] [#75 RD-05] a new Drop starts as an unpublished draft", () => {
    const d = createDrop(ok);
    assert.equal(d.status, "draft");
    assert.equal(d.restaurant, "Spice House");
  });
  it("[#75 RD-02] a Drop cannot be saved without dish name, description or portion", () => {
    for (const k of ["dishName", "description", "portion"] as const) {
      assert.ok(validateDrop({ ...ok, [k]: "  " })[k]);
      assert.throws(() => createDrop({ ...ok, [k]: "" }));
    }
  });
  it("[#75 RD-03] only Bundle with Serves 2,3,4,5,6+; Serves 1 never on a Bundle", () => {
    assert.deepEqual([...servesOptions("bundle")], ["2", "3", "4", "5", "6+"]);
    assert.deepEqual(servesOptions("non-bundle"), []);
    assert.ok(validateDrop({ ...ok, serves: "1" }).serves);
    assert.ok(validateDrop({ ...ok, serves: "" }).serves);
    assert.ok(validateDrop({ ...ok, dropType: "non-bundle", serves: "1" }).dropType);
  });
  it("[#75 RD-04] serving label reads Bundle · Serves N", () => {
    assert.equal(servingLabel({ dropType: "bundle", serves: "4" }), "Bundle · Serves 4");
    assert.equal(servingLabel({ dropType: "bundle", serves: "6+" }), "Bundle · Serves 6+");
  });
  it("[#75 RD-05] changing portion or serves after confirmation voids it; before does not", () => {
    const d = createDrop(ok);
    assert.equal(editDrop(d, { portion: "x" }).confirmationVoided, false);
    const c = confirmDrop(d);
    assert.equal(editDrop(c, { description: "new" }).restaurantConfirmed, true);
    assert.equal(editDrop(c, { portion: "bigger" }).restaurantConfirmed, false);
    assert.equal(editDrop(c, { serves: "6+" }).confirmationVoided, true);
  });
  it("[#75 RD-06] fulfillment_mode is an enum of pickup and dine-in, never delivery; pickup only at launch", () => {
    assert.deepEqual([...FULFILLMENT_MODES], ["pickup", "dine-in"]);
    assert.ok(!(FULFILLMENT_MODES as readonly string[]).includes("delivery"));
    assert.deepEqual([...ENABLED_FULFILLMENT_MODES], ["pickup"]);
    assert.equal(createDrop(ok).fulfillment_mode, "pickup");
  });
});

describe("Drop money (Issue #80)", () => {
  it("[#80 RD-01] photo or video media kinds are accepted at select time; anything else is not", () => {
    assert.equal(createDrop({ ...ok, mediaUrl: "data:image/png;base64,AA", mediaKind: "photo" }).mediaKind, "photo");
    assert.equal(createDrop({ ...ok, mediaUrl: "data:video/mp4;base64,AA", mediaKind: "video" }).mediaKind, "video");
    assert.ok(validateDrop({ ...ok, mediaKind: "audio" }).media);
  });
  it("[#80 RD-02] selling price must be greater than zero and is exact cents", () => {
    for (const bad of ["", "0", "0.00", "-5", "abc", "1.234"]) assert.ok(validateDrop({ ...ok, priceText: bad }).price, bad);
    assert.equal(parseMoneyToCents("19.99"), 1999);
    assert.equal(parseMoneyToCents("$0.10"), 10);
    assert.equal(parseMoneyToCents("1.1"), 110);
    assert.equal(parseMoneyToCents("8.2") === 820, true);
    assert.equal(createDrop({ ...ok, priceText: "0.29" }).priceCents, 29);
    assert.equal(formatCents(5), "$0.05");
  });
  it("[#80 RD-03] regular price is required; the saving is regular minus selling, never a percentage", () => {
    assert.ok(validateDrop({ ...ok, regularPriceText: "" }).regularPrice);
    assert.equal(savingCents(createDrop(ok)), 600);
    assert.equal(savingCents(createDrop({ ...ok, regularPriceText: "24.00" })), 0);
    assert.equal(savingCents(createDrop({ ...ok, regularPriceText: "10.00" })), 0);
  });
  it("[#80 RD-04] quantity must be a positive whole number", () => {
    for (const bad of ["", "0", "-1", "2.5", "x"]) assert.ok(validateDrop({ ...ok, maxQtyText: bad }).maxQty, bad);
    assert.equal(parseQuantity("12"), 12);
  });
  it("[#80 RD-05] price, regular price or quantity change after confirmation voids it; invalid values are refused on edit and confirm", () => {
    const c = confirmDrop(createDrop(ok));
    for (const patch of [{ priceCents: 2500 }, { regularPriceCents: 3100 }, { maxQty: 5 }] as const) {
      const e = editDrop(c, patch);
      assert.equal(e.restaurantConfirmed, false);
      assert.equal(e.confirmationVoided, true);
    }
    assert.equal(editDrop(c, { priceCents: c.priceCents }).restaurantConfirmed, true);
    assert.throws(() => editDrop(c, { priceCents: 0 }));
    assert.throws(() => editDrop(c, { maxQty: 1.5 }));
    assert.throws(() => confirmDrop({ ...createDrop(ok), priceCents: 0 }));
  });
});

import { timingErrors } from "../../lib/drops/drop";
describe("Drop timing (Issue #92)", () => {
  const t = { pickupDate: "2026-12-20", pickupStart: "16:00", pickupEnd: "18:00", cutoffDate: "2026-12-19", cutoffTime: "20:00" };
  it("[#92 RD-02] end must be after start", () => {
    assert.deepEqual(timingErrors(t), {});
    assert.ok(timingErrors({ ...t, pickupEnd: "16:00" }).window);
    assert.ok(timingErrors({ ...t, pickupEnd: "15:00" }).window);
  });
  it("[#92 RD-03] cutoff must be strictly before pickup start", () => {
    assert.ok(timingErrors({ ...t, cutoffDate: "2026-12-20", cutoffTime: "16:00" }).cutoff);
    assert.ok(timingErrors({ ...t, cutoffDate: "2026-12-21" }).cutoff);
    assert.deepEqual(timingErrors({ ...t, cutoffDate: "2026-12-20", cutoffTime: "15:59" }), {});
  });
  it("[#92 RD-04] a draft with no timing is allowed; a partial window is not", () => {
    assert.deepEqual(timingErrors({}), {});
    // #117 deliberately extends this: a date-only window (start and end both empty) is now a valid draft, and confirmDrop still refuses it.
    // The old expectation (date alone is an error) is stale; a window missing only one time is still refused:
    assert.ok(timingErrors({ pickupDate: "2026-12-20", pickupStart: "16:00" }).window);
    assert.ok(timingErrors({ pickupStart: "16:00", pickupEnd: "17:00" }).window);
    assert.deepEqual(timingErrors({ pickupDate: "2026-12-20" }), {});
  });
  it("[#92 RD-07] a timing change voids a confirmation", () => {
    const d = createDrop({ ...ok, ...t });
    const c = confirmDrop(d);
    assert.equal(editDrop(c, { pickupEnd: "19:00" }).restaurantConfirmed, false);
  });
});

import { existsInPickupZone } from "../../lib/drops/drop";
import { addDrop, saveDrop, DROPS_KEY, loadDrops } from "../../app/drops/store";
describe("Issue #105 store-level timing validation", () => {
  const mem = new Map<string, string>();
  (globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
  const raw = () => mem.get(DROPS_KEY) ?? "[]";
  const bad = { pickupDate: "2027-03-14", pickupStart: "02:15", pickupEnd: "03:30", cutoffDate: "", cutoffTime: "" };
  const seedLegacy = () => { mem.clear(); const d = { ...createDrop(ok), ...bad }; mem.set(DROPS_KEY, JSON.stringify([d])); return loadDrops()[0]; };
  it("[#105 RD-03] addDrop refuses a nonexistent pickup window and storage is unchanged", async () => {
    mem.clear();
    await assert.rejects(addDrop({ ...createDrop(ok), ...bad }));
    assert.equal(raw(), "[]");
  });
  it("[#105 RD-04] saveDrop refuses to confirm a legacy invalid draft even with timing unchanged", async () => {
    const cur = seedLegacy();
    const before = raw();
    await assert.rejects(saveDrop({ ...cur, restaurantConfirmed: true }, cur.rev));
    assert.equal(raw(), before);
    assert.equal(loadDrops()[0].restaurantConfirmed, false);
    assert.equal(loadDrops()[0].pickupStart, "02:15");
  });
  it("[#105 RD-05] a legacy invalid draft can still be corrected", async () => {
    const cur = seedLegacy();
    const r = await saveDrop({ ...cur, pickupStart: "03:30", pickupEnd: "05:00" }, cur.rev);
    assert.equal(r.ok, true);
    const d = loadDrops()[0];
    assert.deepEqual([d.pickupDate, d.pickupStart, d.pickupEnd], ["2027-03-14", "03:30", "05:00"]);
  });
  it("[#105 RD-16] a builder result for the wrong record is refused at the store and both records are unchanged", async () => {
    mem.clear();
    const A = { ...createDrop(ok), id: "A", dishName: "A dish" };
    const B = { ...createDrop(ok), id: "B", dishName: "B dish" };
    mem.set(DROPS_KEY, JSON.stringify([A, B]));
    const before = raw();
    const staleB = { ...loadDrops()[1], dishName: "stale B" };
    await assert.rejects(saveDrop(() => staleB, A.rev, A.id));
    assert.equal(raw(), before);
  });
  it("[#105 RD-17] a money-only save on a legacy invalid draft is refused and storage is unchanged", async () => {
    const cur = seedLegacy();
    const before = raw();
    await assert.rejects(saveDrop({ ...cur, priceCents: cur.priceCents + 100 }, cur.rev));
    assert.equal(raw(), before);
    assert.equal(loadDrops()[0].pickupStart, "02:15");
    assert.equal(loadDrops()[0].restaurantConfirmed, false);
  });
  it("[#105 RD-08] [#105 RD-09] [#105 RD-10] [#105 RD-11] [#105 RD-12] Chicago existence: gap refused, fall-back and spring-forward day times accepted, untimed allowed", () => {
    assert.equal(existsInPickupZone("2027-03-14", "02:15"), false);
    assert.equal(existsInPickupZone("2027-03-14", "03:30"), true);
    assert.equal(existsInPickupZone("2027-11-07", "01:30"), true);
    assert.equal(existsInPickupZone("2027-02-29", "10:00"), false);
    assert.equal(existsInPickupZone("2027-02-30", "10:00"), false);
    assert.ok(timingErrors({ pickupDate: "2027-03-14", pickupStart: "02:15", pickupEnd: "03:30" }).window);
    assert.ok(timingErrors({ pickupDate: "2027-03-14", pickupStart: "03:30", pickupEnd: "05:00", cutoffDate: "2027-03-14", cutoffTime: "02:15" }).cutoff);
    assert.deepEqual(timingErrors({ pickupDate: "2027-11-07", pickupStart: "01:30", pickupEnd: "03:30" }), {});
    assert.deepEqual(timingErrors({}), {});
  });
});
