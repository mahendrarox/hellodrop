/** Issue #171 - Claim & Checkout transaction model: one atomic store decision. Tests carry [#171 RD-NN]. Doubles only, injected clock. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDrop, type Drop } from "../../lib/drops/drop";
import { FakeGateway, FakeOtp } from "../../lib/claim/doubles";
import { MemoryBacking } from "../../lib/claim/backing";
import { ClaimService } from "../../lib/claim/service";
import { MemoryClaimStore, type GatewayEvent, type Order, type StoreSnapshot } from "../../lib/claim/store";
import { MSG, type ClaimTerms } from "../../lib/claim/core";

const T0 = Date.parse("2026-12-16T18:00:00Z"); // Wed Dec 16, noon Central
const TERMS: ClaimTerms = { perCustomerCap: 3, holdMinutes: 10, city: "Farmers Branch", zips: ["75234"] };
const base = { restaurant: "Fuzzy's Taco Shop", dishName: "Regular Taco Family Meal", description: "Tacos", portion: "Family meal", dropType: "bundle", serves: "4", mediaUrl: "", mediaKind: "", priceText: "25.00", regularPriceText: "40.00", maxQtyText: "25", pickupDate: "2026-12-17", pickupStart: "17:00", pickupEnd: "20:00", cutoffDate: "2026-12-17", cutoffTime: "14:00" };
const DROP: Drop = { ...createDrop(base), id: "drop-1", published: true };
const phone = (i: number) => `(214) 555-${String(1000 + i)}`;

/** One browser tab: its own store instance (over a shared backing when given), gateway, verifier and service. */
class Tab {
  store: MemoryClaimStore; gateway: FakeGateway; otp: FakeOtp; svc: ClaimService;
  constructor(public clock: { t: number }, backing?: MemoryBacking) {
    this.store = new MemoryClaimStore(() => clock.t, backing);
    this.gateway = new FakeGateway(() => clock.t);
    this.otp = new FakeOtp(() => clock.t);
    this.svc = new ClaimService({ store: this.store, gateway: this.gateway, otp: this.otp, now: () => clock.t });
  }
  async init(drop = DROP) { await this.store.registerDrop(drop, TERMS); return this; }
  async verify(p: string) { const s = await this.svc.startVerification({ phone: p, firstName: "Maria" }); assert.ok(s.ok); if (!s.verified) assert.deepEqual(await this.svc.confirmCode({ phone: p, firstName: "Maria", code: this.otp.lastCode }), { ok: true }); }
  hold(p: string, qty = 1) { return this.svc.placeHold({ dropId: "drop-1", phone: p, firstName: "Maria", quantity: qty, idempotencyKey: `k${Math.random()}`, location: "Farmers Branch" }); }
  pay(o: Order, p: string) { return this.svc.startPayment({ orderId: o.id, phone: p, location: "Farmers Branch", ctx: { ip: "203.0.113.9", userAgent: "test-agent", channel: "claim link" } }); }
  /** verify, hold and start payment; the gateway's success event is returned undelivered */
  async pending(p: string, qty = 1): Promise<{ order: Order; success: GatewayEvent }> {
    await this.verify(p);
    const h = await this.hold(p, qty); assert.ok(h.ok);
    const r = await this.pay(h.order, p); assert.ok(r.ok);
    const [success] = this.gateway.drain(); assert.ok(success);
    return { order: (await this.store.getOrder(h.order.id))!, success };
  }
  async paid(p: string, qty = 1): Promise<Order> { const { order, success } = await this.pending(p, qty); await this.svc.handleGatewayEvent(success); const o = (await this.store.getOrder(order.id))!; assert.equal(o.status, "paid"); return o; }
}
const event = (o: Order, over: Partial<GatewayEvent> = {}, t = T0): GatewayEvent => ({ id: `evt_${Math.random()}`, type: "payment.succeeded", claimId: o.id, paymentRef: o.intentId ?? "pi_none", amountCents: o.totalCents, currency: "usd", dropId: o.dropId, fingerprint: o.fingerprint, atMs: t, ...over });
const outcome = (r: Awaited<ReturnType<ClaimService["handleGatewayEvent"]>>) => (r.ok ? r.outcome : "retry");
const reload = async (src: MemoryClaimStore, snap: StoreSnapshot = src.snapshot(), drop = DROP) => { const s = new MemoryClaimStore(() => T0); await s.registerDrop(drop, TERMS); s.restore(snap); return s; };

describe("claim & checkout transaction model", () => {
  it("[#171 RD-01] independent store instances cannot oversell the last unit", async () => {
    const clock = { t: T0 }, backing = new MemoryBacking();
    const a = await new Tab(clock, backing).init();
    for (let i = 0; i < 8; i++) await a.paid(phone(i), 3); // 24 of 25 sold
    const b = await new Tab(clock, backing).init(); // an independent instance over the same persisted snapshot
    assert.equal(await a.store.remaining("drop-1"), 1); assert.equal(await b.store.remaining("drop-1"), 1);
    const buy = async (tab: Tab, p: string) => {
      await tab.verify(p);
      const h = await tab.hold(p, 1);
      if (!h.ok) return h.code;
      const r = await tab.pay(h.order, p); if (!r.ok) return r.code;
      for (const e of tab.gateway.drain()) await tab.svc.handleGatewayEvent(e);
      return "paid";
    };
    const results = await Promise.all([buy(a, phone(20)), buy(b, phone(21))]);
    assert.deepEqual([...results].sort(), ["paid", "sold_out"]);
    const loser = results[0] === "paid" ? b : a;
    assert.equal(loser.gateway.attempts.length, 0, "the loser is told sold out before any charge");
    const paidUnits = (await a.store.ordersForDrop("drop-1")).filter((o) => o.status === "paid").reduce((n, o) => n + o.quantity, 0);
    assert.equal(paidUnits, 25);
    assert.equal(await a.store.remaining("drop-1"), 0); assert.equal(await b.store.remaining("drop-1"), 0);
  });

  it("[#171 RD-02] one payment reference funds at most one order", async () => {
    const e = await new Tab({ t: T0 }).init();
    const first = await e.paid(phone(1));
    const second = await e.pending(phone(2));
    const r = await e.svc.handleGatewayEvent(event(second.order, { paymentRef: first.paymentRef! }));
    assert.equal(outcome(r), "refund_required");
    const s = (await e.store.getOrder(second.order.id))!;
    assert.equal(s.status, "payment_exception"); assert.equal(s.pickup, undefined); assert.equal(s.paidAtMs, undefined);
    assert.equal((await e.store.getOrder(first.id))!.status, "paid");
    assert.ok((await e.store.listExceptions()).some((x) => x.kind === "refund_required" && x.claimId === second.order.id && x.paymentRef === first.paymentRef));
    // the store itself refuses a paid write that claims an owned reference, whoever calls it
    const forged: Order = { ...first, id: second.order.id, phoneE164: s.phoneE164, phoneHash: s.phoneHash, actor: s.actor, idempotencyKey: s.idempotencyKey, firstName: s.firstName };
    await assert.rejects(e.store.put(forged, { event: event(forged, { paymentRef: first.paymentRef! }) }));
    assert.equal((await e.store.getOrder(second.order.id))!.pickup, undefined);
  });

  it("[#171 RD-03] a success reference differing from the recorded intent is not accepted as paid", async () => {
    const e = await new Tab({ t: T0 }).init();
    const { order } = await e.pending(phone(1));
    assert.ok(order.intentId);
    const r = await e.svc.handleGatewayEvent(event(order, { paymentRef: "pi_not_the_intent" }));
    assert.equal(outcome(r), "payment_exception");
    const o = (await e.store.getOrder(order.id))!;
    assert.equal(o.status, "payment_exception"); assert.equal(o.pickup, undefined);
    assert.ok((await e.store.listExceptions()).some((x) => x.kind === "intent_mismatch" && x.claimId === order.id));
    // arriving BEFORE the intent response is recorded: still a recorded reconciliation state, never paid
    const early = await new Tab({ t: T0 }).init();
    await early.verify(phone(2));
    const h = await early.hold(phone(2)); assert.ok(h.ok);
    const orig = early.gateway.createIntent.bind(early.gateway);
    let during = "";
    early.gateway.createIntent = async (req) => { const res = await orig(req); during = outcome(await early.svc.handleGatewayEvent(event(h.order, { paymentRef: "pi_wrong" }))); return res; };
    const pr = await early.pay(h.order, phone(2)); assert.ok(pr.ok);
    assert.equal(during, "payment_exception");
    const after = (await early.store.getOrder(h.order.id))!;
    assert.notEqual(after.status, "paid"); assert.equal(after.pickup, undefined);
    assert.equal(pr.ok && pr.view.qrPath, undefined);
    // the gateway's own correct success event for the recorded intent then recovers it
    assert.equal(outcome(await early.svc.handleGatewayEvent(early.gateway.drain()[0])), "paid");
  });

  it("[#171 RD-04] a refund with the wrong Drop identity does not refund the order", async () => {
    const e = await new Tab({ t: T0 }).init();
    const paid = await e.paid(phone(1));
    for (const over of [{ dropId: "drop-other" }, { fingerprint: "f".repeat(64) }]) {
      const ev = event(paid, { type: "payment.refunded", paymentRef: paid.paymentRef!, ...over });
      assert.equal(outcome(await e.svc.handleGatewayEvent(ev)), "refund_unmatched");
    }
    const after = (await e.store.getOrder(paid.id))!;
    assert.equal(after.status, "paid"); assert.deepEqual(after.pickup, paid.pickup);
    assert.equal(await e.store.remaining("drop-1"), 24);
    assert.ok((await e.store.listExceptions()).filter((x) => x.kind === "refund_unmatched").length === 2);
  });

  it("[#171 RD-05] a valid capacity amendment preserves paid orders across restore", async () => {
    const e = await new Tab({ t: T0 }).init();
    const paid = await e.paid(phone(1));
    const amended: Drop = { ...DROP, maxQty: 24 };
    await e.store.amendOffer(amended);
    for (const s of [await reload(e.store, e.store.snapshot(), amended)]) {
      const o = (await s.getOrder(paid.id))!;
      assert.equal(s.lastRestoreDropped, 0); assert.equal(o.status, "paid"); assert.deepEqual(o.pickup, paid.pickup);
      assert.equal(await s.remaining("drop-1"), 23);
    }
    e.store.restore(e.store.snapshot()); // the same store, restored
    assert.equal(e.store.lastRestoreDropped, 0); assert.equal((await e.store.getOrder(paid.id))!.status, "paid"); assert.equal(await e.store.remaining("drop-1"), 23);
  });

  it("[#171 RD-06] a valid price amendment preserves paid orders across restore", async () => {
    const e = await new Tab({ t: T0 }).init();
    const paid = await e.paid(phone(1), 2);
    const amended: Drop = { ...DROP, priceCents: 3000 };
    await e.store.amendOffer(amended);
    for (const s of [e.store, await reload(e.store, e.store.snapshot(), amended)]) {
      if (s === e.store) s.restore(s.snapshot());
      const o = (await s.getOrder(paid.id))!;
      assert.equal(s.lastRestoreDropped, 0); assert.equal(o.status, "paid");
      assert.deepEqual(o.pickup, paid.pickup); assert.equal(o.unitPriceCents, 2500); assert.deepEqual(o.money, paid.money); assert.equal(o.money!.grossCents, 5000);
    }
  });

  // Issue #175 superseded the old expectation: a full matched refund in history is a COMPLETED refund, so restore derives
  // "refunded" (QR invalid, units freed) from the history instead of parking it as contradicted.
  it("[#171 RD-07] restore derives a refunded order from a full refund in history", async () => {
    const e = await new Tab({ t: T0 }).init();
    const paid = await e.paid(phone(1));
    const snap = e.store.snapshot();
    snap.events.push(event(paid, { type: "payment.refunded", paymentRef: paid.paymentRef! })); // history says fully refunded, saved status still says paid
    const s = await reload(e.store, snap);
    const o = (await s.getOrder(paid.id))!;
    assert.equal(o.status, "refunded"); assert.equal(o.refundedCents, 2500); assert.equal(s.lastRestoreReconciled, 0);
    assert.equal(await s.remaining("drop-1"), 25);
  });

  it("[#171 RD-08] restore does not release inventory on an unsupported refunded status", async () => {
    const e = await new Tab({ t: T0 }).init();
    const paid = await e.paid(phone(1), 2);
    const snap = e.store.snapshot();
    snap.orders = snap.orders.map((o) => (o.id === paid.id ? { ...o, status: "refunded", refundedAtMs: T0 } : o));
    const s = await reload(e.store, snap);
    const o = (await s.getOrder(paid.id))!;
    assert.equal(o.status, "reconciliation"); assert.equal(o.pickup, undefined); assert.equal(o.reconcile?.reason, "refunded_status_without_refund_event");
    assert.equal(await s.remaining("drop-1"), 23, "the units are not silently freed");
  });

  it("[#171 RD-09] restore refuses an impossible reservation timeline", async () => {
    const e = await new Tab({ t: T0 }).init();
    const paid = await e.paid(phone(1));
    for (const bad of [{ holdExpiresAtMs: paid.heldAtMs - 1 }, { paidAtMs: paid.heldAtMs - 1 }]) {
      const snap = e.store.snapshot();
      snap.orders = snap.orders.map((o) => (o.id === paid.id ? { ...o, ...bad } : o));
      const s = await reload(e.store, snap);
      const o = (await s.getOrder(paid.id))!;
      assert.equal(o.status, "reconciliation"); assert.equal(o.pickup, undefined); assert.equal(o.reconcile?.reason, "impossible_timeline");
      assert.equal(await s.remaining("drop-1"), 24);
    }
  });

  it("[#171 RD-10] concurrent identical success delivery is a genuine no-op", async () => {
    const clock = { t: T0 }, backing = new MemoryBacking();
    const a = await new Tab(clock, backing).init();
    const { order, success } = await a.pending(phone(1));
    const b = await new Tab(clock, backing).init();
    const outcomes = (await Promise.all([a.svc.handleGatewayEvent(success), b.svc.handleGatewayEvent(success), a.svc.handleGatewayEvent(success)])).map(outcome).sort();
    assert.deepEqual(outcomes, ["duplicate", "duplicate", "paid"]);
    const orders = (await a.store.ordersForDrop("drop-1")).filter((o) => o.status === "paid");
    assert.equal(orders.length, 1); assert.ok(orders[0].pickup); assert.deepEqual(orders[0].money, { grossCents: 2500, feeCents: 375, restaurantDueCents: 2125 });
    assert.equal((await a.store.listExceptions()).filter((x) => x.kind === "refund_required").length, 0);
    assert.equal((await b.store.getOrder(order.id))!.pickup?.tokenHash, orders[0].pickup!.tokenHash);
  });

  it("[#171 RD-11] a partial refund before success does not block the valid payment", async () => {
    const e = await new Tab({ t: T0 }).init();
    const { order, success } = await e.pending(phone(1));
    assert.equal(outcome(await e.svc.handleGatewayEvent(event(order, { type: "payment.refunded", amountCents: 1 }))), "out_of_order");
    assert.equal(outcome(await e.svc.handleGatewayEvent(success)), "paid");
    const o = (await e.store.getOrder(order.id))!;
    assert.equal(o.status, "paid"); assert.ok(o.pickup); assert.equal(o.refundedCents, 1);
    assert.ok((await e.svc.viewOrder(order.id, phone(1)))?.qrPath);
  });

  it("[#171 RD-12] concurrent success and full refund converge to one consistent state", async () => {
    for (const refundFirst of [true, false]) {
      const clock = { t: T0 }, backing = new MemoryBacking();
      const a = await new Tab(clock, backing).init();
      const { order, success } = await a.pending(phone(1));
      const b = await new Tab(clock, backing).init();
      const refund = event(order, { type: "payment.refunded", amountCents: order.totalCents });
      await Promise.all(refundFirst ? [b.svc.handleGatewayEvent(refund), a.svc.handleGatewayEvent(success)] : [a.svc.handleGatewayEvent(success), b.svc.handleGatewayEvent(refund)]);
      await b.verify(phone(1));
      for (const t of [a, b]) {
        const o = (await t.store.getOrder(order.id))!;
        assert.equal(o.status, "refunded"); assert.equal(await t.store.remaining("drop-1"), 25);
        assert.equal((await t.svc.viewOrder(order.id, phone(1)))?.qrPath, undefined);
        assert.equal((await t.svc.viewOrder(order.id, phone(1)))?.message, MSG.refunded);
      }
    }
  });

  it("[#171 RD-13] hold expiry at the final paid write is rechecked atomically", async () => {
    const clock = { t: T0 };
    const e = await new Tab(clock).init();
    const { order, success } = await e.pending(phone(1));
    clock.t = order.holdExpiresAtMs; // the exact expiry instant, immediately before the final paid transition
    assert.equal(outcome(await e.svc.handleGatewayEvent(success)), "refund_required");
    const o = (await e.store.getOrder(order.id))!;
    assert.notEqual(o.status, "paid"); assert.equal(o.pickup, undefined);
    assert.ok((await e.store.listExceptions()).some((x) => x.kind === "refund_required" && x.claimId === order.id));
    // one millisecond earlier the same event is valid
    const e2 = await new Tab({ t: T0 }).init();
    const p2 = await e2.pending(phone(2));
    e2.clock.t = p2.order.holdExpiresAtMs - 1;
    assert.equal(outcome(await e2.svc.handleGatewayEvent(p2.success)), "paid");
  });

  it("[#171 RD-14] one event validator serves live writes and restore", async () => {
    const e = await new Tab({ t: T0 }).init();
    const { order, success } = await e.pending(phone(1));
    const { atMs: _drop, ...noTime } = success;
    assert.equal(outcome(await e.svc.handleGatewayEvent(noTime as GatewayEvent)), "recovery_exception");
    assert.notEqual((await e.store.getOrder(order.id))!.status, "paid");
    assert.equal(await e.store.hasEvent(success.id), false);
    // the same event inside a saved snapshot is refused on restore too: never paid live, never a paid order that vanishes on reload
    const good = await new Tab({ t: T0 }).init(); const paid = await good.paid(phone(2));
    const snap = good.store.snapshot();
    snap.events = snap.events.map((ev) => { const { atMs: _x, ...rest } = ev; return rest as GatewayEvent; });
    const s = await reload(good.store, snap);
    assert.equal(await s.getOrder(paid.id), undefined); assert.ok(s.lastRestoreDropped >= 2);
    const after = await reload(e.store);
    assert.equal((await after.getOrder(order.id))!.status, (await e.store.getOrder(order.id))!.status);
  });

  it("[#171 RD-15] cumulative partial refunds have explicit semantics", async () => {
    const e = await new Tab({ t: T0 }).init();
    const paid = await e.paid(phone(1));
    const refund = (cents: number) => event(paid, { type: "payment.refunded", paymentRef: paid.paymentRef!, amountCents: cents });
    assert.equal(outcome(await e.svc.handleGatewayEvent(refund(1000))), "refund_partial");
    assert.equal(outcome(await e.svc.handleGatewayEvent(refund(1000))), "refund_partial");
    let o = (await e.store.getOrder(paid.id))!;
    assert.equal(o.status, "paid"); assert.equal(o.refundedCents, 2000);
    assert.ok((await e.svc.viewOrder(paid.id, phone(1)))?.qrPath); assert.equal(await e.store.remaining("drop-1"), 24);
    assert.equal(outcome(await e.svc.handleGatewayEvent(refund(600))), "refund_unmatched"); // more than the remaining 500
    const s = await reload(e.store); assert.equal((await s.getOrder(paid.id))!.refundedCents, 2000);
    assert.equal(outcome(await e.svc.handleGatewayEvent(refund(500))), "refunded");
    o = (await e.store.getOrder(paid.id))!;
    assert.equal(o.status, "refunded"); assert.equal(o.refundedCents, 2500);
    const v = await e.svc.viewOrder(paid.id, phone(1));
    assert.equal(v?.message, "Refund recorded — this QR code is no longer valid."); assert.equal(v?.qrPath, undefined);
    assert.equal(await e.store.remaining("drop-1"), 25); assert.equal(await e.store.unitsHeldBy("drop-1", paid.phoneHash, true), 0);
  });

  it("[#171 RD-16] a payment timestamped before hold creation is not accepted as paid", async () => {
    const clock = { t: T0 };
    const e = await new Tab(clock).init();
    const { order, success } = await e.pending(phone(1));
    clock.t = T0 - 60_000; // the clock moves backward
    assert.equal(outcome(await e.svc.handleGatewayEvent({ ...success, atMs: T0 - 60_000 })), "payment_exception");
    const o = (await e.store.getOrder(order.id))!;
    assert.equal(o.status, "payment_exception"); assert.equal(o.pickup, undefined);
    assert.ok((await e.store.listExceptions()).some((x) => x.kind === "timeline" && x.claimId === order.id));
    clock.t = T0 + 1000; // the correct event later completes it
    assert.equal(outcome(await e.svc.handleGatewayEvent(event(o, {}, T0 + 1000))), "paid");
  });
});
