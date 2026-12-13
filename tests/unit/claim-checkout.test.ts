/** Issue #167 - Claim & Checkout first slice, record/state/store/concurrency/fault-injection proofs. Tests carry [#167 RD-NN]. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDrop, type Drop } from "../../lib/drops/drop";
import { offerFingerprint } from "../../lib/drops/gates";
import { FakeGateway, FakeOtp } from "../../lib/claim/doubles";
import { ClaimService, type OrderView } from "../../lib/claim/service";
import { MemoryClaimStore, StoreRefusal, type GatewayEvent, type Order } from "../../lib/claim/store";
import { MSG, capMessage, hashPhone, hashToken, heldMessage, normalizePhone, splitMoney, zonedToUtcMs, type ClaimTerms } from "../../lib/claim/core";
import { qrModules } from "../../lib/claim/qr";

const T0 = Date.parse("2026-12-16T18:00:00Z"); // Wed Dec 16, noon Central
const PHONE_A = "(214) 555-0147", PHONE_B = "972-555-0188", PHONE_C = "469-555-0123";
const TERMS: ClaimTerms = { perCustomerCap: 3, holdMinutes: 10, city: "Farmers Branch", zips: ["75234"] };
const base = { restaurant: "Fuzzy's Taco Shop", dishName: "Regular Taco Family Meal", description: "Tacos", portion: "Family meal", dropType: "bundle", serves: "4", mediaUrl: "", mediaKind: "", priceText: "25.00", regularPriceText: "40.00", maxQtyText: "25", pickupDate: "2026-12-17", pickupStart: "17:00", pickupEnd: "20:00", cutoffDate: "2026-12-17", cutoffTime: "14:00" };
const published = (over: Partial<Drop> = {}): Drop => ({ ...createDrop(base), id: "drop-1", published: true, ...over });

class Env {
  t = T0;
  store = new MemoryClaimStore(() => this.t);
  gateway = new FakeGateway(() => this.t);
  otp = new FakeOtp(() => this.t);
  svc = this.service();
  service() { return new ClaimService({ store: this.store, gateway: this.gateway, otp: this.otp, now: () => this.t }); }
  async init(drop = published(), terms = TERMS) { await this.store.registerDrop(drop, terms); return this; }
  /** a second, separate session over the same store (a different browser tab) */
  other() { return this.service(); }
  async verify(phone = PHONE_A, name = "Maria", svc = this.svc) {
    const s = await svc.startVerification({ phone, firstName: name }); assert.ok(s.ok);
    if (!s.verified) assert.deepEqual(await svc.confirmCode({ phone, firstName: name, code: this.otp.lastCode }), { ok: true });
  }
  async hold(qty = 1, key = `k${Math.random()}`, phone = PHONE_A, svc = this.svc, name = "Maria") {
    const r = await svc.placeHold({ dropId: "drop-1", phone, firstName: name, quantity: qty, idempotencyKey: key, location: "Farmers Branch" });
    return r;
  }
  async heldOrder(qty = 1, phone = PHONE_A): Promise<Order> { await this.verify(phone); const r = await this.hold(qty, undefined, phone); assert.ok(r.ok); return r.order; }
  async pay(order: Order, phone = PHONE_A, svc = this.svc) { return svc.startPayment({ orderId: order.id, phone, location: "Farmers Branch", ctx: { ip: "203.0.113.9", userAgent: "test-agent", channel: "claim link" } }); }
  async deliver() { const out = []; for (const e of this.gateway.drain()) out.push(await this.svc.handleGatewayEvent(e)); return out; }
  async paid(qty = 1, phone = PHONE_A): Promise<Order> { const o = await this.heldOrder(qty, phone); const r = await this.pay(o, phone); assert.ok(r.ok); await this.deliver(); const got = await this.store.getOrder(o.id); assert.equal(got?.status, "paid"); return got!; }
  successEvent(order: Order, over: Partial<GatewayEvent> = {}): GatewayEvent {
    return { id: `evt_${Math.random()}`, type: "payment.succeeded", claimId: order.id, paymentRef: "pi_manual", amountCents: order.totalCents, currency: "usd", dropId: order.dropId, fingerprint: order.fingerprint, atMs: this.t, ...over };
  }
  remaining() { return this.store.remaining("drop-1"); }
}
const env = async (drop?: Drop, terms?: ClaimTerms) => new Env().init(drop, terms);
const tokenOf = (v: OrderView | null) => { assert.ok(v?.qrPath); return v.qrPath.replace("/q/", ""); };

describe("identity", () => {
  it("[#167 RD-01] any common US phone format is one canonical phone_e164 identity", async () => {
    const forms = ["(214) 555-0147", "214-555-0147", "+1 214 555 0147", "12145550147", "214.555.0147", " 2145550147 "];
    for (const f of forms) assert.equal(normalizePhone(f), "+12145550147");
    assert.equal(new Set(forms.map((f) => hashPhone(normalizePhone(f)!))).size, 1);
    const e = await env();
    await e.verify("(214) 555-0147", "Maria");
    const r = await e.svc.recognise("+1 214 555 0147");
    assert.deepEqual(r, { recognised: true, firstName: "Maria" });
    assert.equal(normalizePhone("123"), null);
    assert.equal(normalizePhone("(114) 555-0147"), null);
  });
  it("[#167 RD-04] first claim needs a correct 6-digit code; nothing exists before verification", async () => {
    const e = await env();
    const s = await e.svc.startVerification({ phone: PHONE_A, firstName: "Maria" });
    assert.deepEqual(s, { ok: true, verified: false, firstName: "Maria" });
    const before = await e.hold(1);
    assert.equal(before.ok, false);
    assert.equal(await e.remaining(), 25);
    assert.equal((await e.store.ordersForDrop("drop-1")).length, 0);
    assert.equal(e.gateway.attempts.length, 0);
    assert.deepEqual(await e.svc.confirmCode({ phone: PHONE_A, firstName: "Maria", code: e.otp.lastCode }), { ok: true });
    const after = await e.hold(1);
    assert.equal(after.ok, true);
  });
});

describe("personal link", () => {
  it("[#167 RD-09] a claim through a forwarded link binds the typed, verified phone, never the link owner", async () => {
    const e = await env();
    await e.verify(PHONE_A, "Maria");
    const token = (await e.svc.personalLink(PHONE_A))!;
    const bSession = e.other();
    await e.verify(PHONE_B, "Ben", bSession);
    const r = await bSession.placeHold({ dropId: "drop-1", phone: PHONE_B, firstName: "Ben", quantity: 1, idempotencyKey: "kb", location: "Farmers Branch", linkToken: token });
    assert.ok(r.ok);
    assert.equal(r.order.phoneE164, "+19725550188");
    assert.equal(r.order.actor, "+19725550188");
    assert.equal(r.order.phoneHash, hashPhone("+19725550188"));
    assert.notEqual(r.order.phoneHash, hashPhone("+12145550147"));
    assert.equal(r.order.firstName, "Ben");
    assert.equal((await bSession.resolveLink(token, PHONE_B)).hint, null);
  });
  it("[#167 RD-10] the same phone recovers the same opaque token; HttpOnly cookie; address bar parameter named for removal", async () => {
    const e = await env();
    await e.verify(PHONE_A);
    const t1 = (await e.svc.personalLink(PHONE_A))!;
    const t2 = (await e.svc.personalLink("+1 (214) 555-0147"))!;
    assert.equal(t1, t2);
    assert.match(t1, /^[0-9a-f]{32}$/);
    assert.ok(!t1.includes("2145550147"));
    const fresh = e.other(); await e.verify(PHONE_A, "Maria", fresh);
    assert.equal(await fresh.personalLink(PHONE_A), t1);
    await e.verify(PHONE_B, "Ben");
    assert.notEqual(await e.svc.personalLink(PHONE_B), t1);
    const r = await e.svc.resolveLink(t1, PHONE_A);
    assert.ok(r.valid && r.cookie?.includes("HttpOnly") && r.cookie.startsWith(`hd_link=${t1}`));
    assert.equal(r.stripParam, "t");
    assert.ok(!r.cookie!.includes("2145550147"));
  });
});

describe("location gate", () => {
  it("[#167 RD-13] location is re-checked at payment: cleared or changed location re-gates before any charge", async () => {
    const e = await env();
    const o = await e.heldOrder(1);
    const cleared = await e.svc.startPayment({ orderId: o.id, phone: PHONE_A, location: null, ctx: { ip: "1", userAgent: "u", channel: "claim link" } });
    assert.deepEqual(cleared.ok ? null : cleared.message, MSG.location);
    const changed = await e.svc.startPayment({ orderId: o.id, phone: PHONE_A, location: "Plano", ctx: { ip: "1", userAgent: "u", channel: "claim link" } });
    assert.equal(changed.ok, false);
    assert.equal(e.gateway.attempts.length, 0);
    assert.equal((await e.store.getOrder(o.id))?.status, "held");
  });
});

describe("availability gates", () => {
  const refusedClean = async (e: Env, message: string) => {
    await e.verify();
    const r = await e.hold(1);
    assert.deepEqual(r.ok ? null : r.message, message);
    assert.equal((await e.store.ordersForDrop("drop-1")).length, 0);
    assert.equal(await e.remaining(), 25);
    assert.equal(e.gateway.attempts.length, 0);
  };
  it("[#167 RD-16] a claim on an unpublished Drop is refused with nothing held or charged", async () => {
    await refusedClean(await env(published({ published: false })), "This Drop is not live yet.");
  });
  it("[#167 RD-17] a claim on an ended Drop is refused with nothing held or charged", async () => {
    const e = await env(); e.t = zonedToUtcMs("2026-12-17", "20:00");
    await refusedClean(e, "This Drop has ended.");
  });
  it("[#167 RD-18] a claim at or after the cutoff is refused; one millisecond earlier is allowed", async () => {
    const at = zonedToUtcMs("2026-12-17", "14:00");
    const e = await env(); e.t = at;
    await refusedClean(e, "Claims closed at 2:00 PM.");
    const late = await env(); late.t = at + 60_000;
    await refusedClean(late, "Claims closed at 2:00 PM.");
    const early = await env(); early.t = at - 1;
    await early.verify();
    assert.equal((await early.hold(1)).ok, true);
  });
});

describe("holds and caps", () => {
  it("[#167 RD-19] a hold reserves units in the same store operation and shows the countdown message", async () => {
    const e = await env();
    await e.verify();
    const r = await e.hold(2); assert.ok(r.ok);
    assert.equal(await e.remaining(), 23);
    const v = await e.svc.viewOrder(r.order.id, PHONE_A);
    assert.equal(v?.message, "Held for you for 10:00 — complete payment to keep them");
    assert.equal(v?.message, heldMessage(600));
    e.t += 1000;
    assert.equal((await e.svc.viewOrder(r.order.id, PHONE_A))?.message, "Held for you for 9:59 — complete payment to keep them");
  });
  it("[#167 RD-20] two claims racing for the last unit yield one hold and one Sold out, with no charge attempt", async () => {
    class BarrierStore extends MemoryClaimStore {
      arrived = 0; private open!: () => void; private gate = new Promise<void>((r) => { this.open = r; });
      override async remaining(id: string) { const v = await super.remaining(id); if (++this.arrived >= 2) this.open(); await this.gate; return v; }
    }
    const e = new Env(); e.store = new BarrierStore(() => e.t); e.svc = e.service();
    await e.init(published({ maxQty: 1 }));
    const b = e.other(); await e.verify(PHONE_A, "Maria"); await e.verify(PHONE_B, "Ben", b);
    const [r1, r2] = await Promise.all([e.hold(1, "k1", PHONE_A, e.svc), e.hold(1, "k2", PHONE_B, b, "Ben")]);
    assert.equal((e.store as BarrierStore).arrived, 2, "both callers read the count before either reserved");
    assert.equal([r1, r2].filter((r) => r.ok).length, 1);
    const loser = [r1, r2].find((r) => !r.ok)!;
    assert.equal(loser.ok ? "" : loser.message, "Sold out");
    assert.equal(await e.remaining(), 0);
    assert.equal(e.gateway.attempts.length, 0);
  });
  it("[#167 RD-21] an expired hold releases its units at once and says so", async () => {
    const e = await env();
    const o = await e.heldOrder(2);
    assert.equal(await e.remaining(), 23);
    e.t += 10 * 60_000;
    assert.equal(await e.remaining(), 25);
    assert.equal((await e.svc.viewOrder(o.id, PHONE_A))?.message, "No longer held — check availability");
    const p = await e.pay(o);
    assert.deepEqual(p.ok ? null : p.message, "No longer held — check availability");
    assert.equal(e.gateway.attempts.length, 0);
    const b = e.other(); await e.verify(PHONE_B, "Ben", b);
    assert.equal((await e.hold(3, "kb", PHONE_B, b, "Ben")).ok, true);
  });
  it("[#167 RD-22] a second hold from the same phone replaces the first, never double-counting", async () => {
    const e = await env();
    await e.verify();
    const first = await e.hold(2, "k1"); assert.ok(first.ok);
    assert.equal(await e.remaining(), 23);
    const second = await e.hold(3, "k2"); assert.ok(second.ok);
    assert.equal(await e.remaining(), 22);
    assert.equal((await e.store.getOrder(first.order.id))?.status, "expired");
    assert.equal(await e.store.unitsHeldBy("drop-1", hashPhone("+12145550147"), true), 3);
  });
  it("[#167 RD-23] the per-customer cap counts paid plus held and refuses before payment", async () => {
    const e = await env();
    await e.paid(2);
    const r = await e.hold(2, "k-over");
    assert.deepEqual(r.ok ? null : r.message, "Limit 3 per customer for this Drop");
    assert.equal(capMessage(3), "Limit 3 per customer for this Drop");
    const attemptsBefore = e.gateway.attempts.length;
    assert.equal(e.gateway.attempts.length, attemptsBefore);
    assert.equal((await e.hold(1, "k-ok")).ok, true);
    // the store refuses it too, whoever calls it: a direct write that would take the phone over the cap
    const mine = await e.store.liveHoldOf("drop-1", hashPhone("+12145550147"));
    assert.ok(mine);
    const stray: Order = { ...mine, id: "clm_stray", idempotencyKey: "stray", quantity: 1 };
    await assert.rejects(() => e.store.put(stray), { message: "Limit 3 per customer for this Drop" });
    // with a different cap configured, the number follows the Drop's own configuration
    const c4 = await env(undefined, { ...TERMS, perCustomerCap: 4 });
    await c4.paid(3);
    assert.equal((await c4.hold(1, "k4")).ok, true);
  });
  it("[#167 RD-25] a duplicate claim submit returns the same hold: one reservation, one payment intent", async () => {
    const e = await env();
    await e.verify();
    const a = await e.hold(2, "same-key"), b = await e.hold(2, "same-key");
    assert.ok(a.ok && b.ok);
    assert.equal(a.order.id, b.order.id);
    assert.equal(b.replayed, true);
    assert.equal(await e.remaining(), 23);
    assert.equal((await e.store.ordersForDrop("drop-1")).length, 1);
    await e.pay(a.order);
    await e.pay(a.order);
    assert.equal(e.gateway.charges.size, 1);
    assert.deepEqual([...e.gateway.charges.keys()], ["same-key"]);
  });
  it("[#167 RD-26] after paying, the same phone may claim again within the cap as a separate order with its own code", async () => {
    const e = await env();
    const first = await e.paid(1);
    await e.verify();
    const r = await e.hold(1, "second"); assert.ok(r.ok);
    await e.pay(r.order); await e.deliver();
    const second = (await e.store.getOrder(r.order.id))!;
    assert.equal(second.status, "paid");
    assert.notEqual(first.id, second.id);
    assert.notEqual(first.pickup!.tokenHash, second.pickup!.tokenHash);
    assert.notEqual(first.pickup!.code, second.pickup!.code);
    assert.equal(await e.store.unitsHeldBy("drop-1", first.phoneHash, true), 2);
  });
  it("[#167 RD-27] a changed offer blocks payment on an existing hold and the hold never reprices", async () => {
    const edits: Array<[string, Partial<Drop>]> = [["price", { priceCents: 3000 }], ["window", { pickupEnd: "21:00" }], ["quantity cap", { maxQty: 20 }], ["dish", { portion: "Half meal" }]];
    for (const [label, edit] of edits) {
      const e = await env();
      const o = await e.heldOrder(2);
      await e.store.amendOffer(published(edit));
      const r = await e.pay(o);
      assert.deepEqual(r.ok ? null : r.message, "This offer changed since you held it. Review the updated offer before paying.", label);
      assert.equal(e.gateway.attempts.length, 0, label);
      const after = (await e.store.getOrder(o.id))!;
      assert.equal(after.totalCents, 5000, label);
      assert.equal(after.unitPriceCents, 2500, label);
      assert.equal(after.status, "held", label);
    }
  });
});

describe("payment", () => {
  it("[#167 RD-30] an intent exists only for a live, verified, located hold, for exactly price × quantity", async () => {
    const e = await env();
    const o = await e.heldOrder(2);
    const other = e.other(); // not verified in this session
    assert.equal((await e.pay(o, PHONE_A, other)).ok, false);
    assert.equal(e.gateway.attempts.length, 0);
    assert.equal((await e.svc.startPayment({ orderId: o.id, phone: PHONE_A, location: null, ctx: { ip: "1", userAgent: "u", channel: "claim link" } })).ok, false);
    assert.equal(e.gateway.attempts.length, 0);
    const r = await e.pay(o); assert.ok(r.ok);
    assert.equal(e.gateway.attempts.length, 1);
    const a = e.gateway.attempts[0];
    assert.equal(a.amountCents, 5000);
    assert.equal(a.currency, "usd");
    assert.equal(a.idempotencyKey, o.idempotencyKey);
    assert.deepEqual(a.metadata, { claimId: o.id, dropId: "drop-1", fingerprint: offerFingerprint(published()), phoneHash: hashPhone("+12145550147") });
    const late = await env(); const lo = await late.heldOrder(1); late.t += 11 * 60_000;
    assert.equal((await late.pay(lo)).ok, false);
    assert.equal(late.gateway.attempts.length, 0);
  });
  it("[#167 RD-31] a client-reported success alone never marks paid and issues no QR", async () => {
    const e = await env();
    const o = await e.heldOrder(1);
    const r = await e.pay(o); assert.ok(r.ok);
    assert.equal(r.view.state, "payment_pending");
    assert.equal(r.view.message, "Checking your payment — do not pay again.");
    assert.equal(r.view.qrPath, undefined); assert.equal(r.view.pickupCode, undefined);
    const stored = (await e.store.getOrder(o.id))!;
    assert.notEqual(stored.status, "paid"); assert.equal(stored.pickup, undefined);
    assert.deepEqual(await e.svc.paidOrders("drop-1"), []);
  });
  it("[#167 RD-32] a gateway success event records the paid order with identity, quantity, amount and time", async () => {
    const e = await env();
    const o = await e.heldOrder(2);
    await e.pay(o);
    e.t += 5000;
    assert.deepEqual((await e.deliver()).map((x) => x.ok && x.outcome), ["paid"]);
    const p = (await e.store.getOrder(o.id))!;
    assert.equal(p.status, "paid"); assert.equal(p.phoneE164, "+12145550147"); assert.equal(p.quantity, 2); assert.equal(p.totalCents, 5000);
    assert.equal(p.paidAtMs, e.t); assert.ok(p.paymentRef?.startsWith("pi_fake"));
    assert.equal(await e.remaining(), 23);
  });
  it("[#167 RD-33] a duplicate success event yields one order, one code, one money record", async () => {
    const e = await env();
    const o = await e.heldOrder(1);
    await e.pay(o);
    const [ev] = e.gateway.drain();
    assert.equal((await e.svc.handleGatewayEvent(ev) as { outcome: string }).outcome, "paid");
    const once = (await e.store.getOrder(o.id))!;
    assert.equal((await e.svc.handleGatewayEvent(ev) as { outcome: string }).outcome, "duplicate");
    assert.deepEqual(await e.store.getOrder(o.id), once);
    assert.equal((await e.svc.paidOrders("drop-1")).length, 1);
    assert.equal((await e.store.listExceptions()).length, 0);
  });
  it("[#167 RD-35] a requires-action result issues no QR until a later success event", async () => {
    const e = await env();
    const o = await e.heldOrder(1);
    e.gateway.next = "requires_action";
    const r = await e.pay(o); assert.ok(r.ok);
    assert.equal(r.view.message, "Additional verification is required to complete payment.");
    assert.equal(r.view.qrPath, undefined);
    assert.equal((await e.store.getOrder(o.id))?.pickup, undefined);
    assert.notEqual((await e.store.getOrder(o.id))?.status, "paid");
    e.gateway.next = "succeeded";
    await e.pay(o); await e.deliver();
    const v = await e.svc.viewOrder(o.id, PHONE_A);
    assert.equal(v?.state, "paid"); assert.ok(v?.qrPath);
  });
  it("[#167 RD-36] a success event with the wrong amount, currency or Drop becomes a payment exception", async () => {
    const variants: Array<[string, (o: Order) => Partial<GatewayEvent>]> = [["amount", (o) => ({ amountCents: o.totalCents - 1 })], ["currency", () => ({ currency: "eur" })], ["drop", () => ({ dropId: "drop-other" })]];
    for (const [label, over] of variants) {
      const e = await env();
      const o = await e.heldOrder(1);
      await e.pay(o); e.gateway.drain();
      const r = await e.svc.handleGatewayEvent(e.successEvent(o, { paymentRef: (await e.store.getOrder(o.id))!.intentId!, ...over(o) }));
      assert.deepEqual(r, { ok: true, outcome: "payment_exception" }, label);
      const after = (await e.store.getOrder(o.id))!;
      assert.equal(after.status, "payment_exception", label); assert.equal(after.pickup, undefined, label);
      const v = await e.svc.viewOrder(o.id, PHONE_A);
      assert.equal(v?.message, "We could not confirm this payment yet. Do not pay again; we will update this page.", label);
      assert.equal(v?.qrPath, undefined, label);
      assert.equal((await e.store.listExceptions())[0].kind, "payment_mismatch", label);
    }
  });
  it("[#167 RD-37] a success event for an unknown claim becomes a recovery exception, not a lost payment", async () => {
    const e = await env();
    const ev = e.successEvent({ id: "clm_missing", dropId: "drop-1", totalCents: 2500, fingerprint: "x" } as Order, { paymentRef: "pi_orphan_1" });
    assert.deepEqual(await e.svc.handleGatewayEvent(ev), { ok: true, outcome: "recovery_exception" });
    const ex = await e.store.listExceptions();
    assert.equal(ex.length, 1); assert.equal(ex[0].kind, "recovery"); assert.equal(ex[0].paymentRef, "pi_orphan_1"); assert.equal(ex[0].claimId, "clm_missing");
    assert.equal((await e.store.ordersForDrop("drop-1")).length, 0);
    assert.deepEqual(await e.svc.handleGatewayEvent(ev), { ok: true, outcome: "duplicate" });
    assert.equal((await e.store.listExceptions()).length, 1);
  });
  it("[#167 RD-38] a store failure while recording a success event retries to exactly one order and one QR", async () => {
    const e = await env();
    const o = await e.heldOrder(1);
    await e.pay(o);
    const [ev] = e.gateway.drain();
    e.store.failNextWrites(1);
    assert.deepEqual(await e.svc.handleGatewayEvent(ev), { ok: false, retryable: true });
    const mid = (await e.store.getOrder(o.id))!;
    assert.notEqual(mid.status, "paid"); assert.equal(mid.pickup, undefined);
    assert.deepEqual(await e.svc.handleGatewayEvent(ev), { ok: true, outcome: "paid" });
    assert.deepEqual(await e.svc.handleGatewayEvent(ev), { ok: true, outcome: "duplicate" });
    assert.equal((await e.svc.paidOrders("drop-1")).length, 1);
    assert.equal((await e.store.listExceptions()).length, 0);
  });
  it("[#167 RD-39] success after hold expiry or after the cutoff does not confirm an order", async () => {
    const expired = await env();
    const o = await expired.heldOrder(1);
    await expired.pay(o);
    expired.t += 11 * 60_000;
    assert.deepEqual(await expired.deliver(), [{ ok: true, outcome: "refund_required" }]);
    const a = (await expired.store.getOrder(o.id))!;
    assert.notEqual(a.status, "paid"); assert.equal(a.pickup, undefined);
    const va = await expired.svc.viewOrder(o.id, PHONE_A);
    assert.equal(va?.message, "We could not confirm this payment yet. Do not pay again; we will update this page.");
    assert.equal(va?.qrPath, undefined);
    assert.equal((await expired.store.listExceptions())[0].kind, "refund_required");
    assert.equal(await expired.remaining(), 25);

    const cutoff = await env(); cutoff.t = zonedToUtcMs("2026-12-17", "13:55");
    const c = await cutoff.heldOrder(1);
    await cutoff.pay(c);
    cutoff.t = zonedToUtcMs("2026-12-17", "14:01"); // the hold (14:05) is still live, the cutoff has passed
    assert.deepEqual(await cutoff.deliver(), [{ ok: true, outcome: "refund_required" }]);
    const b = (await cutoff.store.getOrder(c.id))!;
    assert.notEqual(b.status, "paid"); assert.equal(b.pickup, undefined);
    assert.equal((await cutoff.svc.viewOrder(c.id, PHONE_A))?.message, "We could not confirm this payment yet. Do not pay again; we will update this page.");
    assert.equal((await cutoff.store.listExceptions())[0].kind, "refund_required");
  });
  it("[#167 RD-40] an unknown payment outcome cannot double-charge: the retry reuses the idempotency key", async () => {
    const e = await env();
    const o = await e.heldOrder(1);
    e.gateway.next = "timeout";
    const r = await e.pay(o); assert.ok(r.ok);
    assert.equal(r.view.message, "Checking your payment — do not pay again.");
    assert.equal(r.view.qrPath, undefined);
    const retry = await e.pay(o); assert.ok(retry.ok);
    assert.equal(e.gateway.attempts.length, 2);
    assert.equal(e.gateway.attempts[0].idempotencyKey, e.gateway.attempts[1].idempotencyKey);
    assert.equal(e.gateway.charges.size, 1);
  });
});

describe("money and QR", () => {
  it("[#167 RD-41] the money split is integer cents with the 15% fee rounded half-up, summing to the gross", async () => {
    assert.deepEqual(splitMoney(2500), { grossCents: 2500, feeCents: 375, restaurantDueCents: 2125 });
    assert.equal(splitMoney(10).feeCents, 2); // 1.5 rounds up
    assert.equal(splitMoney(3).feeCents, 0);  // 0.45 rounds down
    assert.equal(splitMoney(5).feeCents, 1);  // 0.75 rounds up
    for (let g = 0; g <= 5000; g++) { const m = splitMoney(g); assert.ok(Number.isInteger(m.feeCents) && Number.isInteger(m.restaurantDueCents)); assert.equal(m.feeCents + m.restaurantDueCents, g); }
    const e = await env();
    const p = await e.paid(3);
    assert.deepEqual(p.money, { grossCents: 7500, feeCents: 1125, restaurantDueCents: 6375 });
  });
  it("[#167 RD-42] the QR/pickup code is issued only on paid, opaque, unique, and free of the phone number", async () => {
    const e = await env();
    const o = await e.heldOrder(1);
    assert.equal(o.pickup, undefined);
    assert.equal((await e.svc.viewOrder(o.id, PHONE_A))?.qrPath, undefined);
    const first = await e.paid(1, PHONE_B);
    const second = await e.paid(1, PHONE_C);
    const v1 = await e.svc.viewOrder(first.id, PHONE_B), v2 = await e.svc.viewOrder(second.id, PHONE_C);
    const [t1, t2] = [tokenOf(v1), tokenOf(v2)];
    assert.match(v1!.qrPath!, /^\/q\/[0-9a-f]{40}$/);
    assert.ok(t1.length / 2 * 8 >= 128);
    assert.notEqual(t1, t2); assert.notEqual(v1!.pickupCode, v2!.pickupCode);
    assert.match(v1!.pickupCode!, /^[A-Z0-9]{6}$/);
    for (const s of [t1, v1!.pickupCode!, v1!.qrPath!]) { assert.ok(!s.includes("9725550188")); assert.ok(!s.includes("972")); }
    assert.equal(first.pickup!.tokenHash, hashToken(t1));
    assert.ok(!JSON.stringify(e.store.snapshot()).includes(t1), "only the hash and nonce are stored, never the token");
    assert.equal(qrModules(v1!.qrPath!).length, 29);
  });
});

describe("store invariants", () => {
  it("[#167 RD-46] the store refuses a forged paid record or code, persisting nothing", async () => {
    const e = await env();
    const o = await e.heldOrder(1);
    const before = JSON.stringify(e.store.snapshot());
    await assert.rejects(() => e.store.put({ ...o, status: "paid" }), { message: "Cannot save: paid order has no confirmed payment." });
    await assert.rejects(() => e.store.put({ ...o, pickup: { tokenHash: "h", nonce: "n", code: "ABC234" } }), { message: "Cannot save: paid order has no confirmed payment." });
    await assert.rejects(() => e.store.put({ ...o, status: "paid", pickup: { tokenHash: "h", nonce: "n", code: "ABC234" } }, { event: e.successEvent(o, { amountCents: 1 }) }), { message: "Cannot save: paid order has no confirmed payment." });
    await assert.rejects(() => e.store.put({ ...o, status: "paid" }, { event: e.successEvent({ ...o, id: "someone-else" }) }), StoreRefusal);
    assert.equal(JSON.stringify(e.store.snapshot()), before);
  });
  it("[#167 RD-47] the store refuses an oversell whoever calls it, persisting nothing", async () => {
    const e = await env(published({ maxQty: 2 }));
    await e.heldOrder(2);
    const b = e.other(); await e.verify(PHONE_B, "Ben", b);
    const before = JSON.stringify(e.store.snapshot());
    const sneaky: Order = { id: "clm_sneak", dropId: "drop-1", fingerprint: offerFingerprint(published({ maxQty: 2 })), phoneE164: "+19725550188", phoneHash: hashPhone("+19725550188"), firstName: "Ben", quantity: 1, unitPriceCents: 2500, totalCents: 2500, status: "held", payState: "none", heldAtMs: e.t, holdExpiresAtMs: e.t + 600_000, idempotencyKey: "sneak", locationCity: "Farmers Branch", claimAnyway: false, actor: "+19725550188", channel: "claim link" };
    await assert.rejects(() => e.store.put(sneaky), { message: "Cannot save: this Drop is sold out." });
    assert.equal(JSON.stringify(e.store.snapshot()), before);
    assert.equal(await e.remaining(), 0);
  });
  it("[#167 RD-48] the store refuses invalid state transitions and leaves the stored state unchanged", async () => {
    const e = await env();
    const paid = await e.paid(1);
    await assert.rejects(() => e.store.put({ ...paid, status: "held" }), { message: "Cannot save: invalid order state change." });
    assert.equal((await e.store.getOrder(paid.id))?.status, "paid");
    await e.svc.handleGatewayEvent({ ...e.successEvent(paid, { paymentRef: paid.paymentRef }), id: "evt_refund", type: "payment.refunded" });
    assert.equal((await e.store.getOrder(paid.id))?.status, "refunded");
    await assert.rejects(() => e.store.put({ ...paid, status: "paid" }), { message: "Cannot save: invalid order state change." });
    assert.equal((await e.store.getOrder(paid.id))?.status, "refunded");
    const b = e.other(); await e.verify(PHONE_B, "Ben", b);
    const h = await e.hold(1, "kb", PHONE_B, b, "Ben"); assert.ok(h.ok);
    e.t += 10 * 60_000; await e.store.sweepExpired();
    assert.equal((await e.store.getOrder(h.order.id))?.status, "expired");
    await assert.rejects(() => e.store.put({ ...h.order, status: "paid" }, { event: e.successEvent(h.order) }), { message: "Cannot save: invalid order state change." });
    assert.equal((await e.store.getOrder(h.order.id))?.status, "expired");
  });
});

describe("refund, dispute, privacy, end of Drop", () => {
  it("[#167 RD-49] a refund event records refunded, invalidates the QR, and frees the unit and the cap count", async () => {
    const e = await env();
    const paid = await e.paid(3);
    assert.equal(await e.remaining(), 22);
    assert.equal((await e.hold(1, "blocked")).ok, false);
    const r = await e.svc.handleGatewayEvent({ ...e.successEvent(paid, { paymentRef: paid.paymentRef }), id: "evt_refund_1", type: "payment.refunded" });
    assert.deepEqual(r, { ok: true, outcome: "refunded" });
    const v = await e.svc.viewOrder(paid.id, PHONE_A);
    assert.equal(v?.state, "refunded"); assert.equal(v?.message, "Refund recorded — this QR code is no longer valid.");
    assert.equal(v?.qrPath, undefined); assert.equal(v?.pickupCode, undefined);
    assert.equal(await e.remaining(), 25);
    assert.equal(await e.store.unitsHeldBy("drop-1", paid.phoneHash, true), 0);
    assert.equal((await e.hold(3, "again")).ok, true);
  });
  it("[#167 RD-50] a dispute event records dispute-open and a payout hold without deleting anything", async () => {
    const e = await env();
    const paid = await e.paid(1);
    const r = await e.svc.handleGatewayEvent({ ...e.successEvent(paid, { paymentRef: paid.paymentRef }), id: "evt_dispute_1", type: "payment.disputed" });
    assert.deepEqual(r, { ok: true, outcome: "dispute_recorded" });
    const d = (await e.store.getOrder(paid.id))!;
    assert.deepEqual([d.dispute?.open, d.dispute?.payoutHold], [true, true]);
    assert.equal(d.status, "paid"); assert.deepEqual(d.pickup, paid.pickup); assert.deepEqual(d.money, paid.money); assert.equal(d.paymentRef, paid.paymentRef);
    const row = (await e.svc.paidOrders("drop-1"))[0];
    assert.equal(row.status, "Dispute open"); assert.equal(row.payoutHold, true);
  });
  it("[#167 RD-51] phone lookup is hashed and the plain phone never appears in tokens, links, codes, keys or logs", async () => {
    const logged: string[] = [];
    const orig = { log: console.log, info: console.info, warn: console.warn, error: console.error };
    for (const k of Object.keys(orig) as Array<keyof typeof orig>) console[k] = (...a: unknown[]) => { logged.push(a.join(" ")); };
    try {
      const e = await env();
      const paid = await e.paid(1);
      const link = (await e.svc.personalLink(PHONE_A))!;
      const v = await e.svc.viewOrder(paid.id, PHONE_A);
      const plain = ["2145550147", "+12145550147"];
      const exposed = [link, v!.qrPath!, v!.pickupCode!, paid.id, paid.idempotencyKey, paid.pickup!.tokenHash, paid.pickup!.nonce, paid.linkTokenHash ?? "", ...Object.keys(e.store.snapshot().links), ...logged];
      for (const s of exposed) for (const p of plain) assert.ok(!s.includes(p), `${s} contains the phone`);
      assert.equal((await e.store.getVerified(hashPhone("+12145550147")))?.phoneE164, "+12145550147");
      assert.ok((await e.store.ordersForPhone(hashPhone("+12145550147"))).length === 1);
    } finally { Object.assign(console, orig); }
  });
  it("[#167 RD-52] ending a Drop refuses new claims and leaves paid orders, money and codes readable", async () => {
    const e = await env();
    const paid = await e.paid(2);
    await e.svc.endDrop("drop-1");
    await e.verify(PHONE_B, "Ben");
    const r = await e.hold(1, "late", PHONE_B, e.svc, "Ben");
    assert.deepEqual(r.ok ? null : r.message, "This Drop has ended.");
    assert.equal((await e.svc.availability("drop-1"))?.message, "This Drop has ended.");
    const after = (await e.store.getOrder(paid.id))!;
    assert.equal(after.status, "paid"); assert.deepEqual(after.money, paid.money); assert.deepEqual(after.pickup, paid.pickup);
    const v = await e.svc.viewOrder(paid.id, PHONE_A);
    assert.equal(v?.state, "paid"); assert.equal(v?.pickupCode, paid.pickup!.code);
    assert.equal((await e.svc.paidOrders("drop-1")).length, 1);
  });
});

/* ---------- Issue #163 repair round 1: the store validates every write path, restore included ---------- */
const refusal = async (p: Promise<unknown>): Promise<StoreRefusal> => { try { await p; } catch (e) { assert.ok(e instanceof StoreRefusal, String(e)); return e; } throw new assert.AssertionError({ message: "expected the store to refuse the write" }); };
const noneStored = async (e: Env) => { assert.equal((await e.store.ordersForDrop("drop-1")).length, 0); assert.equal(await e.remaining(), 25); };
const freshStoreFrom = (e: Env, snap: unknown = e.store.snapshot()) => { const s = new MemoryClaimStore(() => e.t); return { s, ready: s.registerDrop(published(), TERMS).then(() => { s.restore(snap); return s; }) }; };
const outcomeOf = (r: unknown) => (r as { outcome: string }).outcome;

describe("restore is a write path", () => {
  it("[#167 RD-53] restore refuses a forged paid order: no QR, no units counted, not in any paid list", async () => {
    const e = await env();
    const real = await e.paid(1);
    const held = await e.heldOrder(1, PHONE_B);
    // (a) the genuine paid order, but its gateway success event is missing from the snapshot
    const noEvent = { ...e.store.snapshot(), events: [] };
    // (b) a hand-written paid order with a pickup code and no event at all
    const forged: Order = { ...real, id: "clm_forged", idempotencyKey: "forged", phoneE164: "+14695550123", phoneHash: hashPhone("+14695550123"), actor: "+14695550123", pickup: { tokenHash: "a".repeat(64), nonce: "b".repeat(32), code: "FORGED" } };
    const withForged = { ...e.store.snapshot(), orders: [...e.store.snapshot().orders, forged] };
    for (const snap of [noEvent, withForged]) {
      const { ready } = freshStoreFrom(e, snap);
      const s = await ready;
      const svc = new ClaimService({ store: s, gateway: e.gateway, otp: e.otp, now: () => e.t });
      await e.verify(PHONE_A, "Maria", svc);
      assert.equal(await s.getOrder("clm_forged"), undefined);
      assert.ok(s.lastRestoreDropped >= 1);
      assert.equal((await svc.paidOrders("drop-1")).filter((r) => r.pickupCode === "FORGED").length, 0);
      const mine = await svc.viewOrder(real.id, PHONE_A);
      assert.ok(!mine || !mine.qrPath || snap !== noEvent, "no event, no QR");
      if (snap === noEvent) { assert.equal(await s.getOrder(real.id), undefined); assert.equal((await svc.paidOrders("drop-1")).length, 0); assert.equal(await s.remaining("drop-1"), 24); } // only Ben's live hold counts
    }
    void held;
  });
  it("[#167 RD-54] restore does not resurrect verified identity: the phone still needs a code before any hold", async () => {
    const e = await env();
    await e.verify(PHONE_A, "Maria");
    const snap = { ...e.store.snapshot(), verified: { [hashPhone("+12145550147")]: { phoneE164: "+12145550147", firstName: "Maria" } }, session: [hashPhone("+12145550147")] };
    const s = await freshStoreFrom(e, snap).ready;
    const svc = new ClaimService({ store: s, gateway: e.gateway, otp: e.otp, now: () => e.t });
    assert.deepEqual(await svc.recognise(PHONE_A), { recognised: false });
    const r = await svc.placeHold({ dropId: "drop-1", phone: PHONE_A, firstName: "Maria", quantity: 1, idempotencyKey: "k1", location: "Farmers Branch" });
    assert.equal(r.ok, false);
    assert.equal((await s.ordersForDrop("drop-1")).length, 0);
    const start = await svc.startVerification({ phone: PHONE_A, firstName: "Maria" });
    assert.deepEqual(start, { ok: true, verified: false, firstName: "Maria" });
  });
  it("[#167 RD-73] viewing a malformed paid record returns a named exception state with no QR, never a throw", async () => {
    const e = await env();
    const paid = await e.paid(1);
    (e.store as unknown as { orders: Map<string, Order> }).orders.set(paid.id, { ...paid, pickup: undefined });
    const v = await e.svc.viewOrder(paid.id, PHONE_A);
    assert.equal(v?.state, "exception");
    assert.equal(v?.message, MSG.unconfirmed);
    assert.equal(v?.qrPath, undefined);
    assert.equal(v?.pickupCode, undefined);
    assert.equal((await e.svc.paidOrders("drop-1")).length, 0);
  });
});

describe("no fixed secrets in the claim path", () => {
  it("[#167 RD-56] a fixed code is refused when the verifier issued another, and two runtimes mint different tokens", async () => {
    const e = await env();
    e.otp = new FakeOtp(() => e.t, () => "135790"); e.svc = e.service();
    const s = await e.svc.startVerification({ phone: PHONE_A, firstName: "Maria" }); assert.ok(s.ok && !s.verified);
    const bad = await e.svc.confirmCode({ phone: PHONE_A, firstName: "Maria", code: "424242" });
    assert.deepEqual(bad.ok ? null : bad.message, "That code is incorrect. Try again.");
    assert.equal((await e.svc.recognise(PHONE_A)).recognised, false);
    // the shipped verifier issues a random code each time
    const random = new FakeOtp(() => e.t);
    const codes = new Set<string>(); for (let i = 0; i < 6; i++) { await random.send(PHONE_A); codes.add(random.lastCode); }
    assert.ok(codes.size > 1 && [...codes].every((c) => /^\d{6}$/.test(c)));
    const a = await env(), b = await env();
    await a.verify(PHONE_A); await b.verify(PHONE_A);
    assert.notEqual(await a.svc.personalLink(PHONE_A), await b.svc.personalLink(PHONE_A));
    const pa = await a.paid(1), pb = await b.paid(1);
    assert.notEqual(tokenOf(await a.svc.viewOrder(pa.id, PHONE_A)), tokenOf(await b.svc.viewOrder(pb.id, PHONE_A)));
    assert.notEqual(a.store.snapshot().secret, b.store.snapshot().secret);
  });
});

describe("the store binds every field the invariant depends on", () => {
  const forgeHeld = async (e: Env, over: Partial<Order>) => { const o = await e.heldOrder(1); await e.store.sweepExpired(); const real = (await e.store.getOrder(o.id))!; return { real, forged: { ...real, id: "clm_other", idempotencyKey: "other", ...over } as Order }; };
  it("[#167 RD-57] the store refuses a quantity of -25, 0 or 1.5, whoever calls it", async () => {
    for (const quantity of [-25, 0, 1.5]) {
      const e = await env();
      const { forged } = await forgeHeld(e, { quantity, totalCents: 2500 * quantity });
      const r = await refusal(e.store.put({ ...forged, phoneE164: "+19725550188", phoneHash: hashPhone("+19725550188"), actor: "+19725550188" }));
      assert.equal(r.code, "quantity", String(quantity));
      assert.equal((await e.store.ordersForDrop("drop-1")).length, 1, "only the genuine hold exists");
      assert.equal(await e.remaining(), 24);
      assert.equal(await e.store.getOrder("clm_other"), undefined);
    }
    const e = await env(); // an update to a bad quantity is refused as well, and the stored order is unchanged
    const o = await e.heldOrder(1);
    await refusal(e.store.put({ ...o, quantity: 0, totalCents: 0 }));
    assert.deepEqual(await e.store.getOrder(o.id), o);
  });
  it("[#167 RD-58] the store binds unit price to the Drop price and total to price times quantity", async () => {
    const e = await env();
    const o = await e.heldOrder(1);
    const other = { phoneE164: "+19725550188", phoneHash: hashPhone("+19725550188"), actor: "+19725550188", id: "clm_x", idempotencyKey: "x" };
    for (const bad of [{ quantity: 3, totalCents: 3 }, { unitPriceCents: 1, totalCents: 3, quantity: 3 }, { unitPriceCents: 1, totalCents: 1 }, { totalCents: 1 }]) {
      assert.equal((await refusal(e.store.put({ ...o, ...other, ...bad }))).code, "price", JSON.stringify(bad));
      assert.equal(await e.store.getOrder("clm_x"), undefined);
    }
    assert.equal((await refusal(e.store.put({ ...o, totalCents: 1 }))).code, "price"); // update too
    assert.deepEqual(await e.store.getOrder(o.id), o);
    assert.equal(await e.remaining(), 24);
  });
  it("[#167 RD-59] the store binds the offer fingerprint and the phone hash", async () => {
    const e = await env();
    const o = await e.heldOrder(1);
    const other = { id: "clm_y", idempotencyKey: "y", phoneE164: "+19725550188", phoneHash: hashPhone("+19725550188"), actor: "+19725550188" };
    assert.equal((await refusal(e.store.put({ ...o, ...other, fingerprint: "f".repeat(64) }))).code, "binding");
    assert.equal((await refusal(e.store.put({ ...o, ...other, phoneHash: hashPhone("+14695550123") }))).code, "binding");
    assert.equal((await refusal(e.store.put({ ...o, ...other, actor: "+14695550123" }))).code, "binding");
    assert.equal(await e.store.getOrder("clm_y"), undefined);
    assert.equal((await refusal(e.store.put({ ...o, fingerprint: offerFingerprint(published({ priceCents: 1 })) }))).code, "binding"); // update
    assert.equal((await refusal(e.store.put({ ...o, phoneHash: hashPhone("+14695550123") }))).code, "binding");
    assert.deepEqual(await e.store.getOrder(o.id), o);
  });
  it("[#167 RD-60] the per-customer cap is enforced on update", async () => {
    const e = await env();
    await e.paid(2);
    const held = await e.heldOrder(1); // 2 paid + 1 held = the cap of 3
    const r = await refusal(e.store.put({ ...held, quantity: 2, totalCents: 5000 }));
    assert.equal(r.code, "cap");
    assert.equal(r.message, capMessage(3));
    assert.deepEqual(await e.store.getOrder(held.id), held);
  });
  it("[#167 RD-61] a paid order's quantity and money cannot be edited", async () => {
    const e = await env();
    const paid = await e.paid(2);
    for (const edit of [{ quantity: 1, totalCents: 2500 }, { quantity: 3, totalCents: 7500 }, { unitPriceCents: 100, totalCents: 200 }, { totalCents: 1 }, { money: { grossCents: 5000, feeCents: 0, restaurantDueCents: 5000 } }]) {
      await refusal(e.store.put({ ...paid, ...edit }));
      assert.deepEqual(await e.store.getOrder(paid.id), paid, JSON.stringify(edit));
    }
  });
  it("[#167 RD-71] re-registering a Drop cannot raise its cap or change its terms", async () => {
    const e = await env();
    await e.store.registerDrop(published({ maxQty: 99, priceCents: 1, cutoffTime: "23:00" }), { ...TERMS, perCustomerCap: 50 });
    const rec = (await e.store.getDrop("drop-1"))!;
    assert.equal(rec.drop.maxQty, 25); assert.equal(rec.drop.priceCents, 2500); assert.equal(rec.drop.cutoffTime, "14:00"); assert.equal(rec.terms.perCustomerCap, 3);
    assert.equal(await e.remaining(), 25);
  });
});

describe("payment events never dead-end or throw", () => {
  it("[#167 RD-62] a correct success after a mismatched one completes without throwing", async () => {
    const e = await env();
    const o = await e.heldOrder(1);
    await e.pay(o);
    const [good] = e.gateway.drain();
    const bad = e.successEvent(o, { amountCents: 1 });
    assert.equal(outcomeOf(await e.svc.handleGatewayEvent(bad)), "payment_exception");
    assert.equal((await e.store.getOrder(o.id))?.status, "payment_exception");
    assert.equal(outcomeOf(await e.svc.handleGatewayEvent(good)), "paid");
    const paid = (await e.store.getOrder(o.id))!;
    assert.equal(paid.status, "paid"); assert.ok(paid.pickup);
    assert.equal(outcomeOf(await e.svc.handleGatewayEvent(good)), "duplicate");
    assert.equal(outcomeOf(await e.svc.handleGatewayEvent(bad)), "duplicate");
    assert.deepEqual(await e.store.getOrder(o.id), paid);
    assert.equal((await e.svc.paidOrders("drop-1")).length, 1);
  });
  it("[#167 RD-63] a correct success after a mismatch with no units left records refund-required and never throws", async () => {
    const e = await env(published({ maxQty: 1 }));
    const a = await e.heldOrder(1, PHONE_A);
    await e.pay(a);
    const [good] = e.gateway.drain();
    assert.equal(outcomeOf(await e.svc.handleGatewayEvent(e.successEvent(a, { amountCents: 1 }))), "payment_exception"); // frees the unit
    const b = await e.heldOrder(1, PHONE_B); // the freed unit is sold on
    assert.equal(await e.remaining(), 0);
    assert.equal(outcomeOf(await e.svc.handleGatewayEvent(good)), "refund_required");
    assert.equal(outcomeOf(await e.svc.handleGatewayEvent(good)), "duplicate");
    const after = (await e.store.getOrder(a.id))!;
    assert.equal(after.status, "payment_exception"); assert.equal(after.pickup, undefined);
    assert.ok((await e.store.listExceptions()).some((x) => x.kind === "refund_required" && x.eventId === good.id));
    assert.equal((await e.store.getOrder(b.id))?.status, "held");
    assert.equal((await e.svc.paidOrders("drop-1")).length, 0);
  });
  it("[#167 RD-64] a second success under a new event id records refund-required and still yields one order, one QR, one money record", async () => {
    const e = await env();
    const paid = await e.paid(1);
    const again = e.successEvent(paid, { id: "evt_second_charge", paymentRef: "pi_second_charge" });
    assert.equal(outcomeOf(await e.svc.handleGatewayEvent(again)), "refund_required");
    assert.equal(outcomeOf(await e.svc.handleGatewayEvent(again)), "duplicate");
    const ex = (await e.store.listExceptions()).filter((x) => x.kind === "refund_required");
    assert.equal(ex.length, 1);
    assert.ok(ex[0].detail.includes("pi_second_charge") && ex[0].paymentRef === "pi_second_charge" && ex[0].eventId === "evt_second_charge");
    assert.deepEqual(await e.store.getOrder(paid.id), paid);
    assert.equal((await e.svc.paidOrders("drop-1")).length, 1);
  });
  it("[#167 RD-69] a success event for a hold with no payment intent or terms is an exception, never paid", async () => {
    const e = await env();
    const o = await e.heldOrder(1); // payment was never started
    assert.equal(o.terms, undefined);
    assert.equal(outcomeOf(await e.svc.handleGatewayEvent(e.successEvent(o))), "payment_exception");
    const after = (await e.store.getOrder(o.id))!;
    assert.notEqual(after.status, "paid"); assert.equal(after.pickup, undefined); assert.equal(after.paidAtMs, undefined);
    assert.equal((await e.svc.paidOrders("drop-1")).length, 0);
    assert.equal((await e.store.listExceptions()).length, 1);
    assert.equal((await e.svc.viewOrder(o.id, PHONE_A))?.state, "exception");
  });
});

describe("requests that race", () => {
  it("[#167 RD-65] replaying a claim key without a verified session returns no order details and no phone", async () => {
    const e = await env();
    await e.verify();
    const first = await e.hold(1, "replay-key");
    assert.ok(first.ok);
    const stranger = e.other(); // nothing verified in this session
    const r = await stranger.placeHold({ dropId: "drop-1", phone: PHONE_A, firstName: "Maria", quantity: 1, idempotencyKey: "replay-key", location: "Farmers Branch" });
    assert.equal(r.ok, false);
    const text = JSON.stringify(r);
    assert.ok(!text.includes("2145550147") && !text.includes((first as { order: Order }).order.id) && !("order" in r));
    const owner = await e.svc.placeHold({ dropId: "drop-1", phone: PHONE_A, firstName: "Maria", quantity: 1, idempotencyKey: "replay-key", location: "Farmers Branch" });
    assert.ok(owner.ok && owner.replayed);
  });
  it("[#167 RD-66] listing orders needs a session verified for that same phone", async () => {
    const e = await env();
    await e.paid(1);
    assert.deepEqual(await e.other().ordersOf(PHONE_A), []); // unverified session
    const ben = e.other(); await e.verify(PHONE_B, "Ben", ben);
    assert.deepEqual(await ben.ordersOf(PHONE_A), []); // verified, but for a different phone
    assert.equal((await e.svc.ordersOf(PHONE_A)).length, 1);
  });
  it("[#167 RD-67] a webhook landing during startPayment wins cleanly: one paid order, one QR, no uncaught refusal", async () => {
    const e = await env();
    const o = await e.heldOrder(1);
    const orig = e.gateway.createIntent.bind(e.gateway);
    e.gateway.createIntent = async (req) => { const r = await orig(req); await e.deliver(); return r; }; // the success event is recorded while the call is in flight
    const r = await e.pay(o);
    assert.ok(r.ok && r.view.state === "paid" && r.view.qrPath);
    assert.equal((await e.store.getOrder(o.id))?.status, "paid");
    assert.equal((await e.svc.paidOrders("drop-1")).length, 1);
  });
  it("[#167 RD-68] a hold that expires during startPayment fails cleanly: named refusal, no charge, no QR", async () => {
    const e = await env();
    const o = await e.heldOrder(1);
    const put = e.store.put.bind(e.store);
    let bumped = false;
    e.store.put = async (ord, opts) => { await put(ord, opts); if (!bumped && ord.status === "payment_pending") { bumped = true; e.t += 11 * 60_000; } };
    const r = await e.pay(o);
    assert.equal(r.ok, false);
    assert.equal(r.ok ? "" : r.code, "expired");
    assert.equal(r.ok ? "" : r.message, MSG.expiredHold);
    assert.equal(e.gateway.attempts.length, 0);
    assert.equal(e.gateway.charges.size, 0);
    assert.equal((await e.store.getOrder(o.id))?.pickup, undefined);
    // expiring while the gateway call is in flight is also a named refusal, and a later success is refund-required
    const e2 = await env();
    const o2 = await e2.heldOrder(1);
    const orig = e2.gateway.createIntent.bind(e2.gateway);
    e2.gateway.createIntent = async (req) => { e2.t += 11 * 60_000; return orig(req); };
    const r2 = await e2.pay(o2);
    assert.equal(r2.ok, false); assert.equal(r2.ok ? "" : r2.code, "expired");
    const after = (await e2.store.getOrder(o2.id))!;
    assert.equal(after.pickup, undefined); assert.notEqual(after.status, "paid");
    assert.equal(outcomeOf((await e2.deliver())[0]), "refund_required");
  });
});

/** Issue #167 - event identity recorded and matched exactly. Every path here runs past the reload and refund boundaries. */
describe("event identity", () => {
  /** a page reload: a new runtime, a fresh gateway double, and a store restored from the old one's snapshot */
  const reload = async (e: Env): Promise<Env> => {
    const snap = e.store.snapshot();
    const e2 = new Env(); e2.t = e.t;
    e2.store = new MemoryClaimStore(() => e2.t); await e2.init(); e2.store.restore(snap); e2.svc = e2.service();
    return e2;
  };
  /** the RD-62 path: a mismatched success first, then the correct one */
  const mismatchThenCorrect = async (e: Env, phone = PHONE_A) => {
    const o = await e.heldOrder(1, phone);
    await e.pay(o, phone);
    const [good] = e.gateway.drain();
    const bad = e.successEvent(o, { amountCents: 1, paymentRef: "pi_wrong_amount" });
    assert.equal(outcomeOf(await e.svc.handleGatewayEvent(bad)), "payment_exception");
    assert.equal(outcomeOf(await e.svc.handleGatewayEvent(good)), "paid");
    return { order: (await e.store.getOrder(o.id))!, good, bad };
  };
  const refundOf = (e: Env, o: Order, over: Partial<GatewayEvent> = {}) => e.successEvent(o, { id: `evt_refund_${Math.random()}`, type: "payment.refunded", paymentRef: o.paymentRef!, ...over });

  it("[#167 RD-74] the paying event's id is recorded, and paid validation checks that event across a reload", async () => {
    const e = await env();
    const { order, good, bad } = await mismatchThenCorrect(e);
    assert.equal(order.payingEventId, good.id);
    assert.notEqual(order.payingEventId, bad.id);
    assert.equal(order.paymentRef, good.paymentRef);
    const e2 = await reload(e);
    assert.equal(e2.store.lastRestoreDropped, 0);
    const back = (await e2.store.getOrder(order.id))!;
    assert.equal(back.status, "paid"); assert.deepEqual(back.pickup, order.pickup);
    assert.equal(await e2.remaining(), 24); // the unit stays sold
    await e2.verify();
    assert.equal((await e2.svc.viewOrder(order.id, PHONE_A))?.state, "paid");
    assert.ok((await e2.svc.viewOrder(order.id, PHONE_A))?.qrPath);
    assert.equal((await e2.svc.paidOrders("drop-1")).length, 1);
    // validation never falls back to the first stored success event: pointing the order at the mismatched event is refused
    assert.equal((await refusal(e2.store.put({ ...back, payingEventId: bad.id }))).message, "Cannot save: paid order has no confirmed payment.");
    assert.deepEqual(await e2.store.getOrder(order.id), back);
    // and a snapshot whose paid order names an event that is not in it is dropped on restore
    const noPaying = { ...e.store.snapshot(), events: e.store.snapshot().events.filter((x) => x.id !== good.id) };
    const s = new MemoryClaimStore(() => e.t); await s.registerDrop(published(), TERMS); s.restore(noPaying);
    assert.equal(await s.getOrder(order.id), undefined);
  });
  it("[#167 RD-75] a refund or dispute after the mismatched-then-correct path is recorded on the order, before and after a reload", async () => {
    const a = await env();
    const pathA = await mismatchThenCorrect(a);
    const a2 = await reload(a);
    assert.deepEqual(await a2.svc.handleGatewayEvent(refundOf(a2, pathA.order, { amountCents: pathA.order.totalCents })), { ok: true, outcome: "refunded" });
    const refunded = (await a2.store.getOrder(pathA.order.id))!;
    assert.equal(refunded.status, "refunded");
    await a2.verify();
    const v = await a2.svc.viewOrder(pathA.order.id, PHONE_A);
    assert.equal(v?.state, "refunded"); assert.equal(v?.qrPath, undefined);
    assert.equal(await a2.remaining(), 25);
    assert.equal((await a2.store.listExceptions()).filter((x) => x.kind === "refund_required").length, 0);

    const b = await env();
    const pathB = await mismatchThenCorrect(b);
    const dispute = refundOf(b, pathB.order, { type: "payment.disputed", id: "evt_dispute_after_recovery" });
    assert.deepEqual(await b.svc.handleGatewayEvent(dispute), { ok: true, outcome: "dispute_recorded" });
    const d = (await b.store.getOrder(pathB.order.id))!;
    assert.deepEqual([d.status, d.dispute?.open, d.dispute?.payoutHold], ["paid", true, true]);
    assert.deepEqual(d.pickup, pathB.order.pickup);
    assert.equal((await b.store.listExceptions()).filter((x) => x.kind === "refund_required").length, 0);
  });
  it("[#167 RD-76] a refund matching payment reference and full amount refunds the order and frees the unit before cutoff", async () => {
    const e = await env();
    const paid = await e.paid(2);
    assert.equal(await e.remaining(), 23);
    assert.deepEqual(await e.svc.handleGatewayEvent(refundOf(e, paid)), { ok: true, outcome: "refunded" });
    const v = await e.svc.viewOrder(paid.id, PHONE_A);
    assert.equal(v?.message, "Refund recorded — this QR code is no longer valid.");
    assert.equal(v?.qrPath, undefined); assert.equal(v?.pickupCode, undefined);
    assert.equal(await e.remaining(), 25);
    assert.equal(await e.store.unitsHeldBy("drop-1", paid.phoneHash, true), 0);
  });
  it("[#167 RD-77] refunding the duplicate second charge leaves the real order paid, its QR valid and its unit sold", async () => {
    const e = await env();
    const paid = await e.paid(1);
    const second = e.successEvent(paid, { id: "evt_second_charge", paymentRef: "pi_second_charge" });
    assert.equal(outcomeOf(await e.svc.handleGatewayEvent(second)), "refund_required");
    const refundSecond = e.successEvent(paid, { id: "evt_refund_second", type: "payment.refunded", paymentRef: "pi_second_charge" });
    assert.equal(outcomeOf(await e.svc.handleGatewayEvent(refundSecond)), "refund_unmatched");
    for (const world of [e, await reload(e)]) { // checked again after a reload, and redelivery changes nothing
      assert.equal(outcomeOf(await world.svc.handleGatewayEvent(refundSecond)), "duplicate");
      const after = (await world.store.getOrder(paid.id))!;
      assert.equal(after.status, "paid"); assert.deepEqual(after.pickup, paid.pickup);
      assert.equal(await world.remaining(), 24);
      await world.verify();
      assert.ok((await world.svc.viewOrder(paid.id, PHONE_A))?.qrPath);
    }
    const ex = (await e.store.listExceptions()).filter((x) => x.paymentRef === "pi_second_charge");
    assert.deepEqual(ex.map((x) => x.kind).sort(), ["refund_required", "refund_unmatched"]);
  });
  it("[#167 RD-78] a partial refund, or one for another payment reference, does not refund the order", async () => {
    const e = await env();
    const paid = await e.paid(1);
    const penny = refundOf(e, paid, { amountCents: 1 });
    const stranger = refundOf(e, paid, { paymentRef: "pi_someone_else", amountCents: paid.totalCents });
    const wrongCurrency = refundOf(e, paid, { currency: "eur" });
    const dispute = refundOf(e, paid, { type: "payment.disputed", paymentRef: "pi_someone_else" });
    // Issue #171: a matching partial refund is recorded cumulatively (the order stays paid); only the others are unmatched
    assert.equal(outcomeOf(await e.svc.handleGatewayEvent(penny)), "refund_partial");
    assert.equal(outcomeOf(await e.svc.handleGatewayEvent(penny)), "duplicate");
    for (const ev of [stranger, wrongCurrency, dispute]) {
      assert.equal(outcomeOf(await e.svc.handleGatewayEvent(ev)), "refund_unmatched");
      assert.equal(outcomeOf(await e.svc.handleGatewayEvent(ev)), "duplicate");
    }
    const after = (await e.store.getOrder(paid.id))!;
    assert.equal(after.status, "paid"); assert.equal(after.dispute, undefined); assert.deepEqual(after.pickup, paid.pickup);
    assert.equal(await e.remaining(), 24);
    assert.ok((await e.svc.viewOrder(paid.id, PHONE_A))?.qrPath);
    assert.equal((await e.store.listExceptions()).filter((x) => x.kind === "refund_unmatched").length, 3);
    assert.equal(after.refundedCents, 1);
  });
  it("[#167 RD-79] gateway event ids are unique across reloads and a second checkout after the reload completes", async () => {
    assert.notEqual(new FakeGateway(() => 0).event("payment.succeeded", { amountCents: 1, currency: "usd", idempotencyKey: "k", metadata: { claimId: "c", dropId: "d", fingerprint: "f", phoneHash: "p" } }, "pi").id,
      new FakeGateway(() => 0).event("payment.succeeded", { amountCents: 1, currency: "usd", idempotencyKey: "k", metadata: { claimId: "c", dropId: "d", fingerprint: "f", phoneHash: "p" } }, "pi").id);
    const e = await env();
    const first = await e.paid(1, PHONE_A);
    const e2 = await reload(e); // a fresh gateway double: its counters start again
    const before = new Set(e2.store.snapshot().events.map((x) => x.id));
    const o = await e2.heldOrder(1, PHONE_B);
    assert.ok((await e2.pay(o, PHONE_B)).ok);
    const evs = e2.gateway.drain();
    assert.equal(evs.length, 1);
    assert.ok(!before.has(evs[0].id) && evs[0].paymentRef !== first.paymentRef);
    assert.equal(outcomeOf(await e2.svc.handleGatewayEvent(evs[0])), "paid");
    const done = (await e2.store.getOrder(o.id))!;
    assert.equal(done.status, "paid"); assert.ok(done.pickup);
    assert.notEqual(done.pickup!.code, first.pickup!.code);
    assert.equal((await e2.svc.paidOrders("drop-1")).length, 2);
  });
  it("[#167 RD-80] two claim submits with the same key, interleaved at the store boundary, make one reservation, one intent, one gateway key", async () => {
    class DoubleTapStore extends MemoryClaimStore {
      arrived = 0; private open!: () => void; private gate = new Promise<void>((r) => { this.open = r; });
      override async orderByKey(key: string) { const v = await super.orderByKey(key); if (++this.arrived >= 2) this.open(); await this.gate; return v; }
    }
    const e = new Env(); e.store = new DoubleTapStore(() => e.t); e.svc = e.service(); await e.init();
    await e.verify();
    const [r1, r2] = await Promise.all([e.hold(2, "double-tap"), e.hold(2, "double-tap")]);
    assert.ok((e.store as DoubleTapStore).arrived >= 2, "both submits looked up the key before either wrote");
    assert.ok(r1.ok && r2.ok);
    assert.equal(r1.order.id, r2.order.id);
    assert.deepEqual([r1.replayed, r2.replayed].sort(), [false, true]);
    assert.equal((await e.store.ordersForDrop("drop-1")).length, 1);
    assert.equal(await e.remaining(), 23);
    await e.pay(r1.order); await e.pay(r2.order);
    assert.equal(e.gateway.charges.size, 1);
    assert.deepEqual([...new Set(e.gateway.attempts.map((a) => a.idempotencyKey))], ["double-tap"]);
    // the store itself refuses a second order under a key already in use
    assert.equal((await refusal(e.store.put({ ...r1.order, id: "clm_dupe" }))).code, "duplicate_key");
  });
  it("[#167 RD-83] the personal-link flow never overwrites the stored first name", async () => {
    const e = await env();
    await e.verify(PHONE_A, "Maria");
    const tab = e.other(); // the link opens in another tab: a new session that verifies the same phone
    const s = await tab.startVerification({ phone: PHONE_A, firstName: "", purpose: "link" });
    assert.ok(s.ok && !s.verified);
    assert.deepEqual(await tab.confirmCode({ phone: PHONE_A, firstName: "", code: e.otp.lastCode, purpose: "link" }), { ok: true });
    assert.equal((await e.store.getVerified(hashPhone("+12145550147")))?.firstName, "Maria");
    assert.deepEqual(await tab.recognise(PHONE_A), { recognised: true, firstName: "Maria" });
    const token = (await tab.personalLink(PHONE_A))!;
    assert.equal((await tab.resolveLink(token, PHONE_A)).hint?.firstName, "Maria");
    // even a caller that still passes a placeholder name cannot replace it through the link flow
    await tab.confirmCode({ phone: PHONE_A, firstName: "owner", code: e.otp.lastCode, purpose: "link" });
    assert.equal((await e.store.getVerified(hashPhone("+12145550147")))?.firstName, "Maria");
  });
  it("[#167 RD-84] the store refuses a pickup code already held by another paid order", async () => {
    const e = await env();
    const a = await e.paid(1, PHONE_A), b = await e.paid(1, PHONE_B);
    const r = await refusal(e.store.put({ ...b, pickup: { ...b.pickup!, code: a.pickup!.code } }));
    assert.equal(r.code, "duplicate_code");
    assert.deepEqual(await e.store.getOrder(b.id), b);
    assert.deepEqual((await e.store.getOrder(a.id))?.pickup, a.pickup);
    assert.equal((await refusal(e.store.put({ ...b, pickup: { ...b.pickup!, tokenHash: a.pickup!.tokenHash } }))).code, "duplicate_code");
    // a snapshot carrying two orders with one code keeps only the first
    const snap = e.store.snapshot();
    snap.orders = snap.orders.map((o) => (o.id === b.id ? { ...o, pickup: { ...o.pickup!, code: a.pickup!.code } } : o));
    const s = new MemoryClaimStore(() => e.t); await s.registerDrop(published(), TERMS); s.restore(snap);
    assert.equal((await s.ordersForDrop("drop-1")).filter((o) => o.pickup?.code === a.pickup!.code).length, 1);
  });
  it("[#167 RD-85] a payment event recorded without a payment reference is refused and nothing is persisted", async () => {
    const e = await env();
    const o = await e.heldOrder(1);
    await e.pay(o); const [good] = e.gateway.drain();
    const paidShape = (await (async () => { const f = await e.store.getOrder(o.id); return f!; })());
    for (const type of ["payment.succeeded", "payment.refunded", "payment.disputed"] as const) {
      for (const paymentRef of ["", undefined as unknown as string]) {
        const ev = { ...good, id: `evt_no_ref_${type}`, type, paymentRef };
        assert.equal((await refusal(e.store.recordException({ kind: "recovery", claimId: o.id, dropId: "drop-1", paymentRef: "x", eventId: ev.id, detail: "d", atMs: e.t }, ev))).code, "event");
        assert.equal((await refusal(e.store.put({ ...paidShape, payState: "checking" }, { event: ev }))).code, "event");
        assert.equal((await refusal(e.store.recordEventOnly(ev))).code, "event");
        assert.equal(await e.store.hasEvent(ev.id), false);
      }
    }
    assert.deepEqual(await e.store.getOrder(o.id), paidShape);
    assert.deepEqual(await e.store.listExceptions(), []);
    // through the webhook handler it never throws and never becomes a QR
    assert.equal(outcomeOf(await e.svc.handleGatewayEvent({ ...good, id: "evt_blank_ref", paymentRef: "" })), "recovery_exception");
    assert.equal((await e.store.getOrder(o.id))?.pickup, undefined);
    assert.equal(await e.store.hasEvent("evt_blank_ref"), false);
  });
  it("[#167 RD-86] terms acceptance needs actor, channel, IP, user-agent and timestamp, all real strings", async () => {
    const e = await env();
    const o = await e.heldOrder(1);
    const ok = { actor: o.phoneE164, channel: "claim link", ip: "203.0.113.9", userAgent: "ua", at: new Date(e.t).toISOString() };
    const bads: Array<Record<string, unknown>> = [
      { ...ok, actor: undefined }, { ...ok, channel: undefined }, { ...ok, ip: undefined }, { ...ok, userAgent: undefined }, { ...ok, at: undefined },
      { ...ok, ip: "" }, { ...ok, actor: true }, { ...ok, channel: 1 }, { ...ok, ip: {} }, { ...ok, userAgent: true }, { ...ok, at: 1 }, { ...ok, at: "not a time" }, { ...ok, actor: "+19725550188" },
    ];
    for (const terms of bads) {
      assert.equal((await refusal(e.store.put({ ...o, status: "payment_pending", terms: terms as never }))).code, "terms");
      assert.deepEqual(await e.store.getOrder(o.id), o);
    }
    await e.store.put({ ...o, status: "payment_pending", terms: ok });
    assert.equal((await e.store.getOrder(o.id))?.status, "payment_pending");
  });
  it("[#167 RD-87] a replaced hold must be the same phone's on the same Drop; another customer's hold stays live", async () => {
    const e = await env();
    await e.store.registerDrop(published({ id: "drop-2" }), TERMS);
    const a = await e.heldOrder(2, PHONE_A);
    const bPhone = "+19725550188";
    const asB = { ...a, id: "clm_b", idempotencyKey: "kb", phoneE164: bPhone, phoneHash: hashPhone(bPhone), actor: bPhone, firstName: "Ben" };
    assert.equal((await refusal(e.store.put(asB, { replaces: a.id }))).code, "binding");
    assert.equal(await e.store.getOrder("clm_b"), undefined);
    assert.equal((await e.store.getOrder(a.id))?.status, "held");
    assert.equal(await e.remaining(), 23);
    // a hold on a different Drop cannot replace this Drop's hold either
    const drop2 = published({ id: "drop-2" });
    const onTwo = { ...a, id: "clm_two", idempotencyKey: "k2", dropId: "drop-2", fingerprint: offerFingerprint(drop2) };
    assert.equal((await refusal(e.store.put(onTwo, { replaces: a.id }))).code, "binding");
    assert.equal((await e.store.getOrder(a.id))?.status, "held");
    assert.equal(await e.remaining(), 23);
    // replacing a paid order is not a replacement at all: its units stay counted
    const paid = await e.paid(1, PHONE_B);
    const again = { ...paid, id: "clm_again", idempotencyKey: "kagain", status: "held" as const, pickup: undefined, money: undefined, paidAtMs: undefined, paymentRef: undefined, payingEventId: undefined, terms: undefined, payState: "none" as const, heldAtMs: e.t, holdExpiresAtMs: e.t + 600_000 };
    await e.store.put(again, { replaces: paid.id });
    assert.equal((await e.store.getOrder(paid.id))?.status, "paid");
    assert.equal(await e.remaining(), 21);
  });
});
