/**
 * Issue #158 - the atomic store double. Every write goes through put()/recordException(), and put() enforces the
 * invariant itself (no paid without a gateway-confirmed event, no oversell, no invalid transition), whoever calls it.
 * The real store (Supabase) is GATED; this class is the interface it must satisfy.
 */
import type { Drop } from "../drops/drop";
import { offerFingerprint } from "../drops/gates";
import { MSG, capMessage, type ClaimTerms, type Money } from "./core";

export type OrderStatus = "held" | "payment_pending" | "paid" | "expired" | "refunded" | "payment_exception";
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
  money?: Money;
  /** the pickup code: only the hash and nonce are stored; the token is re-derived for the owner */
  pickup?: { tokenHash: string; nonce: string; code: string };
  refundedAtMs?: number;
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
export type ExceptionKind = "recovery" | "payment_mismatch" | "refund_required" | "out_of_order" | "oversell_detected";
export type ClaimException = { kind: ExceptionKind; claimId: string; dropId: string; paymentRef: string; eventId: string; detail: string; atMs: number };

export type StoreRefusalCode = "forged_paid" | "sold_out" | "cap" | "transition" | "unknown_drop";
export class StoreRefusal extends Error { constructor(public code: StoreRefusalCode, message: string) { super(message); } }
/** A transient write failure: the caller reports it as retryable and the gateway redelivers. */
export class StoreFault extends Error { retryable = true; constructor() { super("store write failed"); } }

type DropRecord = { drop: Drop; terms: ClaimTerms; endedAtMs?: number; stoppedAtMs?: number };

const ALLOWED: Record<OrderStatus, readonly OrderStatus[]> = {
  held: ["held", "payment_pending", "paid", "expired", "payment_exception"],
  payment_pending: ["payment_pending", "held", "paid", "expired", "payment_exception"],
  paid: ["paid", "refunded"],
  expired: ["expired"],
  refunded: ["refunded"],
  payment_exception: ["payment_exception", "refunded"],
};

export type StoreSnapshot = {
  drops: Record<string, DropRecord>;
  orders: Order[];
  events: GatewayEvent[];
  exceptions: ClaimException[];
  verified: Record<string, { phoneE164: string; firstName: string }>;
  links: Record<string, string>;
};

export class MemoryClaimStore {
  private drops = new Map<string, DropRecord>();
  private orders = new Map<string, Order>();
  private events = new Map<string, GatewayEvent>();
  private exceptions: ClaimException[] = [];
  private verified = new Map<string, { phoneE164: string; firstName: string }>();
  private links = new Map<string, string>(); // phoneHash -> opaque token
  private faults = 0;
  constructor(private now: () => number) {}

  /** Fault injection: the next n writes fail with a retryable StoreFault and persist nothing. */
  failNextWrites(n: number): void { this.faults = n; }
  private maybeFail(): void { if (this.faults > 0) { this.faults -= 1; throw new StoreFault(); } }

  /* ----- drops ----- */
  async registerDrop(drop: Drop, terms: ClaimTerms): Promise<void> { this.drops.set(drop.id, { drop: { ...drop }, terms: { ...terms, zips: [...terms.zips] }, endedAtMs: this.drops.get(drop.id)?.endedAtMs, stoppedAtMs: this.drops.get(drop.id)?.stoppedAtMs }); }
  async getDrop(id: string): Promise<DropRecord | undefined> { return this.drops.get(id); }
  async endDrop(id: string): Promise<void> { const r = this.drops.get(id); if (!r) throw new StoreRefusal("unknown_drop", "Unknown Drop"); this.maybeFail(); r.endedAtMs = this.now(); }

  /** UC-409: a detected oversell stops further claims instead of hiding. */
  async stopClaims(id: string): Promise<void> { const r = this.drops.get(id); if (r) r.stoppedAtMs = this.now(); }

  /* ----- counting (live = paid, or held/pending and not yet expired) ----- */
  private isLive(o: Order, at = this.now()): boolean { return o.status === "paid" || ((o.status === "held" || o.status === "payment_pending") && at < o.holdExpiresAtMs); }
  private units(dropId: string, except: Set<string>, phoneHash?: string): number {
    let n = 0;
    for (const o of this.orders.values()) if (o.dropId === dropId && !except.has(o.id) && this.isLive(o) && (!phoneHash || o.phoneHash === phoneHash)) n += o.quantity;
    return n;
  }
  /** Units still available. Reads the same records a hold decrements, so every place that shows a count agrees. */
  async remaining(dropId: string): Promise<number> {
    const r = this.drops.get(dropId); if (!r) return 0;
    return Math.max(0, r.drop.maxQty - this.units(dropId, new Set()));
  }
  async unitsHeldBy(dropId: string, phoneHash: string, includeLiveHolds: boolean): Promise<number> {
    let n = 0;
    for (const o of this.orders.values()) if (o.dropId === dropId && o.phoneHash === phoneHash && (o.status === "paid" || (includeLiveHolds && this.isLive(o)))) n += o.quantity;
    return n;
  }

  /* ----- orders ----- */
  async getOrder(id: string): Promise<Order | undefined> { const o = this.orders.get(id); return o && structuredClone(o); }
  async orderByKey(key: string): Promise<Order | undefined> { for (const o of this.orders.values()) if (o.idempotencyKey === key) return structuredClone(o); return undefined; }
  async ordersForDrop(dropId: string): Promise<Order[]> { return [...this.orders.values()].filter((o) => o.dropId === dropId).map((o) => structuredClone(o)); }
  async ordersForPhone(phoneHash: string): Promise<Order[]> { return [...this.orders.values()].filter((o) => o.phoneHash === phoneHash).map((o) => structuredClone(o)); }
  async liveHoldOf(dropId: string, phoneHash: string): Promise<Order | undefined> {
    for (const o of this.orders.values()) if (o.dropId === dropId && o.phoneHash === phoneHash && (o.status === "held" || o.status === "payment_pending") && this.isLive(o)) return structuredClone(o);
    return undefined;
  }
  async tokenHashTaken(hash: string): Promise<boolean> { for (const o of this.orders.values()) if (o.pickup?.tokenHash === hash) return true; return false; }
  async codeTaken(code: string): Promise<boolean> { for (const o of this.orders.values()) if (o.pickup?.code === code) return true; return false; }

  /**
   * The one order write. Validates the invariant against the store's own records, then persists the order, any
   * replaced hold, and any gateway event as ONE operation: if any check fails or the write faults, nothing changes.
   */
  async put(order: Order, opts: { event?: GatewayEvent; replaces?: string; exception?: ClaimException } = {}): Promise<void> {
    const next = structuredClone(order);
    const prev = this.orders.get(next.id);
    const rec = this.drops.get(next.dropId);
    if (!rec) throw new StoreRefusal("unknown_drop", "Cannot save: unknown Drop.");
    if (prev && !ALLOWED[prev.status].includes(next.status)) throw new StoreRefusal("transition", MSG.storeTransition);
    if (!prev && next.status !== "held") throw new StoreRefusal("transition", MSG.storeTransition);
    // an order that is paid, or that carries a pickup code, needs a gateway-confirmed success event for this very claim
    if (next.status === "paid" || next.pickup) {
      const ev = opts.event?.type === "payment.succeeded" ? opts.event : this.succeededFor(next.id);
      if (!ev || ev.type !== "payment.succeeded" || ev.claimId !== next.id || ev.amountCents !== next.totalCents) throw new StoreRefusal("forged_paid", MSG.storeForged);
    }
    if (prev?.pickup && (!next.pickup || next.pickup.tokenHash !== prev.pickup.tokenHash)) throw new StoreRefusal("transition", MSG.storeTransition);
    // oversell: paid + live-held units (this order counted at its new state, a replaced hold not counted) never exceed the cap
    const except = new Set([next.id, ...(opts.replaces ? [opts.replaces] : [])]);
    if (this.isLive(next)) {
      if (this.units(next.dropId, except) + next.quantity > rec.drop.maxQty) throw new StoreRefusal("sold_out", MSG.storeSoldOut);
      if (!prev && this.units(next.dropId, except, next.phoneHash) + next.quantity > rec.terms.perCustomerCap) throw new StoreRefusal("cap", capMessage(rec.terms.perCustomerCap));
    }
    this.maybeFail();
    if (opts.replaces) {
      const old = this.orders.get(opts.replaces);
      if (old && ALLOWED[old.status].includes("expired")) this.orders.set(old.id, { ...old, status: "expired", holdExpiresAtMs: Math.min(old.holdExpiresAtMs, this.now()) });
    }
    if (opts.event) this.events.set(opts.event.id, structuredClone(opts.event));
    if (opts.exception) this.exceptions.push({ ...opts.exception });
    this.orders.set(next.id, next);
  }
  /** Moves every unpaid hold whose time has run out to expired, so its units are visibly released. */
  async sweepExpired(): Promise<string[]> {
    const done: string[] = [];
    for (const o of this.orders.values()) if ((o.status === "held" || o.status === "payment_pending") && this.now() >= o.holdExpiresAtMs) { o.status = "expired"; done.push(o.id); }
    return done;
  }

  /* ----- events and exceptions ----- */
  async hasEvent(id: string): Promise<boolean> { return this.events.has(id); }
  private succeededFor(claimId: string): GatewayEvent | undefined { for (const e of this.events.values()) if (e.claimId === claimId && e.type === "payment.succeeded") return e; return undefined; }
  async eventsFor(claimId: string): Promise<GatewayEvent[]> { return [...this.events.values()].filter((e) => e.claimId === claimId); }
  /** Records an event that changes no order (an unmatched or out-of-order one) so redelivery is recognised. */
  async recordEventOnly(event: GatewayEvent): Promise<void> { this.maybeFail(); this.events.set(event.id, structuredClone(event)); }
  async recordException(ex: ClaimException, event?: GatewayEvent): Promise<void> {
    this.maybeFail();
    this.exceptions.push({ ...ex });
    if (event) this.events.set(event.id, structuredClone(event));
  }
  async listExceptions(): Promise<ClaimException[]> { return this.exceptions.map((e) => ({ ...e })); }

  /* ----- identity ----- */
  async markVerified(phoneHash: string, v: { phoneE164: string; firstName: string }): Promise<void> { this.verified.set(phoneHash, { ...v }); }
  async getVerified(phoneHash: string) { const v = this.verified.get(phoneHash); return v && { ...v }; }
  async linkTokenFor(phoneHash: string, make: () => string): Promise<string> { let t = this.links.get(phoneHash); if (!t) { t = make(); this.links.set(phoneHash, t); } return t; }
  async phoneHashForToken(token: string): Promise<string | undefined> { for (const [h, t] of this.links) if (t === token) return h; return undefined; }

  /* ----- persistence for the in-browser preview ----- */
  snapshot(): StoreSnapshot {
    return structuredClone({ drops: Object.fromEntries(this.drops), orders: [...this.orders.values()], events: [...this.events.values()], exceptions: this.exceptions, verified: Object.fromEntries(this.verified), links: Object.fromEntries(this.links) });
  }
  restore(s: StoreSnapshot): void {
    this.drops = new Map(Object.entries(s.drops)); this.orders = new Map(s.orders.map((o) => [o.id, o])); this.events = new Map(s.events.map((e) => [e.id, e]));
    this.exceptions = [...s.exceptions]; this.verified = new Map(Object.entries(s.verified)); this.links = new Map(Object.entries(s.links));
  }
}
export { offerFingerprint };
