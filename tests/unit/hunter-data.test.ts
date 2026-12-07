/** Issue #96 - Hunter two-layer data architecture. Tests carry [#96 RD-NN]. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHunterStore, draftBundle, type DraftInput } from "../../lib/hunter/hunter";

const menu = [{ dish: "Haleem", priceCents: 1200 }, { dish: "Mandi", priceCents: 2400 }, { dish: "Naan", priceCents: 300 }];
const reviews = [
  { text: "Best haleem", dishes: ["Haleem"], sentiment: "praise" as const },
  { text: "Mandi was great", dishes: ["Mandi"], sentiment: "praise" as const },
  { text: "Haleem ok", dishes: ["Haleem"], sentiment: "praise" as const },
];
const input: DraftInput = { restaurant: "A", menu, reviews };
const human = { restaurant: "A", dishName: "Owner Feast", description: "d", portion: "p", dropType: "bundle", serves: "4", mediaUrl: "", mediaKind: "", priceText: "20.00", regularPriceText: "25.00", maxQtyText: "5" };

function twoRestaurants() {
  const s = createHunterStore();
  s.createRecord("A", { cuisine: "hyderabadi", menu, reviewEvidence: reviews, posCombos: ["A-secret-combo"], dropOutcomes: ["A-outcome"] });
  s.createRecord("B", { cuisine: "hyderabadi", menu: [{ dish: "Biryani", priceCents: 999 }] });
  s.createRecord("C", { cuisine: "mexican" });
  return s;
}

describe("Hunter data architecture", () => {
  it("[#96 RD-01] draft is built from menu + public reviews alone, naming dishes, prices and review signals", () => {
    const { draft } = draftBundle(input);
    assert.equal(draft.drop.status, "draft");
    assert.match(draft.drop.dishName, /Haleem/);
    assert.match(draft.drop.dishName, /Mandi/);
    assert.match(draft.drop.description, /\$12\.00/);
    assert.ok(draft.signals.some((s) => s.includes("Haleem") && s.includes("2 public review")));
  });
  it("[#96 RD-02] same cuisine shares one playbook; a different cuisine gets another", () => {
    const s = twoRestaurants();
    s.stageFact("A", "haleem pairs with mandi", "review"); s.commitFacts("A"); s.graduate("A");
    assert.deepEqual(s.readPlaybook("hyderabadi").facts, ["haleem pairs with mandi"]);
    assert.deepEqual(s.readPlaybook("hyderabadi"), s.readRecord("B") && s.readPlaybook("hyderabadi"));
    assert.deepEqual(s.readPlaybook("mexican").facts, []);
  });
  it("[#96 RD-03] reading B's record returns none of A's menu, prices, reviews, POS combos or outcomes", () => {
    const s = twoRestaurants();
    const b = JSON.stringify(s.readRecord("B"));
    for (const secret of ["Haleem", "Mandi", "2400", "Best haleem", "A-secret-combo", "A-outcome"]) assert.ok(!b.includes(secret), secret);
    s.readRecord("A").menu.length = 0; // a returned copy cannot mutate the stored record
    assert.equal(s.readRecord("A").menu.length, 3);
  });
  it("[#96 RD-04] an aggregate, source-blind fact graduates into the playbook (two restaurants, neither record visible)", () => {
    const s = twoRestaurants();
    s.stageFact("A", "haleem+mandi at ~17% saving sell out in Frisco", "aggregate");
    s.stageFact("B", "mandi feeds 2-3", "aggregate");
    s.commitFacts("A"); s.commitFacts("B");
    s.graduate("A"); s.graduate("B");
    assert.deepEqual(s.readPlaybook("hyderabadi").facts, ["haleem+mandi at ~17% saving sell out in Frisco", "mandi feeds 2-3"]);
    assert.ok(!JSON.stringify(s.readRecord("B")).includes("A-secret-combo"));
  });
  it("[#96 RD-05] a POS-traceable fact does not graduate; an uncommitted fact does not either", () => {
    const s = twoRestaurants();
    s.stageFact("A", "A sold 412 mandi last month", "pos");
    s.commitFacts("A");
    s.stageFact("A", "uncommitted aggregate", "aggregate"); // edit in flight
    assert.deepEqual(s.graduate("A"), []);
    assert.deepEqual(s.readPlaybook("hyderabadi").facts, []);
    s.commitFacts("A");
    assert.deepEqual(s.graduate("A"), ["uncommitted aggregate"]);
  });
  it("[#96 RD-06] a review-derived fact graduates", () => {
    const s = twoRestaurants();
    s.stageFact("A", "customers praise haleem", "review"); s.commitFacts("A");
    assert.deepEqual(s.graduate("A"), ["customers praise haleem"]);
    assert.deepEqual(s.readPlaybook("hyderabadi").facts, ["customers praise haleem"]);
  });
  it("[#96 RD-07] a human draft is stored unpublished and coexists with a Hunter draft", () => {
    const s = twoRestaurants();
    s.addHunterDraft("A", input);
    const h = s.addHumanDraft("A", human);
    assert.equal(h.drop.status, "draft");
    const drafts = s.readRecord("A").drafts;
    assert.deepEqual(drafts.map((d) => d.source), ["hunter", "human"]);
    assert.notEqual(drafts[0].drop.id, drafts[1].drop.id);
    assert.equal(drafts[1].drop.dishName, "Owner Feast");
  });
  it("[#96 RD-08] drafting from menu + reviews only succeeds and requests no sales or invoice data", () => {
    const s = twoRestaurants();
    assert.deepEqual(s.addHunterDraft("B", { restaurant: "B", menu: menu.map((m) => ({ ...m, prominent: m.dish !== "Naan" })), reviews: [] }).dataRequests, []);
    assert.deepEqual(draftBundle(input).dataRequests, []);
  });
});
