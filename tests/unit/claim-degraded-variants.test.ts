/** Issue #178 - every failure of the backing primitives refuses by name. Tests carry [#178 RD-NN]. Doubles only, injected clock. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDrop, type Drop } from "../../lib/drops/drop";
import { FakeGateway, FakeOtp } from "../../lib/claim/doubles";
import { MemoryBacking } from "../../lib/claim/backing";
import { ClaimService } from "../../lib/claim/service";
import { MemoryClaimStore, StoreDegraded, type GatewayEvent, type Order } from "../../lib/claim/store";
import type { ClaimTerms } from "../../lib/claim/core";

const T0 = Date.parse("2026-12-16T18:00:00Z");
const TERMS: ClaimTerms = { perCustomerCap: 3, holdMinutes: 10, city: "Farmers Branch", zips: ["75234"] };
const base = { restaurant: "Fuzzy's Taco Shop", dishName: "Regular Taco Family Meal", description: "Tacos", portion: "Family meal", dropType: "bundle", serves: "4", mediaUrl: "", mediaKind: "", priceText: "25.00", regularPriceText: "40.00", maxQtyText: "25", pickupDate: "2026-12-17", pickupStart: "17:00", pickupEnd: "20:00", cutoffDate: "2026-12-17", cutoffTime: "14:00" };
const DROP: Drop = { ...createDrop(base), id: "drop-1", published: true };
const phone = (i: number) => `(214) 555-${String(1000 + i)}`;
const UNAVAILABLE = "Claiming is unavailable in this browser — please try another browser.";
const CORRUPT = "Saved claim data could not be read — claiming is paused.";

/** a backing whose lock request can reject and whose writes can throw (quota) */
class Faulty extends MemoryBacking {
  lockRejects = false; writeThrows = false;
  peek(): string | null { return super.read(); }
  write(raw: string): void { if (this.writeThrows) throw new Error("QuotaExceededError"); super.write(raw); }
  lock<T>(fn: () => T): Promise<T> { return this.lockRejects ? Promise.reject(new Error("lock request rejected")) : super.lock(fn); }
}
class Tab {
  store: MemoryClaimStore; gateway: FakeGateway; otp: FakeOtp; svc: ClaimService;
  constructor(public clock: { t: number }, backing?: MemoryBacking) {
    this.store = new MemoryClaimStore(() => clock.t, backing);
    this.gateway = new FakeGateway(() => clock.t); this.otp = new FakeOtp(() => clock.t);
    this.svc = new ClaimService({ store: this.store, gateway: this.gateway, otp: this.otp, now: () => clock.t });
  }
  async init() { await this.store.registerDrop(DROP, TERMS); return this; }
  async verify(p: string) { const s = await this.svc.startVerification({ phone: p, firstName: "Maria" }); assert.ok(s.ok); if (!s.verified) assert.deepEqual(await this.svc.confirmCode({ phone: p, firstName: "Maria", code: this.otp.lastCode }), { ok: true }); }
  hold(p: string, qty = 1) { return this.svc.placeHold({ dropId: "drop-1", phone: p, firstName: "Maria", quantity: qty, idempotencyKey: `k${Math.random()}`, location: "Farmers Branch" }); }
  pay(o: Order, p: string) { return this.svc.startPayment({ orderId: o.id, phone: p, location: "Farmers Branch", ctx: { ip: "203.0.113.9", userAgent: "test-agent", channel: "claim link" } }); }
  /** a live hold with a gateway-confirmed success event in hand, not yet delivered */
  async pending(p: string, qty = 1): Promise<{ order: Order; success: GatewayEvent }> {
    await this.verify(p);
    const h = await this.hold(p, qty); assert.ok(h.ok);
    const r = await this.pay(h.order, p); assert.ok(r.ok);
    const [success] = this.gateway.drain(); assert.ok(success);
    return { order: (await this.store.getOrder(h.order.id))!, success };
  }
}
const refusal = (r: { ok: boolean; code?: string; message?: string }) => (r.ok ? null : `${r.code}|${r.message}`);
const RETRYABLE = { ok: false, retryable: true };

describe("claim degraded backing variants", () => {
  it("[#178 RD-01] a lock request that rejects refuses a claim by name", async () => {
    const backing = new Faulty(); const t = await new Tab({ t: T0 }, backing).init();
    await t.verify(phone(1));
    backing.lockRejects = true;
    const h = await t.hold(phone(1));
    assert.equal(refusal(h), `backing_unavailable|${UNAVAILABLE}`);
    assert.equal(t.gateway.attempts.length, 0);
    backing.lockRejects = false;
    assert.deepEqual(await t.store.ordersForDrop("drop-1"), []);
    await assert.rejects(Promise.resolve().then(() => { backing.lockRejects = true; return t.store.endDrop("drop-1"); }), (e: unknown) => e instanceof StoreDegraded && e.code === "backing_unavailable" && e.message === UNAVAILABLE);
  });

  it("[#178 RD-02] a lock request that rejects refuses payment by name", async () => {
    const backing = new Faulty(); const t = await new Tab({ t: T0 }, backing).init();
    await t.verify(phone(1));
    const h = await t.hold(phone(1)); assert.ok(h.ok);
    backing.lockRejects = true;
    const p = await t.pay(h.order, phone(1));
    assert.equal(refusal(p), `backing_unavailable|${UNAVAILABLE}`);
    assert.equal(t.gateway.attempts.length, 0);
    backing.lockRejects = false;
    const o = (await t.store.getOrder(h.order.id))!;
    assert.equal(o.status, "held"); assert.equal(o.intentId, undefined); assert.equal(o.paidAtMs, undefined);
    assert.ok(!(await t.store.ordersForDrop("drop-1")).some((x) => x.status === "paid" || x.status === "payment_pending"));
  });

  it("[#178 RD-03] a backing write that throws refuses a claim by name", async () => {
    const backing = new Faulty(); const t = await new Tab({ t: T0 }, backing).init();
    await t.verify(phone(1));
    const seeded = await t.hold(phone(1)); assert.ok(seeded.ok); // persisted bytes exist
    await t.verify(phone(2));
    const prior = backing.peek();
    backing.writeThrows = true;
    const h = await t.hold(phone(2));
    assert.equal(refusal(h), `backing_unavailable|${UNAVAILABLE}`);
    assert.equal(t.gateway.attempts.length, 0);
    assert.equal(backing.peek(), prior, "prior bytes byte-identical");
    assert.equal((await t.store.ordersForDrop("drop-1")).length, 1);
    // empty storage: the very first write throws too
    const empty = new Faulty(); empty.writeThrows = true;
    const e = await new Tab({ t: T0 }, empty).init(); await e.verify(phone(3));
    assert.equal(refusal(await e.hold(phone(3))), `backing_unavailable|${UNAVAILABLE}`);
    assert.equal(empty.peek(), null); assert.deepEqual(await e.store.ordersForDrop("drop-1"), []);
  });

  it("[#178 RD-04] a paid event whose write fails is retryable by contract", async () => {
    const backing = new Faulty(); const t = await new Tab({ t: T0 }, backing).init();
    const { order, success } = await t.pending(phone(1));
    const prior = backing.peek();
    backing.writeThrows = true;
    assert.deepEqual(await t.svc.handleGatewayEvent(success), RETRYABLE);
    assert.equal(backing.peek(), prior);
    const o = (await t.store.getOrder(order.id))!;
    assert.notEqual(o.status, "paid"); assert.equal(o.pickup, undefined);
  });

  it("[#178 RD-05] a retried paid event after write recovery records exactly once", async () => {
    const backing = new Faulty(); const t = await new Tab({ t: T0 }, backing).init();
    const { order, success } = await t.pending(phone(1));
    backing.writeThrows = true;
    assert.deepEqual(await t.svc.handleGatewayEvent(success), RETRYABLE);
    backing.writeThrows = false;
    assert.deepEqual(await t.svc.handleGatewayEvent(success), { ok: true, outcome: "paid" });
    const paid = (await t.store.getOrder(order.id))!;
    assert.equal(paid.status, "paid"); assert.ok(paid.pickup);
    const remaining = await t.store.remaining("drop-1"); const bytes = backing.peek();
    assert.deepEqual(await t.svc.handleGatewayEvent(success), { ok: true, outcome: "duplicate" });
    assert.equal(backing.peek(), bytes); assert.equal(await t.store.remaining("drop-1"), remaining); assert.equal(remaining, 24);
    assert.equal((await t.store.ordersForDrop("drop-1")).filter((o) => o.status === "paid").length, 1);
  });

  const reopen = async (raw: string) => {
    const clock = { t: T0 }, backing = new MemoryBacking();
    const a = await new Tab(clock, backing).init();
    const { success } = await a.pending(phone(1)); await a.svc.handleGatewayEvent(success);
    assert.equal((await a.store.ordersForDrop("drop-1")).filter((o) => o.status === "paid").length, 1);
    const pend = await a.pending(phone(5)); // a live hold persisted before the payload is replaced
    backing.write(raw);
    const f = await new Tab(clock, backing).init();
    assert.deepEqual(await f.store.degraded(), { state: "backing_corrupt", notice: CORRUPT });
    assert.equal(await f.store.remaining("drop-1"), 0, "never full capacity"); assert.deepEqual(await f.store.ordersForDrop("drop-1"), []);
    await f.verify(phone(2));
    assert.equal(refusal(await f.hold(phone(2))), `backing_corrupt|${CORRUPT}`);
    await f.verify(phone(5));
    const p = await f.pay(pend.order, phone(5)); assert.equal(refusal(p), `backing_corrupt|${CORRUPT}`);
    assert.equal(f.gateway.attempts.length, 0);
    assert.equal(backing.read(), raw, "bytes byte-identical");
  };
  it("[#178 RD-06] an empty-object payload is corrupt, never empty capacity", async () => { await reopen("{}"); });
  it("[#178 RD-07] a wrong-shaped snapshot is corrupt, never partially read", async () => {
    await reopen('{"orders":"x"}');
    await reopen('{"orders":[],"events":{}}');
    await reopen("[]");
  });

  it("[#178 RD-08] a write failure on a lifecycle mutation refuses by name", async () => {
    const backing = new Faulty(); const a = await new Tab({ t: T0 }, backing).init(); const b = await new Tab({ t: T0 }, backing).init();
    await a.verify(phone(1)); assert.ok((await a.hold(phone(1))).ok);
    const prior = backing.peek();
    backing.writeThrows = true;
    await assert.rejects(a.store.endDrop("drop-1"), (e: unknown) => e instanceof StoreDegraded && e.code === "backing_unavailable" && e.message === UNAVAILABLE);
    assert.equal(backing.peek(), prior);
    assert.equal((await b.store.getDrop("drop-1"))!.endedAtMs, undefined);
    assert.equal((await a.store.getDrop("drop-1"))!.endedAtMs, undefined, "no instance reports an ended state that was never persisted");
    backing.writeThrows = false;
    await a.store.endDrop("drop-1");
    assert.ok((await b.store.getDrop("drop-1"))!.endedAtMs !== undefined);
  });

  it("[#178 RD-09] a lock rejection during gateway-event handling is retryable", async () => {
    const backing = new Faulty(); const t = await new Tab({ t: T0 }, backing).init();
    const { order, success } = await t.pending(phone(1));
    backing.lockRejects = true;
    assert.deepEqual(await t.svc.handleGatewayEvent(success), RETRYABLE);
    backing.lockRejects = false;
    const o = (await t.store.getOrder(order.id))!;
    assert.notEqual(o.status, "paid"); assert.equal(o.pickup, undefined);
  });
});
