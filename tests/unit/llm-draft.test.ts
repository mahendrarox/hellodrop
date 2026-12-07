/** Issue #117 (H11) - LLM-assisted drafts (UC-165-168). Tests carry [#117 RD-NN]. No test depends on a live LLM. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BAD_TIMING_NOTICE, LLM_FAILED_NOTICE, SERVES_ONE_NOTICE, VIDEO_NOTICE, createLlmDraft, ruleBasedClient, type ApprovedInfo, type LlmClient, type LlmProposal } from "../../lib/hunter/llm-draft";
import { confirmDrop, editDrop, type Drop } from "../../lib/drops/drop";
import { addDrop, loadDrops } from "../../app/drops/store";

function fakeStorage() {
  const m = new Map<string, string>();
  (globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}
const approved: ApprovedInfo = {
  restaurant: "Spice House",
  menu: [{ dish: "Haleem", priceCents: 1200, videoUrl: "/v/haleem.mp4" }, { dish: "Mandi", priceCents: 2400, videoUrl: "/v/mandi.mp4" }, { dish: "Naan" }, { dish: "Raita", priceCents: 400 }],
};
const TODAY = "2026-12-07"; // a Monday
const fixed = (p: Partial<LlmProposal>): LlmClient => async () => ({ dishes: ["Haleem"], description: "Slow-cooked Haleem.", offerCopy: "Pick up Haleem for $12.00.", ...p });
const draft = async (instruction: string, client: LlmClient = ruleBasedClient) => {
  const r = await createLlmDraft(instruction, approved, client, TODAY);
  assert.ok(r.ok, "expected a draft");
  return r;
};
const refused = async (instruction: string, client: LlmClient = ruleBasedClient) => {
  const r = await createLlmDraft(instruction, approved, client, TODAY);
  assert.ok(!r.ok, "expected a refusal");
  return r.notice;
};

describe("LLM drafts", () => {
  it("[#117 RD-01] an instruction naming a dish and a day creates a draft; a day without times stores start and end empty", async () => {
    const a = await draft("Make a Haleem Drop for 2026-12-12");
    assert.equal(a.drop.dishName, "Haleem");
    assert.equal(a.drop.pickupDate, "2026-12-12");
    assert.equal(a.drop.pickupStart, "");
    assert.equal(a.drop.pickupEnd, "");
    const b = await draft("Haleem drop on Friday");
    assert.equal(b.drop.pickupDate, "2026-12-11");
    assert.equal(b.drop.pickupStart, "");
    assert.equal(b.drop.pickupEnd, "");
    const c = await draft("Haleem drop on Friday 5pm to 7pm");
    assert.deepEqual([c.drop.pickupStart, c.drop.pickupEnd], ["17:00", "19:00"]);
  });

  it("[#117 RD-02] dish and price are asserted as a pair; an off-menu dish is absent; an unpriced menu dish carries no price", async () => {
    const h = await draft("Haleem drop");
    assert.deepEqual([h.drop.dishName, h.drop.priceCents], ["Haleem", 1200]);
    const m = await draft("Mandi drop");
    assert.deepEqual([m.drop.dishName, m.drop.priceCents], ["Mandi", 2400]);
    // an LLM that invents a dish and a price: neither reaches the draft
    const inv = await draft("Haleem and Biryani", fixed({ dishes: ["Haleem", "Biryani"] }));
    assert.deepEqual([inv.drop.dishName, inv.drop.priceCents], ["Haleem", 1200]);
    assert.ok(!inv.drop.dishName.includes("Biryani"));
    const n = await draft("Naan drop");
    assert.deepEqual([n.drop.dishName, n.drop.priceCents], ["Naan", 0]);
    assert.equal(n.drop.regularPriceCents, 0);
    assert.match(await refused("Biryani drop", fixed({ dishes: ["Biryani"] })), /approved menu/);
  });

  it("[#117 RD-03] the description and the offer copy are each asserted exactly", async () => {
    const good = await draft("Haleem drop", fixed({}));
    assert.equal(good.drop.description, "Slow-cooked Haleem.");
    assert.equal(good.drop.offerCopy, "Pick up Haleem for $12.00.");
    // rejected copy falls back to the exact templates, each asserted on its own
    const FALLBACK_DESC = "Haleem from the restaurant's menu.";
    const FALLBACK_COPY = "Pick up Haleem for $12.00.";
    const cases: Partial<LlmProposal>[] = [
      { description: "The best Haleem, loved by all, 5 stars", offerCopy: "Best Haleem in town, loved, 5 stars" },
      { description: "Mandi from the restaurant's menu.", offerCopy: "Pick up Mandi for $24.00." },
      { description: "Haleem for $1.00.", offerCopy: "Haleem for only $1.00!" },
      { description: "", offerCopy: "" },
      { description: "Tasty stew.", offerCopy: "Come eat." },
    ];
    for (const c of cases) {
      const r = await draft("Haleem drop", fixed(c));
      assert.equal(r.drop.description, FALLBACK_DESC);
      assert.equal(r.drop.offerCopy, FALLBACK_COPY);
    }
    // each field is judged on its own: a good description with bad copy keeps the description only
    const mixed = await draft("Haleem drop", fixed({ offerCopy: "Loved by everyone" }));
    assert.equal(mixed.drop.description, "Slow-cooked Haleem.");
    assert.equal(mixed.drop.offerCopy, FALLBACK_COPY);
    // an unpriced dish's fallback copy states no price
    const n = await draft("Naan drop", fixed({ dishes: ["Naan"], description: "", offerCopy: "" }));
    assert.equal(n.drop.description, "Naan from the restaurant's menu.");
    assert.equal(n.drop.offerCopy, "Pick up Naan.");
  });

  it("[#117 RD-04] a dish with an approved video carries exactly that video", async () => {
    const h = await draft("Haleem drop");
    assert.deepEqual([h.drop.mediaUrl, h.drop.mediaKind], ["/v/haleem.mp4", "video"]);
    assert.deepEqual(h.notices, []);
    const m = await draft("Mandi drop");
    assert.equal(m.drop.mediaUrl, "/v/mandi.mp4");
  });

  it("[#117 RD-05] a dish with no approved video carries no video, gets the notice, and never another dish's video", async () => {
    const r = await draft("Raita drop", fixed({ dishes: ["Raita"], description: "Cool Raita.", offerCopy: "Pick up Raita." }));
    assert.equal(r.drop.mediaUrl, "");
    assert.equal(r.drop.mediaKind, "");
    assert.deepEqual(r.notices, [VIDEO_NOTICE]);
    assert.equal(VIDEO_NOTICE, "Video needed — no approved video for this dish.");
  });

  it("[#117 RD-06] the LLM draft is stored unpublished", async () => {
    fakeStorage();
    const r = await draft("Haleem drop");
    await addDrop(r.drop);
    const s = loadDrops()[0];
    assert.equal(s.status, "draft");
    assert.equal(s.published, false);
    assert.equal(s.restaurantConfirmed, false);
  });

  it("[#117 RD-07] an existing draft is never overwritten; it is unchanged after reload", async () => {
    fakeStorage();
    const first = await draft("Haleem drop");
    await addDrop(first.drop);
    const before = JSON.stringify(loadDrops()[0]);
    const second = await draft("Mandi drop");
    await addDrop(second.drop);
    const all = loadDrops();
    assert.equal(all.length, 2);
    assert.equal(JSON.stringify(all.find((d) => d.id === first.drop.id)), before);
    assert.equal(all.find((d) => d.id === second.drop.id)!.dishName, "Mandi");
    // the same instruction twice is two separate drafts too
    const again = await draft("Haleem drop");
    assert.notEqual(again.drop.id, first.drop.id);
  });

  it("[#117 RD-08] two concurrent LLM drafts are both stored, each with its own dish", async () => {
    fakeStorage();
    const [a, b] = await Promise.all([draft("Haleem drop"), draft("Mandi drop")]);
    await Promise.all([addDrop(a.drop), addDrop(b.drop)]);
    const all = loadDrops();
    assert.equal(all.length, 2);
    assert.notEqual(a.drop.id, b.drop.id);
    assert.equal(all.find((d) => d.id === a.drop.id)!.dishName, "Haleem");
    assert.equal(all.find((d) => d.id === b.drop.id)!.dishName, "Mandi");
  });

  it("[#117 RD-09] an LLM failure creates no draft and returns the exact error notice", async () => {
    fakeStorage();
    const notice = await refused("Haleem drop", async () => { throw new Error("down"); });
    assert.equal(notice, "Draft not created — the AI service is unavailable. Try again.");
    assert.equal(notice, LLM_FAILED_NOTICE);
    assert.equal(await refused("Haleem drop", async () => undefined as never), LLM_FAILED_NOTICE); // garbage output is a failure too
    assert.equal(loadDrops().length, 0);
  });

  it("[#117 RD-10] a serves-1 instruction is refused with the exact notice, never silently floored", async () => {
    assert.equal(await refused("A single-serving Haleem drop"), "Draft not created — a Drop must serve 2 or more people.");
    assert.equal(await refused("Haleem drop, serves 1"), SERVES_ONE_NOTICE);
    // an LLM that proposes serves 1 on its own is refused by the validator too
    assert.equal(await refused("Haleem drop", fixed({ serves: "1" })), SERVES_ONE_NOTICE);
    assert.equal((await draft("Haleem drop serves 4")).drop.serves, "4");
  });

  it("[#117 RD-11] a date-only draft stores, and confirmDrop refuses it until start and end times are added", async () => {
    fakeStorage();
    const r = await draft("Haleem drop on 2026-12-12");
    await addDrop(r.drop);
    const stored = loadDrops()[0];
    assert.deepEqual([stored.pickupDate, stored.pickupStart, stored.pickupEnd], ["2026-12-12", "", ""]);
    const full: Drop = { ...stored, portion: "1 tray", maxQty: 10 };
    assert.throws(() => confirmDrop(full), /pickup date, start time and end time/);
    assert.throws(() => editDrop(full, { pickupStart: "17:00" }), /pickup date, start time and end time/); // half a window is still refused
    const done = editDrop(full, { pickupStart: "17:00", pickupEnd: "19:00" });
    assert.equal(confirmDrop(done).restaurantConfirmed, true);
    // a half window from the instruction is refused at creation
    assert.equal(await refused("Haleem drop on 2026-12-12", fixed({ pickupDate: "2026-12-12", pickupStart: "17:00" })), BAD_TIMING_NOTICE);
  });
});
