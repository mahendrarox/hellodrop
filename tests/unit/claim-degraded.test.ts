/** Issue #175 - restore from complete history, transactional endDrop, degraded backing. Tests carry [#175 RD-NN]. Doubles only, injected clock. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDrop, type Drop } from "../../lib/drops/drop";
import { FakeGateway, FakeOtp } from "../../lib/claim/doubles";
import { BrowserBacking, MemoryBacking } from "../../lib/claim/backing";
import { ClaimService } from "../../lib/claim/service";
import { MemoryClaimStore, StoreDegraded, type GatewayEvent, type Order, type StoreSnapshot } from "../../lib/claim/store";
import { MSG, type ClaimTerms } from "../../lib/claim/core";

const T0 = Date.parse("2026-12-16T18:00:00Z");
const TERMS: ClaimTerms = { perCustomerCap: 3, holdMinutes: 10, city: "Farmers Branch", zips: ["75234"] };
const base = { restaurant: "Fuzzy's Taco Shop", dishName: "Regular Taco Family Meal", description: "Tacos", portion: "Family meal", dropType: "bundle", serves: "4", mediaUrl: "", mediaKind: "", priceText: "25.00", regularPriceText: "40.00", maxQtyText: "25", pickupDate: "2026-12-17", pickupStart: "17:00", pickupEnd: "20:00", cutoffDate: "2026-12-17", cutoffTime: "14:00" };
const DROP: Drop = { ...createDrop(base), id: "drop-1", published: true };
const phone = (i: number) => `(214) 555-${String(1000 + i)}`;
const NOTICE_UNAVAILABLE = "Claiming is unavailable in this browser — please try another browser.";
const NOTICE_CORRUPT = "Saved claim data could not be read — claiming is paused.";

type Backing = MemoryBacking | BrowserBacking;
class Tab {
  store: MemoryClaimStore; gateway: FakeGateway; otp: FakeOtp; svc: ClaimService;
  constructor(public clock: { t: number }, backing?: Backing) {
    this.store = new MemoryClaimStore(() => clock.t, backing);
    this.gateway = new FakeGateway(() => clock.t);
    this.otp = new FakeOtp(() => clock.t);
    this.svc = new ClaimService({ store: this.store, gateway: this.gateway, otp: this.otp, now: () => clock.t });
  }
  async init() { await this.store.registerDrop(DROP, TERMS); return this; }
  async verify(p: string) { const s = await this.svc.startVerification({ phone: p, firstName: "Maria" }); assert.ok(s.ok); if (!s.verified) assert.deepEqual(await this.svc.confirmCode({ phone: p, firstName: "Maria", code: this.otp.lastCode }), { ok: true }); }
  hold(p: string, qty = 1) { return this.svc.placeHold({ dropId: "drop-1", phone: p, firstName: "Maria", quantity: qty, idempotencyKey: `k${Math.random()}`, location: "Farmers Branch" }); }
  pay(o: Order, p: string) { return this.svc.startPayment({ orderId: o.id, phone: p, location: "Farmers Branch", ctx: { ip: "203.0.113.9", userAgent: "test-agent", channel: "claim link" } }); }
  async pending(p: string, qty = 1): Promise<{ order: Order; success: GatewayEvent }> {
    await this.verify(p);
    const h = await this.hold(p, qty); assert.ok(h.ok);
    const r = await this.pay(h.order, p); assert.ok(r.ok);
    const [success] = this.gateway.drain(); assert.ok(success);
    return { order: (await this.store.getOrder(h.order.id))!, success };
  }
  async paid(p: string, qty = 1): Promise<Order> { const { order, success } = await this.pending(p, qty); await this.svc.handleGatewayEvent(success); const o = (await this.store.getOrder(order.id))!; assert.equal(o.status, "paid"); return o; }
  /** the whole customer journey; returns "paid" or the refusal code */
  async buy(p: string, qty = 1): Promise<string> {
    await this.verify(p);
    const h = await this.hold(p, qty); if (!h.ok) return h.code;
    const r = await this.pay(h.order, p); if (!r.ok) return r.code;
    for (const e of this.gateway.drain()) await this.svc.handleGatewayEvent(e);
    return (await this.store.getOrder(h.order.id))!.status === "paid" ? "paid" : "unpaid";
  }
}
const refundEvent = (o: Order, cents: number, id: string, t = T0): GatewayEvent => ({ id, type: "payment.refunded", claimId: o.id, paymentRef: o.paymentRef!, amountCents: cents, currency: "usd", dropId: o.dropId, fingerprint: o.fingerprint, atMs: t });
const reload = async (snap: StoreSnapshot) => { const s = new MemoryClaimStore(() => T0); await s.registerDrop(DROP, TERMS); s.restore(snap); return s; };
const view = async (s: MemoryClaimStore, o: Order, tab: Tab, p: string) => { const svc = new ClaimService({ store: s, gateway: tab.gateway, otp: tab.otp, now: () => T0 }); const st = await svc.startVerification({ phone: p, firstName: "Maria" }); assert.ok(st.ok); await svc.confirmCode({ phone: p, firstName: "Maria", code: tab.otp.lastCode }); return svc.viewOrder(o.id, p); };
const sharedStorage = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), map: m }; };

describe("claim restore history, endDrop transaction, degraded backing", () => {
  it("[#175 RD-01] restore derives cumulative partial refunds from the complete event history", async () => {
    const e = await new Tab({ t: T0 }).init();
    const paid = await e.paid(phone(1));
    const snap = e.store.snapshot();
    snap.events.push(refundEvent(paid, 2000, "evt_r20")); // matched $20 refund, absent from the saved refund-id list
    snap.orders = snap.orders.map((o) => (o.id === paid.id ? { ...o, refundEventIds: [], refundedCents: 0 } : o));
    const s = await reload(snap);
    const o = (await s.getOrder(paid.id))!;
    assert.equal(o.refundedCents, 2000); assert.equal(o.status, "paid"); assert.ok(o.pickup);
    assert.deepEqual(o.refundEventIds, ["evt_r20"]);
    const more = await s.applyEvent(refundEvent(paid, 2000, "evt_r20b", T0 + 1000));
    assert.equal(more, "refund_unmatched");
    const after = (await s.getOrder(paid.id))!;
    assert.equal(after.refundedCents, 2000); assert.equal(after.status, "paid");
    assert.ok((await s.listExceptions()).some((x) => x.kind === "refund_unmatched" && x.eventId === "evt_r20b"));
  });

  it("[#175 RD-02] restore parks when the refund summary and event history disagree", async () => {
    const e = await new Tab({ t: T0 }).init();
    const paid = await e.paid(phone(1), 2); // $50
    const cases: Array<{ events: GatewayEvent[]; patch: Partial<Order> }> = [
      { events: [], patch: { refundEventIds: ["evt_ghost"], refundedCents: 2000 } }, // summary claims a refund history does not hold
      { events: [refundEvent(paid, 2000, "evt_r20")], patch: { refundEventIds: ["evt_r20"], refundedCents: 500 } }, // history supports a different total
      { events: [], patch: { refundEventIds: [], refundedCents: 1000 } }, // total with no history at all
    ];
    for (const c of cases) {
      const snap = e.store.snapshot();
      snap.events.push(...c.events);
      snap.orders = snap.orders.map((o) => (o.id === paid.id ? { ...o, ...c.patch } : o));
      const s = await reload(snap);
      const o = (await s.getOrder(paid.id))!;
      assert.equal(o.status, "reconciliation"); assert.deepEqual(o.reconcile, { reason: "refund_summary_disagrees_with_history", holdsUnits: true });
      assert.equal(o.pickup, undefined);
      assert.equal(await s.remaining("drop-1"), 23, "the units are not silently freed");
    }
  });

  it("[#175 RD-03] partial refunds in history summing to the full amount restore as refunded", async () => {
    const e = await new Tab({ t: T0 }).init();
    const paid = await e.paid(phone(1));
    const snap = e.store.snapshot();
    snap.events.push(refundEvent(paid, 1000, "evt_a", T0 + 1), refundEvent(paid, 1500, "evt_b", T0 + 2));
    snap.orders = snap.orders.map((o) => (o.id === paid.id ? { ...o, refundEventIds: ["evt_a"], refundedCents: 1000 } : o));
    const s = await reload(snap);
    const o = (await s.getOrder(paid.id))!;
    assert.equal(o.status, "refunded"); assert.equal(o.refundedCents, 2500);
    const v = await view(s, o, e, phone(1));
    assert.equal(v?.state, "refunded"); assert.equal(v?.message, "Refund recorded — this QR code is no longer valid."); assert.equal(v?.qrPath, undefined);
    assert.equal(await s.remaining("drop-1"), 25, "the unit is freed before cutoff");
    assert.equal(await s.unitsHeldBy("drop-1", paid.phoneHash, false), 0);
  });

  it("[#175 RD-04] ending a Drop is transactional and visible to every instance", async () => {
    const clock = { t: T0 }, backing = new MemoryBacking();
    const a = await new Tab(clock, backing).init(), b = await new Tab(clock, backing).init();
    const paid = await a.paid(phone(1));
    await b.verify(phone(2));
    await a.store.endDrop("drop-1");
    assert.equal((await b.svc.availability("drop-1"))?.message, "This Drop has ended.");
    const r = await b.hold(phone(2));
    assert.deepEqual(r.ok ? null : { code: r.code, message: r.message }, { code: "ended", message: "This Drop has ended." });
    assert.equal(b.gateway.attempts.length, 0);
    for (const t of [a, b]) { const o = (await t.store.getOrder(paid.id))!; assert.equal(o.status, "paid"); assert.deepEqual(o.pickup, paid.pickup); }
    assert.equal((await b.svc.viewOrder(paid.id, phone(1)) === null), true); // b never verified that phone: the QR is only the owner's
    assert.equal((await a.svc.viewOrder(paid.id, phone(1)))?.state, "paid");
  });

  it("[#175 RD-05] the ended state persists across restore", async () => {
    const clock = { t: T0 }, backing = new MemoryBacking();
    const a = await new Tab(clock, backing).init();
    const paid = await a.paid(phone(1));
    await a.store.endDrop("drop-1");
    const fresh = await new Tab(clock, backing).init();
    assert.equal((await fresh.svc.availability("drop-1"))?.message, "This Drop has ended.");
    await fresh.verify(phone(2));
    const r = await fresh.hold(phone(2));
    assert.deepEqual(r.ok ? null : r.code, "ended"); assert.equal(fresh.gateway.attempts.length, 0);
    assert.equal((await fresh.store.getOrder(paid.id))!.status, "paid");
    assert.equal((await fresh.svc.paidOrders("drop-1")).length, 1);
    const viaSnapshot = await reload(a.store.snapshot());
    assert.equal((await new ClaimService({ store: viaSnapshot, gateway: a.gateway, otp: a.otp, now: () => T0 }).availability("drop-1"))?.code, "ended");
  });

  it("[#175 RD-06] ending a Drop racing a claim for the last unit serializes", async () => {
    // concurrent, across independent instances: exactly one outcome, whichever the lock admits first
    for (const endFirst of [true, false]) {
      const clock = { t: T0 }, backing = new MemoryBacking();
      const a = await new Tab(clock, backing).init();
      for (let i = 0; i < 8; i++) await a.paid(phone(i), 3); // 24 of 25 sold
      const b = await new Tab(clock, backing).init();
      const claim = b.buy(phone(20));
      const end = endFirst ? a.store.endDrop("drop-1") : claim.then(() => a.store.endDrop("drop-1"));
      const [outcome] = await Promise.all([claim, end]);
      const orders = await a.store.ordersForDrop("drop-1");
      const paidUnits = orders.filter((o) => o.status === "paid").reduce((n, o) => n + o.quantity, 0);
      const endedAt = (await a.store.getDrop("drop-1"))!.endedAtMs!;
      if (outcome === "paid") { assert.equal(paidUnits, 25); assert.ok(orders.filter((o) => o.status === "paid").every((o) => o.paidAtMs! <= endedAt)); }
      else { assert.equal(outcome, "ended"); assert.equal(b.gateway.attempts.length, 0); assert.equal(paidUnits, 24); }
      assert.ok(paidUnits <= 25);
    }
    // a charge in flight when the end commits is never turned into a paid order after the end
    const clock = { t: T0 }, backing = new MemoryBacking();
    const a = await new Tab(clock, backing).init(), b = await new Tab(clock, backing).init();
    const { order, success } = await b.pending(phone(1));
    await a.store.endDrop("drop-1");
    const r = await b.svc.handleGatewayEvent(success);
    assert.deepEqual(r, { ok: true, outcome: "refund_required" });
    const o = (await a.store.getOrder(order.id))!;
    assert.notEqual(o.status, "paid"); assert.equal(o.pickup, undefined);
    assert.ok((await a.store.listExceptions()).some((x) => x.kind === "refund_required" && x.claimId === order.id));
    // a hold that exists when the end commits cannot start a new payment: zero gateway attempts
    const c = await new Tab(clock, backing).init(); await c.verify(phone(2));
    const h = await c.hold(phone(2)); assert.equal(h.ok, false);
  });

  it("[#175 RD-07] without Web Locks the store refuses writes with backing_unavailable", async () => {
    const seed = new MemoryBacking();
    const s0 = await new Tab({ t: T0 }, seed).init();
    for (let i = 0; i < 8; i++) await s0.paid(phone(i), 3); // 24 of 25 sold, persisted
    const storage = sharedStorage(); storage.setItem("k", seed.read()!);
    const before = storage.map.get("k");
    const mk = () => new Tab({ t: T0 }, new BrowserBacking("k", { storage, locks: null })); // the lock primitive removed
    const [a, b] = [await mk().init(), await mk().init()];
    const results = await Promise.all([a, b].map(async (t, i) => { await t.verify(phone(30 + i)); const h = await t.hold(phone(30 + i)); return h.ok ? "held" : `${h.code}|${h.message}`; }));
    assert.deepEqual(results, [`backing_unavailable|${NOTICE_UNAVAILABLE}`, `backing_unavailable|${NOTICE_UNAVAILABLE}`]);
    assert.deepEqual(await a.store.degraded(), { state: "backing_unavailable", notice: NOTICE_UNAVAILABLE });
    assert.equal(a.gateway.attempts.length + b.gateway.attempts.length, 0);
    assert.equal(storage.map.get("k"), before, "no order was written");
    assert.equal((await a.store.ordersForDrop("drop-1")).filter((o) => o.status === "paid").length, 8);
    await assert.rejects(a.store.endDrop("drop-1"), (e: unknown) => e instanceof StoreDegraded && e.code === "backing_unavailable");
  });

  it("[#175 RD-08] corrupt backing never reads as empty", async () => {
    const clock = { t: T0 }, backing = new MemoryBacking();
    const a = await new Tab(clock, backing).init();
    for (let i = 0; i < 2; i++) await a.paid(phone(i), 3);
    const pend = await a.pending(phone(9));
    const raw = backing.read()!;
    backing.write(raw.slice(0, Math.floor(raw.length / 2))); // truncated payload
    const corrupted = backing.read();
    const f = await new Tab(clock, backing).init();
    assert.deepEqual(await f.store.degraded(), { state: "backing_corrupt", notice: NOTICE_CORRUPT });
    const av = await f.svc.availability("drop-1"); assert.deepEqual(av && { code: av.code, message: av.message }, { code: "backing_corrupt", message: NOTICE_CORRUPT });
    assert.notEqual(await f.store.remaining("drop-1"), 25, "never full capacity"); assert.equal(await f.store.remaining("drop-1"), 0);
    await f.verify(phone(40));
    const h = await f.hold(phone(40)); assert.deepEqual(h.ok ? null : { code: h.code, message: h.message }, { code: "backing_corrupt", message: NOTICE_CORRUPT });
    await f.verify(phone(9));
    const p = await f.svc.startPayment({ orderId: pend.order.id, phone: phone(9), location: "Farmers Branch", ctx: { ip: "x", userAgent: "y", channel: "claim link" } });
    assert.deepEqual(p.ok ? null : p.code, "backing_corrupt");
    assert.equal(f.gateway.attempts.length, 0);
    assert.equal(backing.read(), corrupted, "the paid history is not erased");
  });

  it("[#175 RD-09] a degraded refusal preserves the unreadable bytes", async () => {
    // truncated payload
    const clock = { t: T0 }, backing = new MemoryBacking();
    const a = await new Tab(clock, backing).init();
    const pend = await a.pending(phone(1));
    const raw = backing.read()!;
    backing.write(raw.slice(0, raw.length - 40));
    const bytes = backing.read();
    const f = await new Tab(clock, backing).init(); await f.verify(phone(2)); await f.verify(phone(1));
    const h = await f.hold(phone(2)); assert.deepEqual(h.ok ? null : h.code, "backing_corrupt");
    const p = await f.pay(pend.order, phone(1)); assert.deepEqual(p.ok ? null : p.code, "backing_corrupt");
    await assert.rejects(f.store.put({ ...pend.order, status: "payment_pending" }), (e: unknown) => e instanceof StoreDegraded && e.code === "backing_corrupt");
    await assert.rejects(f.store.applyEvent(pend.success), (e: unknown) => e instanceof StoreDegraded && e.code === "backing_corrupt");
    assert.deepEqual(await f.svc.handleGatewayEvent(pend.success), { ok: false, retryable: true });
    assert.equal(backing.read(), bytes, "byte-identical after every attempted write");
    // a backing read that throws
    class Throwing extends MemoryBacking { broken = false; read(): string | null { if (this.broken) throw new Error("read failed"); return super.read(); } peek() { return super.read(); } }
    const tb = new Throwing();
    const g = await new Tab(clock, tb).init(); await g.paid(phone(3));
    const good = tb.peek(); tb.broken = true;
    const t = await new Tab(clock, tb).init(); await t.verify(phone(4));
    const h2 = await t.hold(phone(4)); assert.deepEqual(h2.ok ? null : { code: h2.code, message: h2.message }, { code: "backing_corrupt", message: NOTICE_CORRUPT });
    assert.equal(tb.peek(), good);
  });
});
