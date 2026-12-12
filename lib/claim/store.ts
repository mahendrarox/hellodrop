/**
 * Issue #158 - the atomic store double. Every write goes through put()/recordException(), and put() enforces the
 * invariant itself (no paid without a gateway-confirmed event, no oversell, no invalid transition), whoever calls it.
 * The real store (Supabase) is GATED; this class is the interface it must satisfy.
 */
import type { Drop } from "../drops/drop";
import { offerFingerprint } from "../drops/gates";
import { MSG, capMessage, cutoffMs, hashPhone, normalizePhone, randomHex, randomPickupCode, hashToken, splitMoney, type ClaimTerms, type Money } from "./core";
import type { SharedBacking } from "./backing";

export type OrderStatus = "held" | "payment_pending" | "paid" | "expired" | "refunded" | "payment_exception" | "reconciliation";
export type PayState = "none" | "failed" | "requires_action" | "checking" | "exception";

export type TermsAcceptance = { actor: string; channel: string; ip: string; userAgent: string; at: string };
export type Order = {
  id: string;
  dropId: string;
  fingerprint: string;
  phoneE164: string;
  phoneHash: string;
  firstName: string;
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
  status: OrderStatus;
  payState: PayState;
  heldAtMs: number;
  holdExpiresAtMs: number;
  idempotencyKey: string;
  locationCity: string;
  claimAnyway: boolean;
  /** who started the claim: the typed, OTP-verified phone - never a link owner */
  actor: string;
  channel: string;
  linkTokenHash?: string;
  intentId?: string;
  terms?: TermsAcceptance;
  paidAtMs?: number;
  paymentRef?: string;
  /** the id of the gateway success event that paid this order; paid validation checks exactly this event */
  payingEventId?: string;
  money?: Money;
  /** the pickup code: only the hash and nonce are stored; the token is re-derived for the owner */
  pickup?: { tokenHash: string; nonce: string; code: string };
  refundedAtMs?: number;
  /** cumulative refunded cents against the paying payment; the order is refunded only when this reaches the total */
  refundedCents?: number;
  /** the refund events counted into refundedCents; restore re-derives the cumulative total from exactly these */
  refundEventIds?: string[];
  /** set when the saved state is contradicted by its event history: no QR, and units stay counted unless the refund completed */
  reconcile?: { reason: string; holdsUnits: boolean };
  dispute?: { open: boolean; payoutHold: boolean; atMs: number };
};

export type GatewayEvent = {
  id: string;
  type: "payment.succeeded" | "payment.refunded" | "payment.disputed";
  claimId: string;
  paymentRef: string;
  amountCents: number;
  currency: string;
  dropId: string;
  fingerprint: string;
  atMs: number;
};
export type ExceptionKind = "recovery" | "payment_mismatch" | "intent_mismatch" | "timeline" | "refund_required" | "out_of_order" | "oversell_detected" | "refund_unmatched";
export type ClaimException = { kind: ExceptionKind; claimId: string; dropId: string; paymentRef: string; eventId: string; detail: string; atMs: number };

export type StoreRefusalCode = "duplicate_key" | "duplicate_code" | "event" | "terms" | "forged_paid" | "sold_out" | "cap" | "transition" | "unknown_drop" | "quantity" | "price" | "binding" | "immutable" | "malformed" | "expired" | "duplicate_ref" | "ended" | "backing_unavailable" | "backing_corrupt";
export class StoreRefusal extends Error { constructor(public code: StoreRefusalCode, message: string) { super(message); } }
/**
 * The backing cannot be used safely (no cross-tab lock, or unreadable saved data). Every mutating transaction refuses with
 * this BEFORE anything is written, so the persisted bytes are never touched. Carries the exact customer notice.
 */
export type DegradedState = "backing_unavailable" | "backing_corrupt";
export const DEGRADED_NOTICE: Record<DegradedState, string> = { backing_unavailable: MSG.backingUnavailable, backing_corrupt: MSG.backingCorrupt };
export class StoreDegraded extends StoreRefusal { constructor(public state: DegradedState) { super(state, DEGRADED_NOTICE[state]); } }
/** A transient write failure: the caller reports it as retryable and the gateway redelivers. */
export class StoreFault extends Error { retryable = true; constructor() { super("store write failed"); } }

type DropRecord = { drop: Drop; terms: ClaimTerms; endedAtMs?: number; stoppedAtMs?: number; /** every approved offer version -> its unit price, so a historical order is judged against the terms it was held under */ versions: Map<string, number> };

const ALLOWED: Record<OrderStatus, readonly OrderStatus[]> = {
  held: ["held", "payment_pending", "paid", "expired", "payment_exception"],
  payment_pending: ["payment_pending", "held", "paid", "expired", "payment_exception"],
  paid: ["paid", "refunded"],
  expired: ["expired"],
  refunded: ["refunded"],
  reconciliation: ["reconciliation"],
  // a later, correct success event may still complete (or refund) a claim a mismatched event parked here
  payment_exception: ["payment_exception", "paid", "refunded"],
};

/**
 * What the in-browser preview persists. Drops and verified sessions are deliberately NOT part of it: Drop terms come
 * from the published Drop only, and nothing in browser storage can establish identity.
 */
export type StoreSnapshot = {
  orders: Order[];
  events: GatewayEvent[];
  exceptions: ClaimException[];
  links: Record<string, string>;
  secret: string;
  /** Drops whose claims were stopped (a detected oversell), so every instance sees the stop */
  stopped?: Record<string, number>;
  /** Drops that were ended: an ended Drop stays ended in every instance and across restore */
  ended?: Record<string, number>;
};
const HEX64 = /^[0-9a-f]{64}$/, HEX32 = /^[0-9a-f]{32}$/;
/** The shape snapshot() writes: orders and events arrays always; the other parts, when present, of their written type. */
const isSnapshotShape = (p: unknown): boolean => {
  if (!p || typeof p !== "object" || Array.isArray(p)) return false;
  const x = p as Record<string, unknown>;
  const obj = (v: unknown) => v === undefined || (!!v && typeof v === "object" && !Array.isArray(v));
  return Array.isArray(x.orders) && Array.isArray(x.events) && (x.exceptions === undefined || Array.isArray(x.exceptions)) && obj(x.links) && obj(x.stopped) && obj(x.ended) && (x.secret === undefined || typeof x.secret === "string");
};
const isInt = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n);
const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length < 300;

/**
 * The ONE gateway-event validator: live delivery, store writes and restore all call it. An event the store cannot
 * hold whole (no payment reference, no timestamp, no Drop, no fingerprint ...) is never recorded as evidence.
 */
export const validEvent = (e: unknown): e is GatewayEvent => {
  const x = e as GatewayEvent | null;
  return !!x && typeof x === "object" && isStr(x.id) && isStr(x.claimId) && isStr(x.paymentRef) && isStr(x.currency) && isStr(x.dropId) && isStr(x.fingerprint) && isInt(x.amountCents) && x.amountCents >= 0 && isInt(x.atMs) && (x.type === "payment.succeeded" || x.type === "payment.refunded" || x.type === "payment.disputed");
};
const checkEvent = (e: GatewayEvent | undefined): void => { if (e !== undefined && !validEvent(e)) throw new StoreRefusal("event", MSG.storeEvent); };

export type EventOutcomeName = "paid" | "duplicate" | "recovery_exception" | "payment_exception" | "refund_required" | "refunded" | "refund_unmatched" | "dispute_recorded" | "out_of_order" | "oversell_detected" | "refund_partial";
type State = { orders: Map<string, Order>; events: Map<string, GatewayEvent>; exceptions: ClaimException[]; stopped: Map<string, { stopped?: number; ended?: number }> };

export class MemoryClaimStore {
  private drops = new Map<string, DropRecord>();
  private orders = new Map<string, Order>();
  private events = new Map<string, GatewayEvent>();
  private exceptions: ClaimException[] = [];
  private verified = new Map<string, { phoneE164: string; firstName: string }>();
  private links = new Map<string, string>(); // phoneHash -> opaque token
  private faults = 0;
  /** per-store random secret the pickup token is derived from; never a constant, never shared between runtimes */
  private secret = randomHex(16);
  private lastRaw: string | null | undefined = null;
  /** the shared backing held bytes (or a read failed) that could not be restored: claiming is paused, the bytes are never overwritten */
  private corrupt = false;
  /** how many records the last restore() refused */
  lastRestoreDropped = 0;
  /** how many records the last restore() parked in a reconciliation state instead of accepting */
  lastRestoreReconciled = 0;
  constructor(private now: () => number, private backing?: SharedBacking) { if (backing) this.refresh(); }
  /** The pickup token for an order's nonce. Only the owner view re-derives it; the order stores the hash and nonce. */
  tokenFor(nonce: string): string { return hashToken(`${this.secret}:${nonce}`).slice(0, 40); }

  /** Fault injection: the next n writes fail with a retryable StoreFault and persist nothing. */
  failNextWrites(n: number): void { this.faults = n; }
  private maybeFail(): void { if (this.faults > 0) { this.faults -= 1; throw new StoreFault(); } }

  /* ----- the transaction: lock, fresh read, decide, write, persist - one operation ----- */
  /** Re-reads the shared backing when another instance has written since this one last looked. */
  private refresh(): void {
    if (!this.backing) return;
    let raw: string | null;
    try { raw = this.backing.read(); } catch { this.corrupt = true; this.lastRaw = undefined; return; } // an unreadable backing is never read as empty
    if (raw === this.lastRaw) return;
    this.lastRaw = raw;
    this.corrupt = false;
    if (raw === null) return;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!isSnapshotShape(parsed)) throw new Error("not a snapshot"); // a payload our writer never produces is corrupt, never empty capacity
      this.restore(parsed);
    } catch { this.corrupt = true; }
  }
  /** The named degraded state of the backing right now, or null when it is safe to claim. Never writes. */
  async degraded(): Promise<{ state: DegradedState; notice: string } | null> {
    let s = this.degradedNow();
    if (!s && this.backing) {
      // probe the primitives the transactions need: the lock request, and (when bytes exist) writing the very same bytes back - never changes state
      try { await this.locked(() => { this.refresh(); if (this.corrupt) throw new StoreDegraded("backing_corrupt"); if (typeof this.lastRaw === "string") { try { this.backing!.write(this.lastRaw); } catch { throw new StoreDegraded("backing_unavailable"); } } }); }
      catch (e) { s = e instanceof StoreDegraded ? e.state : "backing_unavailable"; }
    }
    return s ? { state: s, notice: DEGRADED_NOTICE[s] } : null;
  }
  private degradedNow(): DegradedState | null {
    if (!this.backing) return null;
    this.refresh();
    try { if (this.backing.unavailable?.()) return "backing_unavailable"; } catch { return "backing_unavailable"; }
    return this.corrupt ? "backing_corrupt" : null;
  }
  private capture(): State { return { orders: structuredClone(this.orders), events: structuredClone(this.events), exceptions: structuredClone(this.exceptions), stopped: new Map([...this.drops].map(([k, v]) => [k, { stopped: v.stoppedAtMs, ended: v.endedAtMs }])) }; }
  private rollback(s: State): void { this.orders = s.orders; this.events = s.events; this.exceptions = s.exceptions; for (const [k, v] of s.stopped) { const r = this.drops.get(k); if (r) { r.stoppedAtMs = v.stopped; r.endedAtMs = v.ended; } } }
  private run<T>(fn: () => T): T {
    const before = this.capture();
    try {
      const r = fn();
      if (this.backing) {
        const raw = JSON.stringify(this.snapshot());
        try { this.backing.write(raw); } catch { throw new StoreDegraded("backing_unavailable"); } // a write that throws (quota) persisted nothing: refuse by name
        this.lastRaw = raw;
      }
      return r;
    } catch (e) { this.rollback(before); throw e; }
  }
  /** Every decision is made inside this: under the cross-instance lock (when shared), on a fresh read, all-or-nothing. */
  private tx<T>(fn: () => T): Promise<T> {
    if (!this.backing) { try { return Promise.resolve(this.run(fn)); } catch (e) { return Promise.reject(e); } }
    const un = this.degradedNow();
    if (un) return Promise.reject(new StoreDegraded(un)); // refuse before the lock and before any write
    return this.locked(() => { this.refresh(); if (this.corrupt) throw new StoreDegraded("backing_corrupt"); return this.run(fn); });
  }
  /** The shared lock around fn. A lock request that rejects (or throws) is the named degraded state; an error fn itself throws passes through unchanged. */
  private locked<T>(fn: () => T): Promise<T> {
    let inner: { e: unknown } | undefined;
    let p: Promise<T>;
    try { p = this.backing!.lock(() => { try { return fn(); } catch (e) { inner = { e }; throw e; } }); }
    catch { return Promise.reject(new StoreDegraded("backing_unavailable")); }
    return p.catch((e) => { void e; throw inner ? inner.e : new StoreDegraded("backing_unavailable"); });
  }
  private rd<T>(fn: () => T): T { this.refresh(); return fn(); }

  /* ----- drops ----- */
  /** Registers a Drop once. Registering an already-registered Drop is ignored: its cap and terms can never be raised this way. */
  async registerDrop(drop: Drop, terms: ClaimTerms): Promise<void> {
    if (this.drops.has(drop.id)) return;
    this.drops.set(drop.id, { drop: { ...drop }, terms: { ...terms, zips: [...terms.zips] }, versions: new Map([[offerFingerprint(drop), drop.priceCents]]) });
    this.lastRaw = null; // records of a Drop that was not registered yet could not be loaded before: read them again
    this.refresh();
  }
  /**
   * The publish-side path for an offer change (Marshall's republish), never called by the customer page. The cap
   * cannot drop below the units already paid or held; holds and paid orders keep the offer version they were made under.
   */
  async amendOffer(drop: Drop): Promise<void> {
    return this.tx(() => {
      const r = this.drops.get(drop.id); if (!r) throw new StoreRefusal("unknown_drop", "Cannot save: unknown Drop.");
      if (drop.maxQty < this.units(drop.id, new Set())) throw new StoreRefusal("sold_out", MSG.storeSoldOut);
      r.drop = { ...drop };
      r.versions.set(offerFingerprint(drop), drop.priceCents);
    });
  }
  async getDrop(id: string): Promise<DropRecord | undefined> { return this.rd(() => this.drops.get(id)); }
  /** Ending a Drop is a store transaction like any other: serialized, persisted, and seen by every instance. */
  async endDrop(id: string): Promise<void> { return this.tx(() => { const r = this.drops.get(id); if (!r) throw new StoreRefusal("unknown_drop", "Unknown Drop"); this.maybeFail(); r.endedAtMs ??= this.now(); }); }

  /** UC-409: a detected oversell stops further claims instead of hiding. */
  async stopClaims(id: string): Promise<void> { return this.tx(() => { const r = this.drops.get(id); if (r) r.stoppedAtMs = this.now(); }); }

  /* ----- counting (live = paid, or held/pending and not yet expired) ----- */
  private sold(o: Order): boolean { return o.status === "paid" || (o.status === "reconciliation" && o.reconcile?.holdsUnits === true); }
  private isLive(o: Order, at = this.now()): boolean { return this.sold(o) || ((o.status === "held" || o.status === "payment_pending") && at < o.holdExpiresAtMs); }
  private units(dropId: string, except: Set<string>, phoneHash?: string): number {
    let n = 0;
    for (const o of this.orders.values()) if (o.dropId === dropId && !except.has(o.id) && this.isLive(o) && (!phoneHash || o.phoneHash === phoneHash)) n += o.quantity;
    return n;
  }
  /** Units still available. Reads the same records a hold decrements, so every place that shows a count agrees. */
  async remaining(dropId: string): Promise<number> {
    return this.rd(() => { const r = this.drops.get(dropId); if (!r || this.degradedNow()) return 0; return Math.max(0, r.drop.maxQty - this.units(dropId, new Set())); });
  }
  async unitsHeldBy(dropId: string, phoneHash: string, includeLiveHolds: boolean): Promise<number> {
    return this.rd(() => { let n = 0; for (const o of this.orders.values()) if (o.dropId === dropId && o.phoneHash === phoneHash && (this.sold(o) || (includeLiveHolds && this.isLive(o)))) n += o.quantity; return n; });
  }

  /* ----- orders ----- */
  async getOrder(id: string): Promise<Order | undefined> { return this.rd(() => { const o = this.orders.get(id); return o && structuredClone(o); }); }
  async orderByKey(key: string): Promise<Order | undefined> { return this.rd(() => { for (const o of this.orders.values()) if (o.idempotencyKey === key) return structuredClone(o); return undefined; }); }
  async ordersForDrop(dropId: string): Promise<Order[]> { return this.rd(() => [...this.orders.values()].filter((o) => o.dropId === dropId).map((o) => structuredClone(o))); }
  async ordersForPhone(phoneHash: string): Promise<Order[]> { return this.rd(() => [...this.orders.values()].filter((o) => o.phoneHash === phoneHash).map((o) => structuredClone(o))); }
  async liveHoldOf(dropId: string, phoneHash: string): Promise<Order | undefined> {
    return this.rd(() => { for (const o of this.orders.values()) if (o.dropId === dropId && o.phoneHash === phoneHash && (o.status === "held" || o.status === "payment_pending") && this.isLive(o)) return structuredClone(o); return undefined; });
  }
  async tokenHashTaken(hash: string): Promise<boolean> { return this.rd(() => { for (const o of this.orders.values()) if (o.pickup?.tokenHash === hash) return true; return false; }); }
  async codeTaken(code: string): Promise<boolean> { return this.rd(() => { for (const o of this.orders.values()) if (o.pickup?.code === code) return true; return false; }); }

  /**
   * Checks every invariant for one order write against the store's own records. `put` and `restore` both call this,
   * so a stored record, a new record and a record loaded from browser storage are held to one standard.
   */
  private validate(next: Order, prev: Order | undefined, o: { event?: GatewayEvent; replaces?: string; restoring?: boolean }): void {
    const bad: (c: StoreRefusalCode, m: string) => never = (c, m) => { throw new StoreRefusal(c, m); };
    if (!next || typeof next !== "object" || !isStr(next.id) || !isStr(next.dropId)) bad("malformed", MSG.storeMalformed);
    const rec = this.drops.get(next.dropId);
    if (!rec) return bad("unknown_drop", "Cannot save: unknown Drop.");
    if (o.replaces) { // a replaced hold must be this customer's own live hold on this Drop
      const old = this.orders.get(o.replaces);
      if (!old || old.phoneHash !== next.phoneHash || old.dropId !== next.dropId || old.id === next.id) bad("binding", MSG.storeBinding);
    }
    if (next.terms !== undefined) {
      const t = next.terms as Record<string, unknown>;
      if (!t || typeof t !== "object" || !isStr(t.actor) || !isStr(t.channel) || !isStr(t.ip) || !isStr(t.userAgent) || !isStr(t.at) || Number.isNaN(Date.parse(t.at as string)) || t.actor !== next.phoneE164) bad("terms", MSG.storeTerms);
    }
    if (!next.pickup && next.status !== "paid" && (next.payingEventId !== undefined && !isStr(next.payingEventId))) bad("malformed", MSG.storeMalformed);
    if (!(next.status in ALLOWED) || !isInt(next.heldAtMs) || !isInt(next.holdExpiresAtMs) || !isStr(next.firstName) || !isStr(next.idempotencyKey) || !isStr(next.phoneE164) || !isStr(next.phoneHash) || !isStr(next.fingerprint)) bad("malformed", MSG.storeMalformed);
    if (!isInt(next.quantity) || next.quantity < 1) bad("quantity", MSG.storeQuantity);
    if (!isInt(next.unitPriceCents) || !isInt(next.totalCents) || next.unitPriceCents < 0) bad("price", MSG.storePrice);
    if (next.totalCents !== next.unitPriceCents * next.quantity) bad("price", MSG.storePrice);
    if (!o.restoring) {
      // a new claim binds the CURRENT approved offer; the order then carries that version (fingerprint + price) for good
      if (!prev && next.unitPriceCents !== rec.drop.priceCents) bad("price", MSG.storePrice);
      if (!prev && next.fingerprint !== offerFingerprint(rec.drop)) bad("binding", MSG.storeBinding);
      // an ended Drop takes no new hold, no new payment and no new paid transition - decided here, inside the same atomic write
      if (rec.endedAtMs !== undefined && (!prev || (next.status === "payment_pending" && prev.status !== "payment_pending") || (next.status === "paid" && prev.status !== "paid"))) bad("ended", MSG.ended);
      if (next.holdExpiresAtMs <= next.heldAtMs) bad("malformed", MSG.storeMalformed);
    } else {
      // a historical order is judged against the offer version it was made under, never the current fingerprint
      const known = rec.versions.get(next.fingerprint);
      if (known !== undefined && known !== next.unitPriceCents) bad("price", MSG.storePrice);
    }
    if (prev && next.unitPriceCents !== prev.unitPriceCents) bad(prev.status === "paid" || prev.pickup ? "immutable" : "price", prev.status === "paid" || prev.pickup ? MSG.storeImmutable : MSG.storePrice);
    if (prev && next.fingerprint !== prev.fingerprint) bad("binding", MSG.storeBinding);
    if (normalizePhone(next.phoneE164) !== next.phoneE164 || hashPhone(next.phoneE164) !== next.phoneHash || next.actor !== next.phoneE164) bad("binding", MSG.storeBinding);
    if (prev && (prev.phoneHash !== next.phoneHash || prev.dropId !== next.dropId)) bad("binding", MSG.storeBinding);
    if (prev && (prev.status === "paid" || prev.pickup) && next.quantity !== prev.quantity) bad("immutable", MSG.storeImmutable);
    if (prev && !ALLOWED[prev.status].includes(next.status)) bad("transition", MSG.storeTransition);
    if (!prev && !o.restoring && next.status !== "held") bad("transition", MSG.storeTransition);
    if (next.status === "reconciliation" && (next.pickup || !next.reconcile || !isStr(next.reconcile.reason) || typeof next.reconcile.holdsUnits !== "boolean")) bad("forged_paid", MSG.storeForged);
    // an order that is paid, or that carries a pickup code, needs a gateway-confirmed success event for this very claim
    if (next.status === "paid" || next.pickup) {
      // the paying event is the one this order records - never whichever success event happens to be stored first
      const pid = next.payingEventId;
      const ev = !isStr(pid) ? undefined : o.event?.id === pid ? o.event : this.events.get(pid);
      const pk = next.pickup;
      const shaped = next.status === "paid" || next.status === "refunded";
      if (!shaped || !ev || ev.type !== "payment.succeeded" || !isStr(ev.paymentRef) || ev.id !== next.payingEventId || ev.claimId !== next.id || ev.amountCents !== next.totalCents || ev.currency !== "usd" || ev.dropId !== next.dropId || ev.fingerprint !== next.fingerprint) bad("forged_paid", MSG.storeForged);
      if (!next.terms || !pk || !HEX64.test(pk.tokenHash) || !HEX32.test(pk.nonce) || !/^[A-Z0-9]{6}$/.test(pk.code)) bad("forged_paid", MSG.storeForged);
      if (!next.money || next.money.grossCents !== next.totalCents || JSON.stringify(next.money) !== JSON.stringify(splitMoney(next.totalCents))) bad("forged_paid", MSG.storeForged);
      if (next.paymentRef !== ev.paymentRef) bad("forged_paid", MSG.storeForged);
      // the success must be for the payment intent recorded against this reservation
      if (next.intentId !== ev.paymentRef) bad("forged_paid", MSG.storeForged);
      if (prev?.payingEventId !== undefined && prev.payingEventId !== next.payingEventId) bad("immutable", MSG.storeImmutable);
      // a pickup code and token belong to exactly one order, and one payment reference funds exactly one order
      for (const x of this.orders.values()) {
        if (x.id === next.id) continue;
        if (x.pickup && (x.pickup.code === pk.code || x.pickup.tokenHash === pk.tokenHash)) bad("duplicate_code", MSG.storeCode);
        if (x.paymentRef === next.paymentRef && (x.status === "paid" || x.status === "refunded" || x.status === "reconciliation" || x.pickup)) bad("duplicate_ref", MSG.storeRefOwned);
      }
      if (!o.restoring) {
        // the final paid transition rechecks authoritative time, hold validity and cutoff inside the atomic write
        const t = this.now();
        if (prev?.status !== "paid" && next.status === "paid" && (t >= next.holdExpiresAtMs || t >= cutoffMs(rec.drop) || t < next.heldAtMs || ev.atMs < next.heldAtMs)) bad("expired", MSG.storeExpired);
        const rc = next.refundedCents ?? 0;
        if (!isInt(rc) || rc < 0 || rc > next.totalCents || (next.status === "paid" && rc >= next.totalCents) || (next.status === "refunded" && rc !== next.totalCents)) bad("malformed", MSG.storeMalformed);
      }
    }
    if (prev?.pickup && (!next.pickup || next.pickup.tokenHash !== prev.pickup.tokenHash)) bad("transition", MSG.storeTransition);
    if (!prev) for (const x of this.orders.values()) if (x.idempotencyKey === next.idempotencyKey) bad("duplicate_key", MSG.storeKey);
    // oversell and cap: paid + live-held units never exceed either, counting this order at its new state (a replaced hold is not counted)
    const replaced = o.replaces ? this.orders.get(o.replaces) : undefined;
    const except = new Set([next.id, ...(replaced && (replaced.status === "held" || replaced.status === "payment_pending") ? [replaced.id] : [])]);
    // a paid order restored from history is never erased by a smaller current capacity; the aggregate is checked separately
    if (this.isLive(next) && !(o.restoring && this.sold(next))) {
      if (this.units(next.dropId, except) + next.quantity > rec.drop.maxQty) bad("sold_out", MSG.storeSoldOut);
      if (this.units(next.dropId, except, next.phoneHash) + next.quantity > rec.terms.perCustomerCap) bad("cap", capMessage(rec.terms.perCustomerCap));
    }
  }

  /** The synchronous core of the one order write: validates against the store's own records, then persists everything or nothing. */
  private putTx(order: Order, opts: { event?: GatewayEvent; replaces?: string; exception?: ClaimException } = {}): void {
    const next = structuredClone(order);
    checkEvent(opts.event);
    if (opts.event) { const had = this.events.get(opts.event.id); if (had && JSON.stringify(had) !== JSON.stringify(opts.event)) throw new StoreRefusal("event", MSG.storeEvent); }
    this.validate(next, this.orders.get(next?.id), opts);
    this.maybeFail();
    if (opts.replaces) {
      const old = this.orders.get(opts.replaces);
      if (old && ALLOWED[old.status].includes("expired")) this.orders.set(old.id, { ...old, status: "expired", holdExpiresAtMs: Math.min(old.holdExpiresAtMs, this.now()) });
    }
    if (opts.event) this.events.set(opts.event.id, structuredClone(opts.event));
    if (opts.exception) this.exceptions.push({ ...opts.exception });
    this.orders.set(next.id, next);
  }
  /** The one order write. Validates, then persists the order, any replaced hold, and any gateway event as ONE operation. */
  async put(order: Order, opts: { event?: GatewayEvent; replaces?: string; exception?: ClaimException } = {}): Promise<void> { return this.tx(() => this.putTx(order, opts)); }

  private sweepTx(): string[] {
    const done: string[] = [];
    for (const o of this.orders.values()) if ((o.status === "held" || o.status === "payment_pending") && this.now() >= o.holdExpiresAtMs) { o.status = "expired"; done.push(o.id); }
    return done;
  }
  /** Moves every unpaid hold whose time has run out to expired, so its units are visibly released. */
  async sweepExpired(): Promise<string[]> { if (this.degradedNow()) return []; try { return await this.tx(() => this.sweepTx()); } catch (e) { if (e instanceof StoreDegraded) return []; throw e; } }

  /* ----- events and exceptions ----- */
  async hasEvent(id: string): Promise<boolean> { return this.rd(() => this.events.has(id)); }
  async eventsFor(claimId: string): Promise<GatewayEvent[]> { return this.rd(() => [...this.events.values()].filter((e) => e.claimId === claimId)); }
  /** Records an event that changes no order (an unmatched or out-of-order one) so redelivery is recognised. */
  async recordEventOnly(event: GatewayEvent): Promise<void> { return this.tx(() => { checkEvent(event); this.maybeFail(); this.events.set(event.id, structuredClone(event)); }); }
  async recordException(ex: ClaimException, event?: GatewayEvent): Promise<void> {
    return this.tx(() => {
      checkEvent(event);
      this.maybeFail();
      this.exceptions.push({ ...ex });
      if (event) this.events.set(event.id, structuredClone(event));
    });
  }
  async listExceptions(): Promise<ClaimException[]> { return this.rd(() => this.exceptions.map((e) => ({ ...e }))); }

  /* ----- the payment transaction ----- */
  private exc(kind: ExceptionKind, ev: GatewayEvent, detail: string): ClaimException { return { kind, claimId: String(ev?.claimId ?? ""), dropId: String(ev?.dropId ?? ""), paymentRef: String(ev?.paymentRef ?? ""), eventId: String(ev?.id ?? ""), detail, atMs: this.now() }; }
  /** Refund events that belong to this payment: same claim, reference, currency, Drop and offer fingerprint, accumulated up to the total. */
  private matchedRefunds(o: Order, paymentRef: string): { ids: string[]; cents: number } {
    const evs = [...this.events.values()].filter((e) => e.type === "payment.refunded" && e.claimId === o.id && e.paymentRef === paymentRef && e.currency === "usd" && e.dropId === o.dropId && e.fingerprint === o.fingerprint && e.amountCents > 0).sort((a, b) => a.atMs - b.atMs || (a.id < b.id ? -1 : 1));
    let cents = 0; const ids: string[] = [];
    for (const e of evs) if (cents + e.amountCents <= o.totalCents) { cents += e.amountCents; ids.push(e.id); }
    return { ids, cents };
  }
  /** A success that cannot be accepted yet: the order is held in a named exception state, no QR, and the event is recorded. */
  private parkSuccess(order: Order, ev: GatewayEvent, kind: ExceptionKind, detail: string, outcome: EventOutcomeName): EventOutcomeName {
    const status: OrderStatus = order.status === "held" || order.status === "payment_pending" ? "payment_exception" : order.status;
    this.putTx({ ...order, status, payState: "exception" }, { event: ev, exception: this.exc(kind, ev, detail) });
    return outcome;
  }
  /** A success event for an unpaid claim. Every check is made here, on the freshly read order, inside the transaction. */
  private success(order: Order, ev: GatewayEvent): EventOutcomeName {
    const now = this.now();
    if (order.status === "paid" || order.status === "refunded") { // a second success is a second charge: one order stays, the extra payment is refund-required
      this.exceptions.push(this.exc("refund_required", ev, `second payment ${ev.paymentRef} (event ${ev.id}) for a claim already paid by ${order.paymentRef}`)); this.events.set(ev.id, structuredClone(ev));
      return "refund_required";
    }
    if (order.status === "reconciliation") { this.exceptions.push(this.exc("recovery", ev, "claim is awaiting reconciliation")); this.events.set(ev.id, structuredClone(ev)); return "payment_exception"; }
    // one payment reference funds at most one order
    for (const x of this.orders.values()) if (x.id !== order.id && x.paymentRef === ev.paymentRef && (x.status === "paid" || x.status === "refunded" || x.status === "reconciliation")) return this.parkSuccess(order, ev, "refund_required", `payment ${ev.paymentRef} already funds claim ${x.id}; this claim is not paid`, "refund_required");
    const rec = this.drops.get(order.dropId);
    if (!order.terms) return this.parkSuccess(order, ev, "payment_mismatch", "success event for a hold with no payment intent or terms acceptance", "payment_exception"); // no payment was ever started for this hold
    if (order.status === "expired" || now >= order.holdExpiresAtMs || (rec && now >= cutoffMs(rec.drop))) return this.parkSuccess(order, ev, "refund_required", order.status === "expired" || now >= order.holdExpiresAtMs ? "payment arrived after the hold expired" : "payment arrived after the claim cutoff", "refund_required");
    if (!order.intentId) return this.parkSuccess(order, ev, "intent_mismatch", `success ${ev.paymentRef} arrived before the payment intent was recorded; held for reconciliation`, "payment_exception");
    if (order.intentId !== ev.paymentRef) return this.parkSuccess(order, ev, "intent_mismatch", `payment ${ev.paymentRef} is not the payment intent recorded for this claim (${order.intentId})`, "payment_exception");
    if (ev.amountCents !== order.totalCents || ev.currency !== "usd" || ev.dropId !== order.dropId || ev.fingerprint !== order.fingerprint) return this.parkSuccess(order, ev, "payment_mismatch", `amount/currency/drop mismatch (${ev.amountCents} ${ev.currency} vs ${order.totalCents} usd)`, "payment_exception");
    if (ev.atMs < order.heldAtMs || now < order.heldAtMs) return this.parkSuccess(order, ev, "timeline", "payment is timestamped before the hold was created", "payment_exception");
    let nonce = randomHex(16), token = this.tokenFor(nonce), code = randomPickupCode();
    const taken = () => [...this.orders.values()].some((x) => x.pickup?.tokenHash === hashToken(token) || x.pickup?.code === code);
    for (let n = 0; n < 5 && taken(); n++) { nonce = randomHex(16); token = this.tokenFor(nonce); code = randomPickupCode(); }
    const refunds = this.matchedRefunds(order, ev.paymentRef); // refunds delivered before this success are reconciled by identity and amount
    const paid: Order = { ...order, status: "paid", payState: "none", paidAtMs: now, paymentRef: ev.paymentRef, payingEventId: ev.id, money: splitMoney(order.totalCents), pickup: { tokenHash: hashToken(token), nonce, code }, refundedCents: 0, refundEventIds: [] };
    try {
      this.putTx(paid, { event: ev });
      if (refunds.cents > 0) this.putTx(refunds.cents >= order.totalCents ? { ...paid, status: "refunded", refundedAtMs: now, refundedCents: refunds.cents, refundEventIds: refunds.ids } : { ...paid, refundedCents: refunds.cents, refundEventIds: refunds.ids });
    } catch (e) {
      if (!(e instanceof StoreRefusal)) throw e;
      if (e.code === "sold_out" || e.code === "cap") {
        if (order.status === "payment_exception") return this.parkSuccess(order, ev, "refund_required", "payment arrived after its units were released and sold", "refund_required"); // the units this claim lost were sold on: the late payment is refund-required, no QR
        if (rec) rec.stoppedAtMs = now; // UC-409: oversell is never hidden - claims stop and an exception is raised
        this.exceptions.push(this.exc("oversell_detected", ev, "paid units would exceed the cap")); this.events.set(ev.id, structuredClone(ev));
        return "oversell_detected";
      }
      if (e.code === "expired") return this.parkSuccess(order, ev, "refund_required", "the hold ran out before the payment was recorded", "refund_required");
      return this.parkSuccess(order, ev, "refund_required", `store refused: ${e.message}`, "refund_required");
    }
    return refunds.cents >= order.totalCents ? "refunded" : "paid";
  }
  private refundOrDispute(order: Order, ev: GatewayEvent): EventOutcomeName {
    const now = this.now();
    const unmatched = (detail: string): EventOutcomeName => { this.exceptions.push(this.exc("refund_unmatched", ev, detail)); this.events.set(ev.id, structuredClone(ev)); return "refund_unmatched"; };
    const known = [...this.events.values()].some((e) => e.type === "payment.succeeded" && e.claimId === order.id && e.paymentRef === ev.paymentRef);
    const parked = this.exceptions.some((x) => x.claimId === order.id && x.paymentRef === ev.paymentRef);
    const sameOffer = ev.currency === "usd" && ev.dropId === order.dropId && ev.fingerprint === order.fingerprint;
    if (order.status !== "paid") {
      if (order.status === "held" || order.status === "payment_pending" || order.status === "payment_exception" || order.status === "expired") {
        // a refund before its payment is parked by identity and amount; the later valid success reconciles it
        if (ev.type === "payment.refunded" && sameOffer && !known && !parked && ev.amountCents > 0 && ev.amountCents <= order.totalCents) { this.exceptions.push(this.exc("out_of_order", ev, `${ev.type} before a recorded payment`)); this.events.set(ev.id, structuredClone(ev)); return "out_of_order"; }
        if (ev.type === "payment.disputed" && !known && !parked) { this.exceptions.push(this.exc("out_of_order", ev, `${ev.type} before a recorded payment`)); this.events.set(ev.id, structuredClone(ev)); return "out_of_order"; }
      }
      return unmatched(`${ev.type} for ${ev.paymentRef} (${ev.amountCents} ${ev.currency}) does not match the payment of this order${order.paymentRef ? ` (${order.paymentRef}, ${order.totalCents} usd)` : ""}; recorded against ${parked || known ? "its exception" : "a new exception"}`);
    }
    // a refund or dispute applies only when reference, amount, currency, Drop and offer fingerprint all match the paying event
    const identity = order.paymentRef === ev.paymentRef && sameOffer;
    const detail = `${ev.type} for ${ev.paymentRef} (${ev.amountCents} ${ev.currency}, drop ${ev.dropId}) does not match the payment of this order (${order.paymentRef}, ${order.totalCents} usd, drop ${order.dropId})`;
    if (ev.type === "payment.disputed") {
      if (!identity || ev.amountCents !== order.totalCents) return unmatched(detail);
      this.putTx({ ...order, dispute: { open: true, payoutHold: true, atMs: now } }, { event: ev });
      return "dispute_recorded";
    }
    const done = order.refundedCents ?? 0;
    if (!identity || ev.amountCents < 1 || done + ev.amountCents > order.totalCents) return unmatched(detail);
    const total = done + ev.amountCents;
    if (total >= order.totalCents) { this.putTx({ ...order, status: "refunded", refundedAtMs: now, refundedCents: total, refundEventIds: [...(order.refundEventIds ?? []), ev.id] }, { event: ev }); return "refunded"; }
    this.putTx({ ...order, refundedCents: total, refundEventIds: [...(order.refundEventIds ?? []), ev.id] }, { event: ev });
    return "refund_partial";
  }
  /**
   * The ONE entry point for a gateway event. Event identity is validated, deduplicated, matched and applied inside a
   * single transaction (serialized by the store lock), so any delivery order converges to one consistent final state
   * and an identical redelivery is a genuine no-op.
   */
  async applyEvent(ev: GatewayEvent): Promise<EventOutcomeName> {
    return this.tx(() => {
      if (!validEvent(ev)) { this.maybeFail(); this.exceptions.push(this.exc("recovery", ev, `payment event is incomplete or has no payment reference`)); return "recovery_exception"; }
      const had = this.events.get(ev.id);
      if (had) { if (JSON.stringify(had) === JSON.stringify(ev)) return "duplicate"; this.maybeFail(); this.exceptions.push(this.exc("recovery", ev, "event id reused with different content")); return "recovery_exception"; }
      this.maybeFail();
      this.sweepTx();
      const order = this.orders.get(ev.claimId);
      if (!order) { this.exceptions.push(this.exc("recovery", ev, "no claim record for this payment")); this.events.set(ev.id, structuredClone(ev)); return "recovery_exception"; }
      return ev.type === "payment.succeeded" ? this.success(order, ev) : this.refundOrDispute(order, ev);
    });
  }
  /**
   * Records what the gateway answered for a payment attempt, against the order as it stands NOW (a webhook may have
   * landed first). A success event parked because it arrived before its intent is reconciled here, in the same operation.
   */
  async recordIntentResult(orderId: string, r: { kind: "declined" } | { kind: "outage" } | { kind: "requires_action" | "checking"; intentId: string }): Promise<Order | undefined> {
    return this.tx(() => {
      const o = this.orders.get(orderId); if (!o) return undefined;
      if (o.status === "paid" || o.status === "refunded" || o.status === "reconciliation" || o.status === "expired") return structuredClone(o);
      this.maybeFail();
      if (this.now() >= o.holdExpiresAtMs) { // the hold ran out in flight: no charge is revived, but the intent is recorded so a later success is matched (and is refund-required)
        this.sweepTx();
        if ("intentId" in r && r.intentId && !o.intentId) { const x = this.orders.get(orderId)!; this.putTx({ ...x, intentId: r.intentId }); }
        return structuredClone(this.orders.get(orderId));
      }
      if (r.kind === "declined") { if (o.status !== "payment_exception") this.putTx({ ...o, status: "held", payState: "failed" }); return structuredClone(this.orders.get(orderId)); }
      if (r.kind === "outage") { if (o.status === "payment_pending") this.putTx({ ...o, status: "held" }); return structuredClone(this.orders.get(orderId)); }
      const intentId = o.intentId || r.intentId || undefined; // the recorded intent is immutable
      const status: OrderStatus = o.status === "payment_exception" ? "payment_exception" : "payment_pending";
      this.putTx({ ...o, status, intentId, payState: o.status === "payment_exception" ? "exception" : r.kind });
      const parked = [...this.events.values()].find((e) => e.type === "payment.succeeded" && e.claimId === orderId && e.paymentRef === intentId);
      const now = this.orders.get(orderId)!;
      if (parked && now.status === "payment_exception") this.success(now, parked);
      return structuredClone(this.orders.get(orderId));
    });
  }

  /* ----- identity ----- */
  async markVerified(phoneHash: string, v: { phoneE164: string; firstName: string }): Promise<void> { this.verified.set(phoneHash, { ...v }); }
  async getVerified(phoneHash: string) { const v = this.verified.get(phoneHash); return v && { ...v }; }
  async linkTokenFor(phoneHash: string, make: () => string): Promise<string> { return this.tx(() => { let t = this.links.get(phoneHash); if (!t) { t = make(); this.links.set(phoneHash, t); } return t; }); }
  async phoneHashForToken(token: string): Promise<string | undefined> { return this.rd(() => { for (const [h, t] of this.links) if (t === token) return h; return undefined; }); }

  /* ----- persistence for the in-browser preview ----- */
  snapshot(): StoreSnapshot {
    const stopped: Record<string, number> = {};
    for (const [id, r] of this.drops) if (r.stoppedAtMs !== undefined) stopped[id] = r.stoppedAtMs;
    const ended: Record<string, number> = {};
    for (const [id, r] of this.drops) if (r.endedAtMs !== undefined) ended[id] = r.endedAtMs;
    return structuredClone({ orders: [...this.orders.values()], events: [...this.events.values()], exceptions: this.exceptions, links: Object.fromEntries(this.links), secret: this.secret, stopped, ended });
  }
  /**
   * Loading is a write path: every event runs through the one event validator and every order through the same
   * validation as put(). Saved status must be supported by the WHOLE event lifecycle: an order contradicted by its
   * history lands in a named reconciliation state (no QR; units stay counted unless a refund completed) instead of
   * being accepted or silently dropped. Verified identities and Drop terms are never restored.
   */
  restore(s: unknown): void {
    this.lastRestoreDropped = 0; this.lastRestoreReconciled = 0;
    const src = (s && typeof s === "object" ? s : {}) as Partial<StoreSnapshot>;
    const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
    const events = new Map<string, GatewayEvent>();
    for (const e of list<GatewayEvent>(src.events)) { if (validEvent(e)) events.set(e.id, { ...e }); else this.lastRestoreDropped++; }
    const orders = new Map<string, Order>();
    this.events = events; this.orders = orders;
    const incoming = list<Order>(src.orders).filter((o) => o && typeof o === "object");
    const rank = (o: Order) => (o.status === "paid" || o.status === "refunded" || o.status === "reconciliation" ? 0 : 1);
    incoming.sort((a, b) => rank(a) - rank(b) || (isInt(a.heldAtMs) && isInt(b.heldAtMs) ? a.heldAtMs - b.heldAtMs : 0));
    for (const o of incoming) {
      try {
        const copy = structuredClone(o);
        if (orders.has(copy.id)) throw new StoreRefusal("malformed", MSG.storeMalformed);
        this.validate(copy, undefined, { restoring: true });
        orders.set(copy.id, this.reconcileSaved(copy));
      } catch { this.lastRestoreDropped++; }
    }
    this.exceptions = list<ClaimException>(src.exceptions).filter((x) => x && isStr(x.claimId) && isStr(x.kind) && isStr(x.eventId) && isInt(x.atMs)).map((x) => ({ ...x }));
    this.links = new Map();
    for (const [h, t] of Object.entries((src.links && typeof src.links === "object" ? src.links : {}) as Record<string, unknown>)) if (HEX64.test(h) && typeof t === "string" && HEX32.test(t)) this.links.set(h, t);
    if (typeof src.secret === "string" && HEX32.test(src.secret)) this.secret = src.secret;
    for (const [id, r] of this.drops) {
      const en = (src.ended as Record<string, unknown> | undefined)?.[id];
      if (isInt(en)) r.endedAtMs = en;
      const st = (src.stopped as Record<string, unknown> | undefined)?.[id];
      if (isInt(st)) r.stoppedAtMs = st;
      // aggregate inventory is checked against current capacity separately: paid orders are never erased, an excess stops claims
      if (this.units(id, new Set()) > r.drop.maxQty) {
        r.stoppedAtMs ??= this.now();
        if (!this.exceptions.some((x) => x.kind === "oversell_detected" && x.dropId === id && x.eventId === "restore")) this.exceptions.push({ kind: "oversell_detected", claimId: "", dropId: id, paymentRef: "", eventId: "restore", detail: "restored paid units exceed the current capacity", atMs: this.now() });
      }
    }
  }
  /** Reconciles one validated saved order with the event lifecycle; returns the order to keep. */
  private reconcileSaved(o: Order): Order {
    const park = (reason: string, holdsUnits: boolean): Order => { this.lastRestoreReconciled++; const { pickup: _p, ...rest } = o; return { ...rest, status: "reconciliation", payState: "exception", reconcile: { reason, holdsUnits } }; };
    if (o.status === "reconciliation" || (o.status !== "paid" && o.status !== "refunded")) return o;
    const ev = o.payingEventId ? this.events.get(o.payingEventId) : undefined;
    // an impossible timeline is never an accepted paid view
    if (o.holdExpiresAtMs <= o.heldAtMs || (isInt(o.paidAtMs) && (o.paidAtMs < o.heldAtMs || o.paidAtMs >= o.holdExpiresAtMs)) || (ev && ev.atMs < o.heldAtMs)) return park("impossible_timeline", true);
    // cumulative refunds come from the COMPLETE matched event history, never from the saved summary fields
    const hist = this.matchedRefunds(o, o.paymentRef ?? "");
    const histSet = new Set(hist.ids);
    const savedIds = Array.isArray(o.refundEventIds) ? o.refundEventIds : [];
    const unsupported = savedIds.some((id) => !histSet.has(id));
    const savedCents = o.refundedCents;
    const savedSum = savedIds.reduce((n, id) => n + (this.events.get(id)?.amountCents ?? 0), 0);
    // the summary disagrees with history when it names refunds history does not support, claims more than history supports,
    // or states a non-zero total that is neither what history supports nor what its own listed refunds add up to (a missing, zero or merely incomplete summary is just derived again)
    if (unsupported || (isInt(savedCents) && (savedCents > hist.cents || (savedCents > 0 && savedCents !== hist.cents && savedCents !== savedSum)))) return park("refund_summary_disagrees_with_history", true);
    if (o.status === "refunded" && hist.cents < o.totalCents) return park("refunded_status_without_refund_event", true);
    if (hist.cents >= o.totalCents) { const last = Math.max(...hist.ids.map((id) => this.events.get(id)!.atMs)); return { ...o, status: "refunded", refundedAtMs: o.refundedAtMs ?? last, refundedCents: hist.cents, refundEventIds: hist.ids }; }
    return { ...o, refundEventIds: hist.ids, refundedCents: hist.cents };
  }
}
export { offerFingerprint };
