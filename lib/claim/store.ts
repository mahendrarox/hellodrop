/**
 * Issue #158 - the atomic store double. Every write goes through put()/recordException(), and put() enforces the
 * invariant itself (no paid without a gateway-confirmed event, no oversell, no invalid transition), whoever calls it.
 * The real store (Supabase) is GATED; this class is the interface it must satisfy.
 */
import type { Drop } from "../drops/drop";
import { offerFingerprint } from "../drops/gates";
import { MSG, capMessage, hashPhone, normalizePhone, randomHex, hashToken, splitMoney, type ClaimTerms, type Money } from "./core";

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
  /** the id of the gateway success event that paid this order; paid validation checks exactly this event */
  payingEventId?: string;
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
export type ExceptionKind = "recovery" | "payment_mismatch" | "refund_required" | "out_of_order" | "oversell_detected" | "refund_unmatched";
export type ClaimException = { kind: ExceptionKind; claimId: string; dropId: string; paymentRef: string; eventId: string; detail: string; atMs: number };

export type StoreRefusalCode = "duplicate_key" | "duplicate_code" | "event" | "terms" | "forged_paid" | "sold_out" | "cap" | "transition" | "unknown_drop" | "quantity" | "price" | "binding" | "immutable" | "malformed";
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
};
const HEX64 = /^[0-9a-f]{64}$/, HEX32 = /^[0-9a-f]{32}$/;
const isInt = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n);
const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length < 300;

/** Every gateway event the store records must name its payment: money cannot be matched without it. */
const checkEvent = (e: GatewayEvent | undefined): void => {
  if (e === undefined) return;
  const ok = e && typeof e === "object" && isStr(e.id) && isStr(e.claimId) && isStr(e.paymentRef) && isStr(e.currency) && isStr(e.dropId) && isInt(e.amountCents) && (e.type === "payment.succeeded" || e.type === "payment.refunded" || e.type === "payment.disputed");
  if (!ok) throw new StoreRefusal("event", MSG.storeEvent);
};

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
  /** how many records the last restore() refused */
  lastRestoreDropped = 0;
  constructor(private now: () => number) {}
  /** The pickup token for an order's nonce. Only the owner view re-derives it; the order stores the hash and nonce. */
  tokenFor(nonce: string): string { return hashToken(`${this.secret}:${nonce}`).slice(0, 40); }

  /** Fault injection: the next n writes fail with a retryable StoreFault and persist nothing. */
  failNextWrites(n: number): void { this.faults = n; }
  private maybeFail(): void { if (this.faults > 0) { this.faults -= 1; throw new StoreFault(); } }

  /* ----- drops ----- */
  /** Registers a Drop once. Registering an already-registered Drop is ignored: its cap and terms can never be raised this way. */
  async registerDrop(drop: Drop, terms: ClaimTerms): Promise<void> {
    if (this.drops.has(drop.id)) return;
    this.drops.set(drop.id, { drop: { ...drop }, terms: { ...terms, zips: [...terms.zips] } });
  }
  /**
   * The publish-side path for an offer change (Marshall's republish), never called by the customer page. The cap
   * cannot drop below the units already paid or held; holds keep the offer they were placed against.
   */
  async amendOffer(drop: Drop): Promise<void> {
    const r = this.drops.get(drop.id); if (!r) throw new StoreRefusal("unknown_drop", "Cannot save: unknown Drop.");
    if (drop.maxQty < this.units(drop.id, new Set())) throw new StoreRefusal("sold_out", MSG.storeSoldOut);
    r.drop = { ...drop };
  }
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
    if (!prev && next.unitPriceCents !== rec.drop.priceCents) bad("price", MSG.storePrice);
    if (prev && next.unitPriceCents !== prev.unitPriceCents) bad(prev.status === "paid" || prev.pickup ? "immutable" : "price", prev.status === "paid" || prev.pickup ? MSG.storeImmutable : MSG.storePrice);
    if (!prev && next.fingerprint !== offerFingerprint(rec.drop)) bad("binding", MSG.storeBinding);
    if (prev && next.fingerprint !== prev.fingerprint) bad("binding", MSG.storeBinding);
    if (normalizePhone(next.phoneE164) !== next.phoneE164 || hashPhone(next.phoneE164) !== next.phoneHash || next.actor !== next.phoneE164) bad("binding", MSG.storeBinding);
    if (prev && (prev.phoneHash !== next.phoneHash || prev.dropId !== next.dropId)) bad("binding", MSG.storeBinding);
    if (prev && (prev.status === "paid" || prev.pickup) && next.quantity !== prev.quantity) bad("immutable", MSG.storeImmutable);
    if (prev && !ALLOWED[prev.status].includes(next.status)) bad("transition", MSG.storeTransition);
    if (!prev && !o.restoring && next.status !== "held") bad("transition", MSG.storeTransition);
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
      if (prev?.payingEventId !== undefined && prev.payingEventId !== next.payingEventId) bad("immutable", MSG.storeImmutable);
      // a pickup code and token belong to exactly one order
      for (const x of this.orders.values()) if (x.id !== next.id && x.pickup && (x.pickup.code === pk.code || x.pickup.tokenHash === pk.tokenHash)) bad("duplicate_code", MSG.storeCode);
    }
    if (prev?.pickup && (!next.pickup || next.pickup.tokenHash !== prev.pickup.tokenHash)) bad("transition", MSG.storeTransition);
    if (!prev) for (const x of this.orders.values()) if (x.idempotencyKey === next.idempotencyKey) bad("duplicate_key", MSG.storeKey);
    // oversell and cap: paid + live-held units never exceed either, counting this order at its new state (a replaced hold is not counted)
    const replaced = o.replaces ? this.orders.get(o.replaces) : undefined;
    const except = new Set([next.id, ...(replaced && (replaced.status === "held" || replaced.status === "payment_pending") ? [replaced.id] : [])]);
    if (this.isLive(next)) {
      if (this.units(next.dropId, except) + next.quantity > rec.drop.maxQty) bad("sold_out", MSG.storeSoldOut);
      if (this.units(next.dropId, except, next.phoneHash) + next.quantity > rec.terms.perCustomerCap) bad("cap", capMessage(rec.terms.perCustomerCap));
    }
  }

  /**
   * The one order write. Validates against the store's own records, then persists the order, any replaced hold, and
   * any gateway event as ONE operation: if any check fails or the write faults, nothing changes.
   */
  async put(order: Order, opts: { event?: GatewayEvent; replaces?: string; exception?: ClaimException } = {}): Promise<void> {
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
  /** Moves every unpaid hold whose time has run out to expired, so its units are visibly released. */
  async sweepExpired(): Promise<string[]> {
    const done: string[] = [];
    for (const o of this.orders.values()) if ((o.status === "held" || o.status === "payment_pending") && this.now() >= o.holdExpiresAtMs) { o.status = "expired"; done.push(o.id); }
    return done;
  }

  /* ----- events and exceptions ----- */
  async hasEvent(id: string): Promise<boolean> { return this.events.has(id); }
  async eventsFor(claimId: string): Promise<GatewayEvent[]> { return [...this.events.values()].filter((e) => e.claimId === claimId); }
  /** Records an event that changes no order (an unmatched or out-of-order one) so redelivery is recognised. */
  async recordEventOnly(event: GatewayEvent): Promise<void> { checkEvent(event); this.maybeFail(); this.events.set(event.id, structuredClone(event)); }
  async recordException(ex: ClaimException, event?: GatewayEvent): Promise<void> {
    checkEvent(event);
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
    return structuredClone({ orders: [...this.orders.values()], events: [...this.events.values()], exceptions: this.exceptions, links: Object.fromEntries(this.links), secret: this.secret });
  }
  /**
   * Loading is a write path: every record runs through the same validation as put(), and anything that fails is
   * dropped (counted in lastRestoreDropped). Verified identities and Drop terms are never restored.
   */
  restore(s: unknown): void {
    this.lastRestoreDropped = 0;
    const src = (s && typeof s === "object" ? s : {}) as Partial<StoreSnapshot>;
    const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
    const events = new Map<string, GatewayEvent>();
    for (const e of list<GatewayEvent>(src.events)) {
      const okType = e && (e.type === "payment.succeeded" || e.type === "payment.refunded" || e.type === "payment.disputed");
      if (okType && isStr(e.id) && isStr(e.claimId) && isStr(e.paymentRef) && isInt(e.amountCents) && isStr(e.currency) && isStr(e.dropId) && isStr(e.fingerprint) && isInt(e.atMs)) events.set(e.id, { ...e }); else this.lastRestoreDropped++;
    }
    const orders = new Map<string, Order>();
    this.events = events; this.orders = orders;
    const incoming = list<Order>(src.orders).filter((o) => o && typeof o === "object");
    const rank = (o: Order) => (o.status === "paid" || o.status === "refunded" ? 0 : 1);
    incoming.sort((a, b) => rank(a) - rank(b) || (isInt(a.heldAtMs) && isInt(b.heldAtMs) ? a.heldAtMs - b.heldAtMs : 0));
    for (const o of incoming) {
      try {
        const copy = structuredClone(o);
        if (orders.has(copy.id)) throw new StoreRefusal("malformed", MSG.storeMalformed);
        this.validate(copy, undefined, { restoring: true });
        orders.set(copy.id, copy);
      } catch { this.lastRestoreDropped++; }
    }
    this.exceptions = list<ClaimException>(src.exceptions).filter((x) => x && isStr(x.claimId) && isStr(x.kind) && isStr(x.eventId) && isInt(x.atMs)).map((x) => ({ ...x }));
    this.links = new Map();
    for (const [h, t] of Object.entries((src.links && typeof src.links === "object" ? src.links : {}) as Record<string, unknown>)) if (HEX64.test(h) && typeof t === "string" && HEX32.test(t)) this.links.set(h, t);
    if (typeof src.secret === "string" && HEX32.test(src.secret)) this.secret = src.secret;
  }
}
export { offerFingerprint };
