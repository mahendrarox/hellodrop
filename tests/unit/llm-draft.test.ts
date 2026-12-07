/** Issue #123 (H11, UC-165-168) - LLM draft from an instruction. Tests carry [#123 RD-NN]. */
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { BAD_APPROVED_NOTICE, LLM_FAIL_NOTICE, MISMATCH_NOTICE, NO_DISH_NOTICE, SERVES_NOTICE, VIDEO_NOTICE, BAD_DATE_NOTICE, draftFromInstruction, dishRequests, parseServes, resolveApprovedVideo, ruleBasedClient, todayInPickupZone, type ApprovedInfo, type LlmClient, type LlmProposal, type LlmRequest } from "../../lib/hunter/llm-draft";
import { APPROVED_INFO } from "../../lib/hunter/approved-info";
import { createLlmDraft } from "../../app/drops/llm-create";
import { DROPS_KEY, NO_LOCKS_REFUSAL, addDrop, addDropUnique, loadDrops, saveDrop } from "../../app/drops/store";
import { PUBLISHED_REFUSAL, confirmDrop, createDrop, editDrop, isRealDate, timingErrors, type Drop } from "../../lib/drops/drop";

const NOW = new Date(Date.UTC(2026, 11, 7, 18, 0)); // Monday 2026-12-07
let mem: Map<string, string>;
beforeEach(() => {
  mem = new Map();
  (globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
});
const raw = () => mem.get(DROPS_KEY) ?? null;
const good = (over: Partial<LlmProposal> = {}): LlmProposal => ({ dishes: ["Haleem"], pickupDate: "2026-12-11", description: "Slow-cooked Haleem.", offerCopy: "Order Haleem for pickup.", ...over });
function counting(p: LlmProposal | ((r: LlmRequest) => LlmProposal)) {
  const c = { calls: 0 };
  const client: LlmClient = async (r) => { c.calls += 1; return typeof p === "function" ? p(r) : p; };
  return { c, client };
}
const approvedCopy = (): ApprovedInfo => structuredClone(APPROVED_INFO);
async function must(instruction: string, client: LlmClient, approved = APPROVED_INFO) {
  const out = await draftFromInstruction(instruction, approved, client, NOW, () => "id1");
  assert.ok(out.ok, JSON.stringify(out));
  return out;
}

describe("[#123] RD-01 instruction creates a draft", () => {
  it("[#123 RD-01] a dish and a day in the instruction become a draft carrying that dish and day", async () => {
    const out = await must("Make a Haleem drop for 2026-12-11", counting(good()).client);
    assert.equal(out.drop.dishName, "Haleem");
    assert.equal(out.drop.pickupDate, "2026-12-11");
    assert.equal(out.drop.pickupStart, "");
    assert.equal(out.drop.pickupEnd, "");
  });
  it("[#123 RD-01] the proposal's dish and day must match the instruction", async () => {
    const wrongDish = counting(good({ dishes: ["Mandi"] }));
    assert.deepEqual(await draftFromInstruction("Haleem on 2026-12-11", APPROVED_INFO, wrongDish.client, NOW), { ok: false, notice: MISMATCH_NOTICE });
    const wrongDay = counting(good({ pickupDate: "2026-12-12" }));
    assert.deepEqual(await draftFromInstruction("Haleem on 2026-12-11", APPROVED_INFO, wrongDay.client, NOW), { ok: false, notice: MISMATCH_NOTICE });
  });
  it("[#123 RD-01] an instruction naming no approved dish is refused with NO_DISH_NOTICE before the LLM is called, per input, storage unchanged", async () => {
    for (const ins of ["Make a Lobster drop on Friday", "Lobster", "Make something nice", ""]) {
      const before = raw();
      const { c, client } = counting(good());
      const out = await createLlmDraft(ins, { client, now: NOW });
      assert.deepEqual(out, { ok: false, notice: NO_DISH_NOTICE }, ins);
      assert.equal(c.calls, 0, `client called for ${JSON.stringify(ins)}`);
      assert.equal(raw(), before, ins);
    }
  });
  it("[#123 RD-01] an off-menu request paired with an on-menu proposal is refused with zero calls and unchanged storage", async () => {
    const before = raw();
    const { c, client } = counting(good({ dishes: ["Haleem"] }));
    assert.deepEqual(await createLlmDraft("Lobster please", { client, now: NOW }), { ok: false, notice: NO_DISH_NOTICE });
    assert.equal(c.calls, 0);
    assert.equal(raw(), before);
  });
  it("[#123 RD-01] a dish named under negation is not requested: 'Haleem, not Mandi, on Friday' stores Haleem only", async () => {
    const out = await createLlmDraft("Haleem, not Mandi, on Friday", { now: NOW }); // the rule-based client
    assert.ok(out.ok);
    assert.equal(out.ok && out.drop.dishName, "Haleem");
    assert.equal(loadDrops().length, 1);
    assert.equal(loadDrops()[0].dishName, "Haleem");
    // a client that ignores the exclusion is refused, not stored
    const before = raw();
    const bad = counting(good({ dishes: ["Haleem", "Mandi"], pickupDate: "2026-12-11" }));
    assert.deepEqual(await createLlmDraft("Haleem, not Mandi, on Friday", { client: bad.client, now: NOW }), { ok: false, notice: MISMATCH_NOTICE });
    assert.equal(raw(), before);
    // other phrasings, and instructions whose dishes cannot be determined
    for (const ins of ["Haleem without Mandi", "No Mandi, Haleem", "Haleem but not Mandi", "Haleem. Don't make Mandi."]) {
      assert.deepEqual(dishRequests(ins, APPROVED_INFO.menu).requested.map((d) => d.dish), ["Haleem"], ins);
    }
    for (const ins of ["not Mandi", "Haleem, not Haleem", "no Mandi or Naan"]) {
      const b = raw(); const k = counting(good());
      assert.deepEqual(await createLlmDraft(ins, { client: k.client, now: NOW }), { ok: false, notice: NO_DISH_NOTICE }, ins);
      assert.equal(k.c.calls, 0); assert.equal(raw(), b);
    }
  });
  it("[#123 RD-01] weekday resolution uses today in PICKUP_TIMEZONE (Thursday evening Chicago is already Friday UTC)", async () => {
    const instant = new Date(Date.UTC(2026, 11, 11, 5, 30)); // Thu 2026-12-10 23:30 CST == Fri 05:30 UTC
    assert.equal(todayInPickupZone(instant), "2026-12-10");
    const out = await draftFromInstruction("Haleem on Friday", APPROVED_INFO, ruleBasedClient, instant, () => "id1");
    assert.ok(out.ok);
    assert.equal(out.ok && out.drop.pickupDate, "2026-12-11"); // UTC "today" would have given 2026-12-18
  });
  it("[#123 RD-01] a date-only day is stored with start and end empty, and an impossible written date is refused before the LLM", async () => {
    const stored = await createLlmDraft("Haleem on Friday", { now: NOW });
    assert.ok(stored.ok);
    const rec = loadDrops()[0];
    assert.deepEqual([rec.pickupDate, rec.pickupStart, rec.pickupEnd], ["2026-12-11", "", ""]);
    const before = raw(); const k = counting(good());
    assert.deepEqual(await createLlmDraft("Haleem on 2027-02-30", { client: k.client, now: NOW }), { ok: false, notice: BAD_DATE_NOTICE });
    assert.equal(k.c.calls, 0); assert.equal(raw(), before);
  });
});

describe("[#123] RD-02 approved info only", () => {
  it("[#123 RD-02] each dish carries exactly its approved price, as a pair; an unpriced dish has none; off-menu dishes never appear", async () => {
    const h = await must("Haleem for 2026-12-11", counting(good()).client);
    assert.deepEqual([h.drop.dishName, h.drop.priceCents], ["Haleem", 1200]);
    const m = await must("Mandi", ruleBasedClient);
    assert.deepEqual([m.drop.dishName, m.drop.priceCents], ["Mandi", 2400]);
    const n = await must("Naan", ruleBasedClient);
    assert.deepEqual([n.drop.dishName, n.drop.priceCents], ["Naan", 0]);
    const off = await must("Haleem and Lobster", ruleBasedClient);
    assert.equal(off.drop.dishName, "Haleem");
    assert.ok(!JSON.stringify(off.drop).includes("Lobster"));
    const multi = await must("Haleem and Mandi", ruleBasedClient);
    assert.deepEqual([multi.drop.dishName, multi.drop.priceCents], ["Haleem + Mandi", 3600]);
  });
  it("[#123 RD-02] a client that mutates its copy changes neither the stored price nor the original menu", async () => {
    const menu = approvedCopy();
    const mutating: LlmClient = async (r) => { r.approved.menu[0].priceCents = 1; r.approved.menu.push({ dish: "Lobster", priceCents: 1 }); return good(); };
    const out = await must("Haleem on 2026-12-11", mutating, menu);
    assert.equal(out.drop.priceCents, 1200);
    assert.deepEqual(menu, APPROVED_INFO);
  });
  it("[#123 RD-02] a getter proposal that returns approved text first and unchecked text second cannot change the stored value", async () => {
    let reads = 0;
    const getter: LlmClient = async () => ({
      dishes: ["Haleem"], pickupDate: "2026-12-11",
      get description() { reads += 1; return reads === 1 ? "Slow-cooked Haleem." : "Haleem is the best in town, 99 cents."; },
      get offerCopy() { reads += 1; return reads <= 2 ? "Order Haleem for pickup." : "Free lobster with Haleem."; },
    } as LlmProposal);
    const out = await must("Haleem on 2026-12-11", getter);
    assert.equal(out.drop.description, "Slow-cooked Haleem.");
    assert.equal(out.drop.offerCopy, "Order Haleem for pickup.");
    assert.ok(reads <= 2, `each copy field is read once, saw ${reads} reads`);
  });
  it("[#123 RD-02] the stored string equals the normalized validated string, internal whitespace included", async () => {
    const out = await must("Haleem on 2026-12-11", counting(good({ description: "  Slow-cooked \n  Haleem.  ", offerCopy: "Order   Haleem\tfor pickup." })).client);
    assert.equal(out.drop.description, "Slow-cooked Haleem.");
    assert.equal(out.drop.offerCopy, "Order Haleem for pickup.");
  });
  it("[#123 RD-02] prose with an off-menu item or a bare price is refused in the description AND in the offer copy, each independently", async () => {
    const fb = { description: "Haleem from the restaurant's menu.", offerCopy: "Pick up Haleem." };
    for (const bad of ["Haleem with lobster.", "Haleem for 99 cents.", "Haleem and Mandi.", "Haleem, now ninety nine cents."]) {
      const d = await must("Haleem on 2026-12-11", counting(good({ description: bad })).client);
      assert.equal(d.drop.description, fb.description, bad);
      assert.equal(d.drop.offerCopy, "Order Haleem for pickup.", bad);
      const o = await must("Haleem on 2026-12-11", counting(good({ offerCopy: bad })).client);
      assert.equal(o.drop.offerCopy, fb.offerCopy, bad);
      assert.equal(o.drop.description, "Slow-cooked Haleem.", bad);
    }
  });
  it("[#123 RD-02] invalid approved info is refused with BAD_APPROVED_NOTICE, zero calls, unchanged storage, per input", async () => {
    const mk = (m: unknown): ApprovedInfo => ({ restaurant: "Spice House", menu: [m as never] });
    const cases: ApprovedInfo[] = [
      mk({ dish: "Haleem", priceCents: -5 }), mk({ dish: "Haleem", priceCents: 12.5 }), mk({ dish: "Haleem", priceCents: 0 }), mk({ dish: "Haleem", priceCents: "12" }),
      mk({ dish: "Haleem", videoUrl: "https://evil.example/x.webm" }), mk({ dish: "Haleem", videoUrl: "javascript:alert(1)" }), mk({ dish: "" }),
      { restaurant: "", menu: [] }, { restaurant: "Spice House", menu: "nope" as never },
    ];
    for (const [i, a] of cases.entries()) {
      const before = raw(); const { c, client } = counting(good());
      assert.deepEqual(await createLlmDraft("Haleem on 2026-12-11", { approved: a, client, now: NOW }), { ok: false, notice: BAD_APPROVED_NOTICE }, `case ${i}`);
      assert.equal(c.calls, 0, `case ${i}`);
      assert.equal(raw(), before, `case ${i}`);
    }
  });
  it("[#123 RD-02] direct-store refusals assert the exact error and unchanged raw bytes per attempt", async () => {
    const base = createDrop({ restaurant: "R", dishName: "D", description: "d", portion: "p", dropType: "bundle", serves: "2", mediaUrl: "", mediaKind: "", priceText: "10.00", regularPriceText: "12.00", maxQtyText: "5" });
    await addDrop(base);
    const attempts: Array<[Drop, string]> = [
      [{ ...base, id: "a", priceCents: -100 }, "Refused: money and quantity must be whole positive numbers"],
      [{ ...base, id: "b", priceCents: 10.5 }, "Refused: money and quantity must be whole positive numbers"],
      [{ ...base, id: "c", serves: "1" as never }, "A Drop must serve 2 or more people"],
    ];
    for (const [d, msg] of attempts) {
      const before = raw();
      await assert.rejects(addDrop(d), (e: Error) => e.message === msg);
      assert.equal(raw(), before);
    }
  });
  it("[#123 RD-02] the approved video reference resolves to a playable asset only for known references", () => {
    assert.equal(resolveApprovedVideo("approved-video:haleem"), "/approved-video/haleem.webm");
    assert.equal(resolveApprovedVideo("approved-video:unknown"), null);
  });
});

describe("[#123] RD-03 offer copy", () => {
  it("[#123 RD-03] description and offer copy are each asserted exactly; the fallbacks are distinct strings", async () => {
    const g = await must("Haleem on 2026-12-11", counting(good()).client);
    assert.equal(g.drop.description, "Slow-cooked Haleem.");
    assert.equal(g.drop.offerCopy, "Order Haleem for pickup.");
    const f = await must("Haleem on 2026-12-11", counting(good({ description: "x 1", offerCopy: "y 2" })).client);
    assert.equal(f.drop.description, "Haleem from the restaurant's menu.");
    assert.equal(f.drop.offerCopy, "Pick up Haleem.");
    assert.notEqual(g.drop.description, f.drop.description);
    assert.notEqual(g.drop.offerCopy, f.drop.offerCopy);
  });
  it("[#123 RD-03] reverse mixed case: rejected description with accepted offer, and the other way round", async () => {
    const a = await must("Haleem on 2026-12-11", counting(good({ description: "Haleem is amazing." })).client);
    assert.equal(a.drop.description, "Haleem from the restaurant's menu.");
    assert.equal(a.drop.offerCopy, "Order Haleem for pickup.");
    const b = await must("Haleem on 2026-12-11", counting(good({ offerCopy: "Haleem is ready for pickup." })).client);
    assert.equal(b.drop.description, "Slow-cooked Haleem.");
    assert.equal(b.drop.offerCopy, "Pick up Haleem.");
  });
  it("[#123 RD-03] copy for another dish, popularity or review claims, unapproved facts, and empty or punctuation-only input are refused, each field independently", async () => {
    for (const bad of ["Mandi rice with meat.", "Haleem is the most popular dish.", "Haleem has great reviews.", "Haleem is ready for pickup.", "Haleem is spicy.", "...", "", "   ", "Haleem", "Order Haleem for pickup. Haleem is fresh."]) {
      const d = await must("Haleem on 2026-12-11", counting(good({ description: bad })).client);
      assert.equal(d.drop.description, "Haleem from the restaurant's menu.", `description ${JSON.stringify(bad)}`);
      const o = await must("Haleem on 2026-12-11", counting(good({ offerCopy: bad })).client);
      assert.equal(o.drop.offerCopy, "Pick up Haleem.", `offer ${JSON.stringify(bad)}`);
    }
  });
  it("[#123 RD-03] offer copy never embeds a price: changing the selling price leaves no stale price in the stored copy", async () => {
    const f = await must("Haleem on 2026-12-11", counting(good({ offerCopy: "..." })).client);
    assert.ok(!/\$|\d/.test(f.drop.offerCopy ?? ""));
    await createLlmDraft("Haleem on Friday", { now: NOW, client: counting(good({ offerCopy: "..." })).client });
    const d = loadDrops()[0];
    const e = editDrop({ ...d, maxQty: 10 }, { priceCents: 900 });
    const saved = await saveDrop({ ...e, maxQty: 10 }, d.rev, d.id);
    assert.ok(saved.ok);
    const after = loadDrops()[0];
    assert.equal(after.priceCents, 900);
    assert.ok(!(after.offerCopy ?? "").includes("12.00"));
    assert.ok(!(after.offerCopy ?? "").includes("$"));
  });
});

describe("[#123] RD-04 / RD-05 video", () => {
  it("[#123 RD-04] a dish with an approved video carries exactly that approved identifier", async () => {
    const out = await must("Haleem on 2026-12-11", counting(good()).client);
    assert.equal(out.drop.mediaUrl, "approved-video:haleem");
    assert.equal(out.drop.mediaKind, "video");
    assert.deepEqual(out.notices, []);
  });
  it("[#123 RD-05] a dish with no approved video carries no video and the exact notice, never another dish's video", async () => {
    const out = await must("Mandi", ruleBasedClient);
    assert.equal(out.drop.mediaUrl, "");
    assert.equal(out.drop.mediaKind, "");
    assert.deepEqual(out.notices, [VIDEO_NOTICE]);
    assert.equal(VIDEO_NOTICE, "Video needed — no approved video for this dish.");
  });
});

describe("[#123] RD-06 unpublished", () => {
  it("[#123 RD-06] an LLM draft is stored with published written explicitly false on the raw record", async () => {
    await createLlmDraft("Haleem on Friday", { now: NOW });
    const rec = (JSON.parse(raw()!) as Array<Record<string, unknown>>)[0];
    assert.ok(Object.prototype.hasOwnProperty.call(rec, "published"));
    assert.strictEqual(rec.published, false);
    assert.equal(rec.status, "draft");
    assert.equal(rec.restaurantConfirmed, false);
  });
  it("[#123 RD-06] no write path persists published:true: create, save and patch, confirmed or not; raw bytes preserved per refusal", async () => {
    await createLlmDraft("Haleem on Friday", { now: NOW });
    const d = loadDrops()[0];
    const attempts: Array<() => Promise<unknown>> = [
      () => addDrop({ ...d, id: "x1", published: true }),
      () => addDropUnique({ ...d, id: "x2", published: true }),
      () => addDrop({ ...d, id: "x3", published: true, restaurantConfirmed: true }),
      () => saveDrop({ ...d, published: true }, d.rev),
      () => saveDrop({ ...d, published: true, restaurantConfirmed: true }, d.rev),
      () => saveDrop(() => ({ ...d, published: true }), d.rev, d.id),
      () => saveDrop({ ...d, dishName: "Haleem", published: true, description: "other" }, d.rev),
    ];
    for (const [i, a] of attempts.entries()) {
      const before = raw();
      await assert.rejects(a(), (e: Error) => e.message === PUBLISHED_REFUSAL, `attempt ${i}`);
      assert.equal(raw(), before, `attempt ${i}`);
    }
    assert.throws(() => editDrop(d, { published: true } as never), (e: Error) => e.message === PUBLISHED_REFUSAL);
    const ok = await saveDrop({ ...d, portion: "bigger" }, d.rev);
    assert.ok(ok.ok);
    assert.strictEqual((JSON.parse(raw()!) as Array<{ published: boolean }>)[0].published, false);
  });
});

describe("[#123] RD-07 existing draft kept", () => {
  it("[#123 RD-07] a second LLM draft is stored separately and the first is byte-identical", async () => {
    await createLlmDraft("Haleem on Friday", { now: NOW });
    const first = JSON.stringify((JSON.parse(raw()!) as unknown[])[0]);
    await createLlmDraft("Mandi on Friday", { now: NOW });
    const list = JSON.parse(raw()!) as Array<{ dishName: string }>;
    assert.equal(list.length, 2);
    assert.equal(JSON.stringify(list[1]), first);
    assert.deepEqual(list.map((x) => x.dishName), ["Mandi", "Haleem"]);
  });
});

describe("[#123] RD-08 concurrent creation", () => {
  it("[#123 RD-08] two drafts created at once are both stored (locks present)", async () => {
    let chain: Promise<unknown> = Promise.resolve();
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { locks: { request: (_n: string, fn: () => Promise<unknown>) => { const r = chain.then(fn); chain = r.catch(() => 0); return r; } } } });
    try {
      await Promise.all([createLlmDraft("Haleem on Friday", { now: NOW }), createLlmDraft("Mandi on Friday", { now: NOW })]);
      assert.deepEqual(loadDrops().map((x) => x.dishName).sort(), ["Haleem", "Mandi"]);
    } finally { delete (globalThis as { navigator?: unknown }).navigator; }
  });
  it("[#123 RD-08] a forced duplicate id never overwrites the first draft: it is retried, or rejected when it cannot be", async () => {
    const dup = () => "same-id";
    await createLlmDraft("Haleem on Friday", { now: NOW, makeId: dup });
    const firstBytes = raw();
    const out = await createLlmDraft("Mandi on Friday", { now: NOW, makeId: dup });
    assert.ok(out.ok);
    const list = loadDrops();
    assert.equal(list.length, 2);
    assert.equal(list.find((x) => x.id === "same-id")?.dishName, "Haleem");
    const before = raw();
    await assert.rejects(addDropUnique({ ...list[0] }), (e: Error) => e.message === "Refused: a Drop with this id already exists");
    assert.equal(raw(), before);
    assert.ok(firstBytes && before!.includes(JSON.stringify(JSON.parse(firstBytes)[0])));
  });
  it("[#123 RD-08] without Web Locks in a browser context the write is refused, never a silent lossy success", async () => {
    (globalThis as { window?: unknown }).window = {};
    try {
      const before = raw();
      const out = await createLlmDraft("Haleem on Friday", { now: NOW });
      assert.equal(out.ok, false);
      await assert.rejects(addDropUnique(createDrop({ restaurant: "R", dishName: "D", description: "d", portion: "p", dropType: "bundle", serves: "2", mediaUrl: "", mediaKind: "", priceText: "1", regularPriceText: "1", maxQtyText: "1" })), (e: Error) => e.message === NO_LOCKS_REFUSAL);
      assert.equal(raw(), before);
    } finally { delete (globalThis as { window?: unknown }).window; }
  });
});

describe("[#123] RD-09 LLM failure", () => {
  it("[#123 RD-09] a failing client creates no draft, shows the exact notice, and invents nothing", async () => {
    const before = raw();
    const failing: LlmClient = async () => { throw new Error("boom"); };
    assert.deepEqual(await createLlmDraft("Haleem on Friday", { client: failing, now: NOW }), { ok: false, notice: LLM_FAIL_NOTICE });
    assert.equal(LLM_FAIL_NOTICE, "Draft not created — the AI service is unavailable. Try again.");
    assert.equal(raw(), before);
    const empty = (async () => ({})) as unknown as LlmClient;
    assert.deepEqual(await createLlmDraft("Haleem on Friday", { client: empty, now: NOW }), { ok: false, notice: LLM_FAIL_NOTICE });
    assert.equal(raw(), before);
  });
});

describe("[#123] RD-10 serves floor", () => {
  it("[#123 RD-10] below-floor instructions are refused with the exact notice before the LLM, with storage untouched, per input", async () => {
    assert.equal(SERVES_NOTICE, "Draft not created — a Drop must serve 2 or more people.");
    for (const ins of ["Haleem single-serving", "Haleem one person", "Haleem serves 1", "Haleem serves 0", "Haleem serves zero", "Haleem serves: 1", "Haleem serves=1", "Haleem serves - 1", "Haleem serves one", "Haleem serves -1", "Haleem serves 1.5", "Haleem serves 1 on Friday"]) {
      const before = raw(); const { c, client } = counting(good());
      assert.deepEqual(await createLlmDraft(ins, { client, now: NOW }), { ok: false, notice: SERVES_NOTICE }, ins);
      assert.equal(c.calls, 0, ins);
      assert.equal(raw(), before, ins);
    }
  });
  it("[#123 RD-10] the default applies only to an absent count; explicit counts parse, and larger counts map to 6+", () => {
    assert.deepEqual(parseServes("Haleem on Friday"), { serves: "2" });
    assert.deepEqual(parseServes("Haleem serves well"), { serves: "2" });
    assert.deepEqual(parseServes("serves 2"), { serves: "2" });
    assert.deepEqual(parseServes("serves: 4"), { serves: "4" });
    assert.deepEqual(parseServes("serves five"), { serves: "5" });
    assert.deepEqual(parseServes("serves 6"), { serves: "6+" });
    assert.deepEqual(parseServes("serves 6+"), { serves: "6+" });
    assert.deepEqual(parseServes("serves thirteen"), { serves: "6+" });
    assert.deepEqual(parseServes("serves twenty-five"), { serves: "6+" });
    assert.deepEqual(parseServes("serves 40"), { serves: "6+" });
  });
});

describe("[#123] RD-11 date-only draft", () => {
  async function dateOnly(): Promise<Drop> {
    await createLlmDraft("Haleem on Friday", { now: NOW });
    const d = loadDrops()[0];
    const r = await saveDrop({ ...d, maxQty: 10 }, d.rev);
    assert.ok(r.ok);
    return loadDrops()[0];
  }
  it("[#123 RD-11] a date-only draft stores, and confirmDrop refuses it until start and end times exist", async () => {
    const d = await dateOnly();
    assert.equal(d.priceCents, 1200);
    assert.throws(() => confirmDrop(d), /Choose the pickup date, start time and end time/);
    const full = confirmDrop({ ...d, pickupStart: "17:00", pickupEnd: "19:00" });
    assert.equal(full.restaurantConfirmed, true);
  });
  it("[#123 RD-11] no store entry point persists a confirmed date-only record; raw bytes unchanged", async () => {
    const d = await dateOnly();
    const attempts: Array<() => Promise<unknown>> = [
      () => saveDrop({ ...d, restaurantConfirmed: true }, d.rev),
      () => addDrop({ ...d, id: "c1", restaurantConfirmed: true }),
      () => addDropUnique({ ...d, id: "c2", restaurantConfirmed: true }),
    ];
    for (const [i, a] of attempts.entries()) {
      const before = raw();
      await assert.rejects(a(), /Refused: a confirmed Drop must be complete/, `attempt ${i}`);
      assert.equal(raw(), before, `attempt ${i}`);
    }
  });
  it("[#123 RD-11] the date-only branch checks calendar existence: 2027-02-30 refused, leap day accepted", async () => {
    assert.equal(isRealDate("2027-02-30"), false);
    assert.equal(isRealDate("2028-02-29"), true);
    assert.equal(isRealDate("2027-02-29"), false);
    assert.ok(Object.keys(timingErrors({ pickupDate: "2027-02-30" }, { allowDateOnly: true })).length > 0);
    assert.deepEqual(timingErrors({ pickupDate: "2028-02-29" }, { allowDateOnly: true }), {});
    const d = (await createLlmDraft("Haleem on 2026-12-11", { now: NOW }), loadDrops()[0]);
    const before = raw();
    await assert.rejects(saveDrop({ ...d, pickupDate: "2027-02-30" }, d.rev), /not valid/);
    assert.equal(raw(), before);
    const ok = await saveDrop({ ...d, pickupDate: "2028-02-29" }, d.rev);
    assert.ok(ok.ok);
  });
  it("[#123 RD-11] an offer-copy change is material: it voids a confirmation and the record requires reconfirmation", async () => {
    const d = await dateOnly();
    const confirmed = confirmDrop({ ...d, pickupStart: "17:00", pickupEnd: "19:00" });
    const r1 = await saveDrop(confirmed, d.rev);
    assert.ok(r1.ok && r1.drop.restaurantConfirmed);
    const cur = loadDrops()[0];
    const r2 = await saveDrop({ ...cur, offerCopy: "Pick up Haleem now, half price." }, cur.rev);
    assert.ok(r2.ok);
    assert.equal(r2.ok && r2.drop.restaurantConfirmed, false);
    assert.equal(r2.ok && r2.drop.confirmationVoided, true);
    assert.equal(loadDrops()[0].restaurantConfirmed, false);
    const viaEdit = editDrop(confirmed, { offerCopy: "Something else." });
    assert.equal(viaEdit.restaurantConfirmed, false);
    assert.equal(viaEdit.confirmationVoided, true);
  });
});
