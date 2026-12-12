/** Issue #158 - the claim & checkout engine. Gateway, OTP and store are injected; the clock is injected. */
import { offerFingerprint } from "../drops/gates";
import type { Drop } from "../drops/drop";
import type { OtpVerifier, PaymentGateway } from "./doubles";
import { MSG, capMessage, closedMessage, cutoffMs, hashPhone, hashToken, heldMessage, mismatchMessage, normalizePhone, paidMessage, pickupEndMs, randomHex, randomPickupCode, splitMoney, type ClaimTerms } from "./core";
import { MemoryClaimStore, StoreFault, StoreRefusal, type ClaimException, type GatewayEvent, type Order } from "./store";

export type Fail = { ok: false; message: string; code: string; needsClaimAnyway?: boolean; retryable?: boolean };
export type Deps = { store: MemoryClaimStore; gateway: PaymentGateway; otp: OtpVerifier; now: () => number };
export type OrderView = {
  id: string; state: "held" | "payment_pending" | "paid" | "expired" | "refunded" | "exception";
  message: string; quantity: number; unitPriceCents: number; totalCents: number; holdSecondsLeft: number;
  qrPath?: string; pickupCode?: string; paidMessage?: string;
};
export type EventOutcome = { ok: true; outcome: "paid" | "duplicate" | "recovery_exception" | "payment_exception" | "refund_required" | "refunded" | "refund_unmatched" | "dispute_recorded" | "out_of_order" | "oversell_detected" } | { ok: false; retryable: true };
export type PaymentContext = { ip: string; userAgent: string; channel: string };

const fail = (code: string, message: string, extra: Partial<Fail> = {}): Fail => ({ ok: false, code, message, ...extra });
const SIX = /^\d{6}$/;
export const CLAIM_LINK_CHANNEL = "claim link";

export class ClaimService {
  constructor(private d: Deps) {}
  private get store() { return this.d.store; }
  /** Phones verified in THIS runtime by a code from the verifier. Nothing restored from browser storage can add to it. */
  private session = new Set<string>();
  private isVerified(hash: string): boolean { return this.session.has(hash); }

  /* ---------------- identity (UC-382..384) ---------------- */
  /** Step 1: validate the typed name and number; a phone already verified here is recognised and skips the code. */
  async startVerification(i: { phone: string; firstName: string; purpose?: "claim" | "link" }): Promise<{ ok: true; verified: boolean; firstName: string } | Fail> {
    const phone = normalizePhone(i.phone);
    if (!phone) return fail("phone", MSG.phone);
    const known = await this.store.getVerified(hashPhone(phone));
    if (known && this.isVerified(hashPhone(phone))) return { ok: true, verified: true, firstName: known.firstName };
    if (i.purpose !== "link" && !i.firstName.trim()) return fail("name", MSG.name);
    await this.d.otp.send(phone);
    return { ok: true, verified: false, firstName: i.firstName.trim() };
  }
  async confirmCode(i: { phone: string; firstName: string; code: string; purpose?: "claim" | "link" }): Promise<{ ok: true } | Fail> {
    const phone = normalizePhone(i.phone);
    if (!phone) return fail("phone", MSG.phone);
    if (!SIX.test(i.code.trim())) return fail("code_missing", MSG.codeMissing);
    const r = await this.d.otp.check(phone, i.code.trim());
    if (r === "expired") return fail("code_expired", MSG.codeExpired);
    if (r !== "ok") return fail("code_wrong", MSG.codeWrong);
    // the personal-link flow proves who the owner is; it never writes (or overwrites) the customer's first name
    const stored = await this.store.getVerified(hashPhone(phone));
    const firstName = i.purpose === "link" ? stored?.firstName ?? "" : i.firstName.trim();
    await this.store.markVerified(hashPhone(phone), { phoneE164: phone, firstName });
    this.session.add(hashPhone(phone));
    return { ok: true };
  }
  async recognise(phoneRaw: string): Promise<{ recognised: boolean; firstName?: string }> {
    const phone = normalizePhone(phoneRaw);
    const v = phone && this.isVerified(hashPhone(phone)) ? await this.store.getVerified(hashPhone(phone)) : undefined;
    return v ? { recognised: true, firstName: v.firstName } : { recognised: false };
  }

  /* ---------------- availability gates ---------------- */
  private gate(rec: { drop: Drop; endedAtMs?: number; stoppedAtMs?: number }): Fail | null {
    const d = rec.drop, now = this.d.now();
    if (d.published !== true) return fail("not_live", MSG.notLive);
    if (rec.endedAtMs !== undefined || now >= pickupEndMs(d)) return fail("ended", MSG.ended);
    if (rec.stoppedAtMs !== undefined) return fail("stopped", "Claims are paused for this Drop.");
    if (now >= cutoffMs(d)) return fail("closed", closedMessage(d));
    return null;
  }
  private locationState(terms: ClaimTerms, text: string | null): "none" | "match" | "mismatch" {
    const t = (text ?? "").trim();
    if (!t) return "none";
    if (/^\d{5}$/.test(t)) return terms.zips.includes(t) ? "match" : "mismatch";
    return t.toLowerCase() === terms.city.toLowerCase() ? "match" : "mismatch";
  }

  /** Whether the Drop accepts claims now: null when open, otherwise the exact refusal. */
  async availability(dropId: string): Promise<Fail | null> {
    const rec = await this.store.getDrop(dropId);
    return rec ? this.gate(rec) : fail("not_found", "Drop not found.");
  }
  async remaining(dropId: string): Promise<number> { await this.store.sweepExpired(); return this.store.remaining(dropId); }

  /** What the stepper may offer: the smaller of units remaining and the cap allowance left for this phone. */
  async quantityMax(dropId: string, phoneRaw: string | null): Promise<number> {
    const rec = await this.store.getDrop(dropId);
    if (!rec) return 0;
    await this.store.sweepExpired();
    const phone = phoneRaw ? normalizePhone(phoneRaw) : null;
    let remaining = await this.store.remaining(dropId);
    let allowance = rec.terms.perCustomerCap;
    if (phone) {
      const h = hashPhone(phone);
      allowance -= await this.store.unitsHeldBy(dropId, h, false);
      const own = await this.store.liveHoldOf(dropId, h);
      if (own) remaining += own.quantity; // a new hold replaces the old one
    }
    return Math.max(0, Math.min(remaining, allowance));
  }

  /* ---------------- hold (UC-405) ---------------- */
  async placeHold(i: { dropId: string; phone: string; firstName: string; quantity: number; idempotencyKey: string; location: string | null; claimAnyway?: boolean; channel?: string; linkToken?: string }): Promise<{ ok: true; order: Order; replayed: boolean } | Fail> {
    const rec = await this.store.getDrop(i.dropId);
    if (!rec) return fail("not_found", "Drop not found.");
    await this.store.sweepExpired();
    const phone = normalizePhone(i.phone);
    const hash = phone ? hashPhone(phone) : "";
    const again = await this.store.orderByKey(i.idempotencyKey);
    if (again && again.phoneHash === hash && again.dropId === i.dropId) {
      // a replay reveals the order only to the verified owner; anyone else learns nothing about it
      return this.isVerified(hash) ? { ok: true, order: again, replayed: true } : fail("unverified", MSG.codeMissing);
    }
    const closed = this.gate(rec); if (closed) return closed;
    if (!phone) return fail("phone", MSG.phone);
    if (!i.firstName.trim()) return fail("name", MSG.name);
    if (!this.isVerified(hash)) return fail("unverified", MSG.codeMissing);
    const loc = this.locationState(rec.terms, i.location);
    if (loc === "none") return fail("location", MSG.location);
    if (loc === "mismatch" && !i.claimAnyway) return fail("mismatch", mismatchMessage(rec.terms.city, rec.drop), { needsClaimAnyway: true });
    if (!Number.isInteger(i.quantity) || i.quantity < 1) return fail("quantity", MSG.quantity);
    const cap = rec.terms.perCustomerCap;
    const paidAlready = await this.store.unitsHeldBy(i.dropId, hash, false);
    if (paidAlready + i.quantity > cap) return fail("cap", capMessage(cap));
    const own = await this.store.liveHoldOf(i.dropId, hash);
    if ((await this.store.remaining(i.dropId)) + (own?.quantity ?? 0) < i.quantity) return fail("sold_out", MSG.soldOut);
    const now = this.d.now();
    const order: Order = {
      id: `clm_${randomHex(8)}`, dropId: i.dropId, fingerprint: offerFingerprint(rec.drop), phoneE164: phone, phoneHash: hash, firstName: i.firstName.trim(),
      quantity: i.quantity, unitPriceCents: rec.drop.priceCents, totalCents: rec.drop.priceCents * i.quantity, status: "held", payState: "none",
      heldAtMs: now, holdExpiresAtMs: now + rec.terms.holdMinutes * 60_000, idempotencyKey: i.idempotencyKey, locationCity: (i.location ?? "").trim(), claimAnyway: loc === "mismatch",
      actor: phone, channel: i.channel ?? CLAIM_LINK_CHANNEL, linkTokenHash: i.linkToken ? hashToken(i.linkToken) : undefined,
    };
    try { await this.store.put(order, { replaces: own?.id }); }
    catch (e) {
      if (e instanceof StoreRefusal && e.code === "duplicate_key") { // a concurrent submit with this key won the store's conditional write: return its hold
        const won = await this.store.orderByKey(i.idempotencyKey);
        if (won && won.phoneHash === hash && won.dropId === i.dropId) return this.isVerified(hash) ? { ok: true, order: won, replayed: true } : fail("unverified", MSG.codeMissing);
        return fail("key_in_use", "Something went wrong. Try again.", { retryable: true });
      }
      if (e instanceof StoreRefusal) return fail(e.code, e.code === "sold_out" ? MSG.soldOut : e.message);
      if (e instanceof StoreFault) return fail("store", "Something went wrong. Try again.", { retryable: true });
      throw e;
    }
    return { ok: true, order, replayed: false };
  }

  /* ---------------- payment (UC-406, UC-669, UC-590) ---------------- */
  async startPayment(i: { orderId: string; phone: string; location: string | null; ctx: PaymentContext }): Promise<{ ok: true; view: OrderView } | Fail> {
    await this.store.sweepExpired();
    let order = await this.store.getOrder(i.orderId);
    if (!order) return fail("not_found", "Order not found.");
    const phone = normalizePhone(i.phone);
    if (!phone || hashPhone(phone) !== order.phoneHash || !this.isVerified(order.phoneHash)) return fail("unverified", MSG.codeMissing);
    if (order.status === "expired") return fail("expired", order.payState === "exception" ? MSG.unconfirmed : MSG.expiredHold);
    if (order.status === "paid") return { ok: true, view: (await this.viewOrder(order.id, phone))! };
    if (order.status !== "held" && order.status !== "payment_pending") return fail("state", MSG.unconfirmed);
    const rec = await this.store.getDrop(order.dropId);
    if (!rec) return fail("not_found", "Drop not found.");
    const closed = this.gate(rec); if (closed) return closed;
    if (offerFingerprint(rec.drop) !== order.fingerprint || rec.drop.priceCents !== order.unitPriceCents) return fail("offer_changed", MSG.offerChanged);
    const loc = this.locationState(rec.terms, i.location);
    if (loc === "none") return fail("location", MSG.location);
    if (loc === "mismatch" && !(order.claimAnyway && (i.location ?? "").trim() === order.locationCity)) return fail("mismatch", mismatchMessage(rec.terms.city, rec.drop), { needsClaimAnyway: true });
    // terms acceptance is recorded on the order BEFORE the gateway is called
    order = { ...order, status: "payment_pending", terms: { actor: phone, channel: i.ctx.channel, ip: i.ctx.ip, userAgent: i.ctx.userAgent, at: new Date(this.d.now()).toISOString() } };
    try { await this.store.put(order); }
    catch (e) {
      if (e instanceof StoreFault) return fail("store", "Something went wrong. Try again.", { retryable: true });
      if (e instanceof StoreRefusal) return this.afterRace(order.id, phone, e);
      throw e;
    }
    // the hold may have run out while the terms were being recorded: no charge is attempted on a dead hold
    if (this.d.now() >= order.holdExpiresAtMs) { await this.store.sweepExpired(); return fail("expired", MSG.expiredHold); }
    let result;
    try {
      result = await this.d.gateway.createIntent({ amountCents: order.totalCents, currency: "usd", idempotencyKey: order.idempotencyKey, metadata: { claimId: order.id, dropId: order.dropId, fingerprint: order.fingerprint, phoneHash: order.phoneHash } });
    } catch {
      try { await this.store.put({ ...order, status: "held" }); } catch { /* a webhook may have won; the view below tells the truth */ }
      return fail("outage", MSG.outage);
    }
    const fresh = (await this.store.getOrder(order.id)) ?? order; // a webhook may have landed first
    if (fresh.status === "paid") return { ok: true, view: (await this.viewOrder(fresh.id, phone))! };
    if (this.d.now() >= fresh.holdExpiresAtMs) { await this.store.sweepExpired(); return fail("expired", MSG.expiredHold); } // expired while in flight: a later success event is a refund-required exception
    const next: Order = result.status === "declined" ? { ...fresh, status: "held", payState: "failed" }
      : result.status === "requires_action" ? { ...fresh, status: "payment_pending", payState: "requires_action", intentId: result.intentId }
      : { ...fresh, status: "payment_pending", payState: "checking", intentId: result.intentId }; // client-reported success and timeout both wait for the gateway event
    try { await this.store.put(next); }
    catch (e) {
      if (e instanceof StoreFault) return fail("store", "Something went wrong. Try again.", { retryable: true });
      if (e instanceof StoreRefusal) return this.afterRace(order.id, phone, e);
      throw e;
    }
    return { ok: true, view: (await this.viewOrder(order.id, phone))! };
  }
  /** A write refused because something else changed the order first: report what is true now, never throw. */
  private async afterRace(orderId: string, phone: string, e: StoreRefusal): Promise<{ ok: true; view: OrderView } | Fail> {
    const now = await this.store.getOrder(orderId);
    if (now?.status === "paid") return { ok: true, view: (await this.viewOrder(orderId, phone))! };
    if (now?.status === "expired") return fail("expired", MSG.expiredHold);
    return fail(e.code === "sold_out" ? "sold_out" : "state", e.code === "sold_out" ? MSG.soldOut : MSG.unconfirmed);
  }

  /* ---------------- webhook events: the only path to paid ---------------- */
  private deriveToken(nonce: string): string { return this.store.tokenFor(nonce); } // 160 bits from a per-store random secret; fits the QR
  async handleGatewayEvent(ev: GatewayEvent): Promise<EventOutcome> {
    const unrecordable = async (detail: string): Promise<EventOutcome> => { // an event the store cannot hold (no payment reference): kept as an exception for reconciliation, without the event
      try { await this.store.recordException({ kind: "recovery", claimId: String(ev?.claimId ?? ""), dropId: String(ev?.dropId ?? ""), paymentRef: String(ev?.paymentRef ?? ""), eventId: String(ev?.id ?? ""), detail, atMs: this.d.now() }); }
      catch (e2) { if (e2 instanceof StoreFault) return { ok: false, retryable: true }; throw e2; }
      return { ok: true, outcome: "recovery_exception" };
    };
    if (!ev || typeof ev.paymentRef !== "string" || !ev.paymentRef) return unrecordable("payment event carries no payment reference");
    try { return await this.apply(ev); }
    catch (e) {
      if (e instanceof StoreFault) return { ok: false, retryable: true };
      if (e instanceof StoreRefusal && e.code === "event") return unrecordable(`store refused the event: ${e.message}`);
      if (e instanceof StoreRefusal) { // the store refused a write this event implied: the event still ends in a recorded outcome, never a throw
        try { await this.store.recordException({ kind: "refund_required", claimId: ev.claimId, dropId: ev.dropId, paymentRef: ev.paymentRef, eventId: ev.id, detail: `store refused: ${e.message}`, atMs: this.d.now() }, ev); }
        catch (e2) { if (e2 instanceof StoreFault) return { ok: false, retryable: true }; if (e2 instanceof StoreRefusal) return unrecordable(`store refused the event: ${e2.message}`); throw e2; }
        return { ok: true, outcome: "refund_required" };
      }
      throw e;
    }
  }
  private async apply(ev: GatewayEvent): Promise<EventOutcome> {
    if (await this.store.hasEvent(ev.id)) return { ok: true, outcome: "duplicate" };
    await this.store.sweepExpired();
    const now = this.d.now();
    const order = await this.store.getOrder(ev.claimId);
    const ex = (kind: ClaimException["kind"], detail: string) => ({ kind, claimId: ev.claimId, dropId: ev.dropId, paymentRef: ev.paymentRef, eventId: ev.id, detail, atMs: now });
    if (!order) { await this.store.recordException(ex("recovery", "no claim record for this payment"), ev); return { ok: true, outcome: "recovery_exception" }; }
    if (ev.type === "payment.refunded" || ev.type === "payment.disputed") {
      // a refund or dispute applies only to the payment this order was paid by, for its full amount; anything else belongs to an exception
      const matches = order.status === "paid" && order.paymentRef === ev.paymentRef && ev.amountCents === order.totalCents && ev.currency === "usd";
      if (!matches) {
        const known = (await this.store.eventsFor(order.id)).some((e) => e.type === "payment.succeeded" && e.paymentRef === ev.paymentRef);
        const parked = (await this.store.listExceptions()).some((x) => x.claimId === order.id && x.paymentRef === ev.paymentRef);
        if (order.status !== "paid" && !known && !parked) { await this.store.recordException(ex("out_of_order", `${ev.type} before a recorded payment`), ev); return { ok: true, outcome: "out_of_order" }; }
        await this.store.recordException(ex("refund_unmatched", `${ev.type} for ${ev.paymentRef} (${ev.amountCents} ${ev.currency}) does not match the payment of this order${order.paymentRef ? ` (${order.paymentRef}, ${order.totalCents} usd)` : ""}; recorded against ${parked || known ? "its exception" : "a new exception"}`), ev);
        return { ok: true, outcome: "refund_unmatched" };
      }
      if (ev.type === "payment.refunded") { await this.store.put({ ...order, status: "refunded", refundedAtMs: now }, { event: ev }); return { ok: true, outcome: "refunded" }; }
      await this.store.put({ ...order, dispute: { open: true, payoutHold: true, atMs: now } }, { event: ev });
      return { ok: true, outcome: "dispute_recorded" };
    }
    if (order.status === "paid") { // a second success under a new event id is a second charge: one order stays, the extra payment is refund-required
      await this.store.recordException(ex("refund_required", `second payment ${ev.paymentRef} (event ${ev.id}) for a claim already paid by ${order.paymentRef}`), ev);
      return { ok: true, outcome: "refund_required" };
    }
    if ((await this.store.eventsFor(order.id)).some((e) => e.type === "payment.refunded" && e.paymentRef === ev.paymentRef)) { await this.store.recordException(ex("out_of_order", "refund arrived before the payment"), ev); return { ok: true, outcome: "out_of_order" }; }
    const rec = await this.store.getDrop(order.dropId);
    if (!order.terms) { // no payment was ever started for this hold: a success event cannot make it paid
      const status = order.status === "held" || order.status === "payment_pending" ? "payment_exception" : order.status;
      await this.store.put({ ...order, status, payState: "exception" }, { event: ev, exception: ex("payment_mismatch", "success event for a hold with no payment intent or terms acceptance") });
      return { ok: true, outcome: "payment_exception" };
    }
    if (ev.amountCents !== order.totalCents || ev.currency !== "usd" || ev.dropId !== order.dropId || ev.fingerprint !== order.fingerprint) {
      await this.store.put({ ...order, status: order.status === "held" || order.status === "payment_pending" ? "payment_exception" : order.status, payState: "exception" }, { event: ev, exception: ex("payment_mismatch", `amount/currency/drop mismatch (${ev.amountCents} ${ev.currency} vs ${order.totalCents} usd)`) });
      return { ok: true, outcome: "payment_exception" };
    }
    if (order.status === "expired" || now >= order.holdExpiresAtMs || (rec && now >= cutoffMs(rec.drop))) {
      const status = order.status === "held" || order.status === "payment_pending" ? "payment_exception" : order.status;
      await this.store.put({ ...order, status, payState: "exception" }, { event: ev, exception: ex("refund_required", order.status === "expired" ? "payment arrived after the hold expired" : "payment arrived after the claim cutoff") });
      return { ok: true, outcome: "refund_required" };
    }
    let nonce = randomHex(16), token = this.deriveToken(nonce), code = randomPickupCode();
    for (let n = 0; n < 5 && ((await this.store.tokenHashTaken(token)) || (await this.store.codeTaken(code))); n++) { nonce = randomHex(16); token = this.deriveToken(nonce); code = randomPickupCode(); }
    const paid: Order = { ...order, status: "paid", payState: "none", paidAtMs: now, paymentRef: ev.paymentRef, payingEventId: ev.id, money: splitMoney(order.totalCents), pickup: { tokenHash: hashToken(token), nonce, code } };
    try { await this.store.put(paid, { event: ev }); }
    catch (e) {
      if (e instanceof StoreRefusal && (e.code === "sold_out" || e.code === "cap")) {
        if (order.status === "payment_exception") { // the units this claim lost were sold on: the late payment is refund-required, no QR
          await this.store.recordException(ex("refund_required", "payment arrived after its units were released and sold"), ev);
          return { ok: true, outcome: "refund_required" };
        }
        // UC-409: oversell is never hidden - claims stop and an exception is raised
        await this.store.stopClaims(order.dropId);
        await this.store.recordException(ex("oversell_detected", "paid units would exceed the cap"), ev);
        return { ok: true, outcome: "oversell_detected" };
      }
      throw e;
    }
    return { ok: true, outcome: "paid" };
  }

  /* ---------------- views ---------------- */
  /** The owner's view of one order; anyone but the verified owner gets null (no name, claim, QR or code). */
  async viewOrder(orderId: string, viewerPhone: string | null): Promise<OrderView | null> {
    await this.store.sweepExpired();
    const o = await this.store.getOrder(orderId);
    const phone = viewerPhone ? normalizePhone(viewerPhone) : null;
    if (!o || !phone || hashPhone(phone) !== o.phoneHash || !this.isVerified(o.phoneHash)) return null;
    const rec = await this.store.getDrop(o.dropId);
    const base = { id: o.id, quantity: o.quantity, unitPriceCents: o.unitPriceCents, totalCents: o.totalCents, holdSecondsLeft: Math.max(0, Math.ceil((o.holdExpiresAtMs - this.d.now()) / 1000)) };
    if (o.status === "paid" && !o.pickup) return { ...base, state: "exception", message: MSG.unconfirmed, holdSecondsLeft: 0 }; // a malformed paid record is a named exception, never a crash or a QR
    if (o.status === "paid" && o.pickup) return { ...base, state: "paid", message: MSG.paid, paidMessage: rec ? paidMessage(rec.drop) : "", qrPath: `/q/${this.deriveToken(o.pickup.nonce)}`, pickupCode: o.pickup.code, holdSecondsLeft: 0 };
    if (o.status === "refunded") return { ...base, state: "refunded", message: MSG.refunded, holdSecondsLeft: 0 };
    if (o.payState === "exception" || o.status === "payment_exception") return { ...base, state: "exception", message: MSG.unconfirmed, holdSecondsLeft: 0 };
    if (o.status === "expired") return { ...base, state: "expired", message: MSG.expiredHold, holdSecondsLeft: 0 };
    const message = o.payState === "failed" ? MSG.declined : o.payState === "requires_action" ? MSG.requiresAction : o.payState === "checking" ? MSG.checking : heldMessage(base.holdSecondsLeft);
    return { ...base, state: o.status === "payment_pending" ? "payment_pending" : "held", message };
  }
  async ordersOf(phoneRaw: string): Promise<Order[]> {
    const phone = normalizePhone(phoneRaw);
    return phone && this.isVerified(hashPhone(phone)) ? this.store.ordersForPhone(hashPhone(phone)) : []; // only a session verified for this phone may list its orders
  }

  /* ---------------- minimum personal link (UC-682, UC-684, UC-688, UC-689) ---------------- */
  /** The same verified phone always recovers the same opaque token; the token carries no phone data. */
  async personalLink(phoneRaw: string): Promise<string | null> {
    const phone = normalizePhone(phoneRaw);
    if (!phone || !this.isVerified(hashPhone(phone))) return null;
    return this.store.linkTokenFor(hashPhone(phone), () => randomHex(16));
  }
  /** Opening a link: sets an HttpOnly cookie, and the address bar is cleaned. A hint is returned only to the verified owner. */
  async resolveLink(token: string, viewerPhone: string | null): Promise<{ valid: boolean; cookie?: string; stripParam: "t"; hint: { firstName: string } | null; owner: boolean }> {
    const h = await this.store.phoneHashForToken(token);
    if (!h) return { valid: false, stripParam: "t", hint: null, owner: false };
    const phone = viewerPhone ? normalizePhone(viewerPhone) : null;
    const owner = !!phone && hashPhone(phone) === h && this.isVerified(h);
    const v = owner ? await this.store.getVerified(h) : undefined;
    return { valid: true, cookie: `hd_link=${token}; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=2592000`, stripParam: "t", hint: v ? { firstName: v.firstName } : null, owner };
  }
  /** The claims a link shows: the verified owner's own, and nothing for anyone else. */
  async claimsViaLink(token: string, viewerPhone: string | null): Promise<OrderView[]> {
    const r = await this.resolveLink(token, viewerPhone);
    if (!r.owner || !viewerPhone) return [];
    const views: OrderView[] = [];
    for (const o of await this.ordersOf(viewerPhone)) { const v = await this.viewOrder(o.id, viewerPhone); if (v && o.status !== "expired") views.push(v); }
    return views;
  }

  /* ---------------- studio (UC-037, UC-040) ---------------- */
  /** Paid orders only (refunded ones keep their row, marked); unpaid holds are never listed as orders. */
  async paidOrders(dropId: string): Promise<Array<{ id: string; firstName: string; quantity: number; amountCents: number; status: "Paid" | "Refunded" | "Dispute open"; pickupCode: string; payoutHold: boolean }>> {
    const rows = (await this.store.ordersForDrop(dropId)).filter((o) => o.pickup && (o.status === "paid" || o.status === "refunded")).sort((a, b) => (a.paidAtMs ?? 0) - (b.paidAtMs ?? 0));
    return rows.map((o) => ({ id: o.id, firstName: o.firstName, quantity: o.quantity, amountCents: o.totalCents, status: o.status === "refunded" ? "Refunded" as const : o.dispute?.open ? "Dispute open" as const : "Paid" as const, pickupCode: o.pickup!.code, payoutHold: !!o.dispute?.payoutHold }));
  }
  /** Ends a Drop: new claims are refused, paid history is untouched. */
  async endDrop(dropId: string): Promise<void> { await this.store.endDrop(dropId); }
}
