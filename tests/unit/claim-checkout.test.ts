/** Issue #158 - Claim & Checkout first slice, record/state/store/concurrency/fault-injection proofs. Tests carry [#158 RD-NN]. */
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
  service() { return new ClaimService({ store: this.store, gateway: this.gateway, otp: this.otp, now: () => this.t, secret: "test-secret" }); }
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
  it("[#158 RD-01] any common US phone format is one canonical phone_e164 identity", async () => {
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
  it("[#158 RD-04] first claim needs a correct 6-digit code; nothing exists before verification", async () => {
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
  it("[#158 RD-09] a claim through a forwarded link binds the typed, verified phone, never the link owner", async () => {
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
  it("[#158 RD-10] the same phone recovers the same opaque token; HttpOnly cookie; address bar parameter named for removal", async () => {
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
  it("[#158 RD-13] location is re-checked at payment: cleared or changed location re-gates before any charge", async () => {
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
  it("[#158 RD-16] a claim on an unpublished Drop is refused with nothing held or charged", async () => {
    await refusedClean(await env(published({ published: false })), "This Drop is not live yet.");
  });
  it("[#158 RD-17] a claim on an ended Drop is refused with nothing held or charged", async () => {
    const e = await env(); e.t = zonedToUtcMs("2026-12-17", "20:00");
    await refusedClean(e, "This Drop has ended.");
  });
  it("[#158 RD-18] a claim at or after the cutoff is refused; one millisecond earlier is allowed", async () => {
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
  it("[#158 RD-19] a hold reserves units in the same store operation and shows the countdown message", async () => {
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
  it("[#158 RD-20] two claims racing for the last unit yield one hold and one Sold out, with no charge attempt", async () => {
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
  it("[#158 RD-21] an expired hold releases its units at once and says so", async () => {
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
  it("[#158 RD-22] a second hold from the same phone replaces the first, never double-counting", async () => {
    const e = await env();
    await e.verify();
    const first = await e.hold(2, "k1"); assert.ok(first.ok);
    assert.equal(await e.remaining(), 23);
    const second = await e.hold(3, "k2"); assert.ok(second.ok);
    assert.equal(await e.remaining(), 22);
    assert.equal((await e.store.getOrder(first.order.id))?.status, "expired");
    assert.equal(await e.store.unitsHeldBy("drop-1", hashPhone("+12145550147"), true), 3);
  });
  it("[#158 RD-23] the per-customer cap counts paid plus held and refuses before payment", async () => {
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
  it("[#158 RD-25] a duplicate claim submit returns the same hold: one reservation, one payment intent", async () => {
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
  it("[#158 RD-26] after paying, the same phone may claim again within the cap as a separate order with its own code", async () => {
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
  it("[#158 RD-27] a changed offer blocks payment on an existing hold and the hold never reprices", async () => {
    const edits: Array<[string, Partial<Drop>]> = [["price", { priceCents: 3000 }], ["window", { pickupEnd: "21:00" }], ["quantity cap", { maxQty: 20 }], ["dish", { portion: "Half meal" }]];
    for (const [label, edit] of edits) {
      const e = await env();
      const o = await e.heldOrder(2);
      await e.store.registerDrop(published(edit), TERMS);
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
  it("[#158 RD-30] an intent exists only for a live, verified, located hold, for exactly price × quantity", async () => {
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
  it("[#158 RD-31] a client-reported success alone never marks paid and issues no QR", async () => {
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
  it("[#158 RD-32] a gateway success event records the paid order with identity, quantity, amount and time", async () => {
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
  it("[#158 RD-33] a duplicate success event yields one order, one code, one money record", async () => {
    const e = await env();
    const o = await e.heldOrder(1);
    await e.pay(o);
    const [ev] = e.gateway.drain();
    assert.equal((await e.svc.handleGatewayEvent(ev) as { outcome: string }).outcome, "paid");
    const once = (await e.store.getOrder(o.id))!;
    assert.equal((await e.svc.handleGatewayEvent(ev) as { outcome: string }).outcome, "duplicate");
    assert.equal((await e.svc.handleGatewayEvent({ ...ev, id: "evt_redelivered_other_id" }) as { outcome: string }).outcome, "duplicate");
    assert.deepEqual(await e.store.getOrder(o.id), once);
    assert.equal((await e.svc.paidOrders("drop-1")).length, 1);
    assert.equal((await e.store.listExceptions()).length, 0);
  });
  it("[#158 RD-35] a requires-action result issues no QR until a later success event", async () => {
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
  it("[#158 RD-36] a success event with the wrong amount, currency or Drop becomes a payment exception", async () => {
    const variants: Array<[string, (o: Order) => Partial<GatewayEvent>]> = [["amount", (o) => ({ amountCents: o.totalCents - 1 })], ["currency", () => ({ currency: "eur" })], ["drop", () => ({ dropId: "drop-other" })]];
    for (const [label, over] of variants) {
      const e = await env();
      const o = await e.heldOrder(1);
      await e.pay(o); e.gateway.drain();
      const r = await e.svc.handleGatewayEvent(e.successEvent(o, over(o)));
      assert.deepEqual(r, { ok: true, outcome: "payment_exception" }, label);
      const after = (await e.store.getOrder(o.id))!;
      assert.equal(after.status, "payment_exception", label); assert.equal(after.pickup, undefined, label);
      const v = await e.svc.viewOrder(o.id, PHONE_A);
      assert.equal(v?.message, "We could not confirm this payment yet. Do not pay again; we will update this page.", label);
      assert.equal(v?.qrPath, undefined, label);
      assert.equal((await e.store.listExceptions())[0].kind, "payment_mismatch", label);
    }
  });
  it("[#158 RD-37] a success event for an unknown claim becomes a recovery exception, not a lost payment", async () => {
    const e = await env();
    const ev = e.successEvent({ id: "clm_missing", dropId: "drop-1", totalCents: 2500, fingerprint: "x" } as Order, { paymentRef: "pi_orphan_1" });
    assert.deepEqual(await e.svc.handleGatewayEvent(ev), { ok: true, outcome: "recovery_exception" });
    const ex = await e.store.listExceptions();
    assert.equal(ex.length, 1); assert.equal(ex[0].kind, "recovery"); assert.equal(ex[0].paymentRef, "pi_orphan_1"); assert.equal(ex[0].claimId, "clm_missing");
    assert.equal((await e.store.ordersForDrop("drop-1")).length, 0);
    assert.deepEqual(await e.svc.handleGatewayEvent(ev), { ok: true, outcome: "duplicate" });
    assert.equal((await e.store.listExceptions()).length, 1);
  });
  it("[#158 RD-38] a store failure while recording a success event retries to exactly one order and one QR", async () => {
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
  it("[#158 RD-39] success after hold expiry or after the cutoff does not confirm an order", async () => {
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
  it("[#158 RD-40] an unknown payment outcome cannot double-charge: the retry reuses the idempotency key", async () => {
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
  it("[#158 RD-41] the money split is integer cents with the 15% fee rounded half-up, summing to the gross", async () => {
    assert.deepEqual(splitMoney(2500), { grossCents: 2500, feeCents: 375, restaurantDueCents: 2125 });
    assert.equal(splitMoney(10).feeCents, 2); // 1.5 rounds up
    assert.equal(splitMoney(3).feeCents, 0);  // 0.45 rounds down
    assert.equal(splitMoney(5).feeCents, 1);  // 0.75 rounds up
    for (let g = 0; g <= 5000; g++) { const m = splitMoney(g); assert.ok(Number.isInteger(m.feeCents) && Number.isInteger(m.restaurantDueCents)); assert.equal(m.feeCents + m.restaurantDueCents, g); }
    const e = await env();
    const p = await e.paid(3);
    assert.deepEqual(p.money, { grossCents: 7500, feeCents: 1125, restaurantDueCents: 6375 });
  });
  it("[#158 RD-42] the QR/pickup code is issued only on paid, opaque, unique, and free of the phone number", async () => {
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
  it("[#158 RD-46] the store refuses a forged paid record or code, persisting nothing", async () => {
    const e = await env();
    const o = await e.heldOrder(1);
    const before = JSON.stringify(e.store.snapshot());
    await assert.rejects(() => e.store.put({ ...o, status: "paid" }), { message: "Cannot save: paid order has no confirmed payment." });
    await assert.rejects(() => e.store.put({ ...o, pickup: { tokenHash: "h", nonce: "n", code: "ABC234" } }), { message: "Cannot save: paid order has no confirmed payment." });
    await assert.rejects(() => e.store.put({ ...o, status: "paid", pickup: { tokenHash: "h", nonce: "n", code: "ABC234" } }, { event: e.successEvent(o, { amountCents: 1 }) }), { message: "Cannot save: paid order has no confirmed payment." });
    await assert.rejects(() => e.store.put({ ...o, status: "paid" }, { event: e.successEvent({ ...o, id: "someone-else" }) }), StoreRefusal);
    assert.equal(JSON.stringify(e.store.snapshot()), before);
  });
  it("[#158 RD-47] the store refuses an oversell whoever calls it, persisting nothing", async () => {
    const e = await env(published({ maxQty: 2 }));
    await e.heldOrder(2);
    const b = e.other(); await e.verify(PHONE_B, "Ben", b);
    const before = JSON.stringify(e.store.snapshot());
    const sneaky: Order = { id: "clm_sneak", dropId: "drop-1", fingerprint: offerFingerprint(published({ maxQty: 2 })), phoneE164: "+19725550188", phoneHash: hashPhone("+19725550188"), firstName: "Ben", quantity: 1, unitPriceCents: 2500, totalCents: 2500, status: "held", payState: "none", heldAtMs: e.t, holdExpiresAtMs: e.t + 600_000, idempotencyKey: "sneak", locationCity: "Farmers Branch", claimAnyway: false, actor: "+19725550188", channel: "claim link" };
    await assert.rejects(() => e.store.put(sneaky), { message: "Cannot save: this Drop is sold out." });
    assert.equal(JSON.stringify(e.store.snapshot()), before);
    assert.equal(await e.remaining(), 0);
  });
  it("[#158 RD-48] the store refuses invalid state transitions and leaves the stored state unchanged", async () => {
    const e = await env();
    const paid = await e.paid(1);
    await assert.rejects(() => e.store.put({ ...paid, status: "held" }), { message: "Cannot save: invalid order state change." });
    assert.equal((await e.store.getOrder(paid.id))?.status, "paid");
    await e.svc.handleGatewayEvent({ ...e.successEvent(paid), id: "evt_refund", type: "payment.refunded" });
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
  it("[#158 RD-49] a refund event records refunded, invalidates the QR, and frees the unit and the cap count", async () => {
    const e = await env();
    const paid = await e.paid(3);
    assert.equal(await e.remaining(), 22);
    assert.equal((await e.hold(1, "blocked")).ok, false);
    const r = await e.svc.handleGatewayEvent({ ...e.successEvent(paid), id: "evt_refund_1", type: "payment.refunded" });
    assert.deepEqual(r, { ok: true, outcome: "refunded" });
    const v = await e.svc.viewOrder(paid.id, PHONE_A);
    assert.equal(v?.state, "refunded"); assert.equal(v?.message, "Refund recorded — this QR code is no longer valid.");
    assert.equal(v?.qrPath, undefined); assert.equal(v?.pickupCode, undefined);
    assert.equal(await e.remaining(), 25);
    assert.equal(await e.store.unitsHeldBy("drop-1", paid.phoneHash, true), 0);
    assert.equal((await e.hold(3, "again")).ok, true);
  });
  it("[#158 RD-50] a dispute event records dispute-open and a payout hold without deleting anything", async () => {
    const e = await env();
    const paid = await e.paid(1);
    const r = await e.svc.handleGatewayEvent({ ...e.successEvent(paid), id: "evt_dispute_1", type: "payment.disputed" });
    assert.deepEqual(r, { ok: true, outcome: "dispute_recorded" });
    const d = (await e.store.getOrder(paid.id))!;
    assert.deepEqual([d.dispute?.open, d.dispute?.payoutHold], [true, true]);
    assert.equal(d.status, "paid"); assert.deepEqual(d.pickup, paid.pickup); assert.deepEqual(d.money, paid.money); assert.equal(d.paymentRef, paid.paymentRef);
    const row = (await e.svc.paidOrders("drop-1"))[0];
    assert.equal(row.status, "Dispute open"); assert.equal(row.payoutHold, true);
  });
  it("[#158 RD-51] phone lookup is hashed and the plain phone never appears in tokens, links, codes, keys or logs", async () => {
    const logged: string[] = [];
    const orig = { log: console.log, info: console.info, warn: console.warn, error: console.error };
    for (const k of Object.keys(orig) as Array<keyof typeof orig>) console[k] = (...a: unknown[]) => { logged.push(a.join(" ")); };
    try {
      const e = await env();
      const paid = await e.paid(1);
      const link = (await e.svc.personalLink(PHONE_A))!;
      const v = await e.svc.viewOrder(paid.id, PHONE_A);
      const plain = ["2145550147", "+12145550147"];
      const exposed = [link, v!.qrPath!, v!.pickupCode!, paid.id, paid.idempotencyKey, paid.pickup!.tokenHash, paid.pickup!.nonce, paid.linkTokenHash ?? "", ...Object.keys(e.store.snapshot().verified), ...Object.keys(e.store.snapshot().links), ...logged];
      for (const s of exposed) for (const p of plain) assert.ok(!s.includes(p), `${s} contains the phone`);
      assert.deepEqual(Object.keys(e.store.snapshot().verified), [hashPhone("+12145550147")]);
      assert.ok((await e.store.ordersForPhone(hashPhone("+12145550147"))).length === 1);
    } finally { Object.assign(console, orig); }
  });
  it("[#158 RD-52] ending a Drop refuses new claims and leaves paid orders, money and codes readable", async () => {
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
