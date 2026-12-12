/** Issue #97 - Hunter bundle rules (UC-644-647). Tests carry [#97 RD-NN]. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHunterStore, draftAdvancedBundle, draftBundle } from "../../lib/hunter/hunter";
import { SERVES_FLOOR_MESSAGE, createDrop, editDrop, validateDrop, savingCents } from "../../lib/drops/drop";
import { addDrop, loadDrops, saveDrop } from "../../app/studio/drops/store";

const ok = { restaurant: "Spice House", dishName: "Biryani Feast", description: "d", portion: "p", dropType: "bundle", serves: "4", mediaUrl: "", mediaKind: "", priceText: "24.00", regularPriceText: "30.00", maxQtyText: "20" };

function fakeStorage() {
  const m = new Map<string, string>();
  (globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

const menu = [
  { dish: "Haleem", priceCents: 1200, prominent: true },
  { dish: "Mandi", priceCents: 2400 },
  { dish: "Naan", priceCents: 300 },
  { dish: "Raita", priceCents: 400, prominent: true },
];
const praise = (dish: string) => ({ text: `${dish} great`, dishes: [dish], sentiment: "praise" as const });

describe("Hunter bundle rules", () => {
  it("[#97 RD-01] [#113 RD-01] [#113 RD-02] a serves-1 bundle is refused with a message, on create, edit and in the store; nothing is stored", async () => {
    fakeStorage();
    assert.equal(validateDrop({ ...ok, serves: "1" }).serves, SERVES_FLOOR_MESSAGE);
    assert.throws(() => createDrop({ ...ok, serves: "1" }), /serve 2 or more/);
    const d = createDrop(ok);
    assert.throws(() => editDrop(d, { serves: "1" as never }), /serve 2 or more/);
    await assert.rejects(addDrop({ ...d, serves: "1" as never }), /serve 2 or more/);
    assert.equal(loadDrops().length, 0);
    await addDrop(d);
    await assert.rejects(saveDrop({ ...d, serves: "1" as never }, 0), /serve 2 or more/);
    assert.equal(loadDrops()[0].serves, "4");
    assert.equal(loadDrops()[0].rev, 0);
    // #113: a serves-1 record seeded straight into storage, re-saved with serves unchanged, is refused; storage untouched
    const seeded = JSON.stringify([{ ...d, serves: "1" }]);
    localStorage.setItem("hellodrop.drops.v1", seeded);
    await assert.rejects(saveDrop({ ...loadDrops()[0], dishName: "Renamed" }, 0), /serve 2 or more/);
    assert.equal(localStorage.getItem("hellodrop.drops.v1"), seeded);
  });
  it("[#97 RD-02] the serves count is part of the stored Drop and follows an edit after reload", async () => {
    fakeStorage();
    const d = createDrop(ok);
    await addDrop(d);
    assert.equal(loadDrops()[0].serves, "4");
    const r = await saveDrop(editDrop(loadDrops()[0], { serves: "6+" }), 0);
    assert.ok(r.ok);
    assert.equal(loadDrops()[0].serves, "6+");
  });
  it("[#97 RD-03] Standard bundle dishes are menu-prominent or review-praised; a dish with neither is not chosen", () => {
    const { draft } = draftBundle({ restaurant: "A", menu, reviews: [praise("Mandi"), praise("Mandi")] });
    const names = draft.drop.portion.split(", ").sort();
    assert.deepEqual(names, ["Haleem", "Mandi"]);
    assert.ok(!draft.drop.portion.includes("Naan"));
    assert.throws(() => draftBundle({ restaurant: "A", menu: [{ dish: "Naan", priceCents: 300 }, { dish: "Raita", priceCents: 400, prominent: true }], reviews: [] }), /at least two/);
  });
  it("[#97 RD-04] Advanced bundle dishes are those ordered together at multi-serving quantities in the POS data", () => {
    const posOrders = [
      { dishes: ["Mandi", "Haleem"], servings: 4 }, { dishes: ["Haleem", "Mandi"], servings: 4 },
      { dishes: ["Naan", "Raita"], servings: 1 }, { dishes: ["Naan", "Raita"], servings: 1 }, { dishes: ["Naan", "Raita"], servings: 1 },
    ];
    const s = createHunterStore();
    s.createRecord("A", { cuisine: "hyderabadi", menu });
    const { draft } = s.addAdvancedDraft("A", { restaurant: "A", menu, posOrders });
    assert.deepEqual(draft.drop.portion.split(", ").sort(), ["Haleem", "Mandi"]);
    assert.equal(draft.drop.serves, "4");
    assert.throws(() => draftAdvancedBundle({ restaurant: "A", menu, posOrders: [{ dishes: ["Naan", "Raita"], servings: 1 }] }), /multi-serving/);
  });
  it("[#97 RD-05] a bundle priced at the sum of its singles validates and saves, with no saving shown", async () => {
    fakeStorage();
    const { draft } = draftBundle({ restaurant: "A", menu, reviews: [praise("Mandi")] });
    assert.equal(draft.drop.priceCents, draft.drop.regularPriceCents);
    assert.equal(savingCents(draft.drop), 0);
    assert.deepEqual(validateDrop({ ...ok, priceText: "30.00", regularPriceText: "30.00" }), {});
    await addDrop(draft.drop);
    assert.equal(loadDrops().length, 1);
  });
});
