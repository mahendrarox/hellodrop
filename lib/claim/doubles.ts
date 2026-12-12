/** Issue #158 - test doubles behind the interfaces the live services will use (Stripe test key, SMS provider are GATED). */
import type { GatewayEvent } from "./store";
import { randomHex } from "./core";

/* ---------- payment gateway ---------- */
export type IntentRequest = { amountCents: number; currency: string; idempotencyKey: string; metadata: { claimId: string; dropId: string; fingerprint: string; phoneHash: string } };
export type IntentResult = { status: "succeeded" | "declined" | "requires_action" | "timeout"; intentId?: string };
export interface PaymentGateway { createIntent(req: IntentRequest): Promise<IntentResult>; }
export type Outcome = IntentResult["status"];

export class FakeGateway implements PaymentGateway {
  /** every createIntent call, charged or not */
  attempts: IntentRequest[] = [];
  /** one entry per idempotency key actually charged: a retry with the same key can never charge twice */
  charges = new Map<string, { intentId: string; amountCents: number }>();
  /** what the next calls do; "succeeded" queues a success event the test (or the preview) delivers */
  next: Outcome = "succeeded";
  outbox: GatewayEvent[] = [];
  constructor(private now: () => number) {}
  async createIntent(req: IntentRequest): Promise<IntentResult> {
    this.attempts.push(structuredClone(req));
    const known = this.charges.get(req.idempotencyKey);
    if (known) return { status: "succeeded", intentId: known.intentId };
    if (this.next === "declined" || this.next === "requires_action") return { status: this.next };
    const intentId = `pi_fake_${randomHex(8)}`;
    if (this.next === "timeout") { this.charges.set(req.idempotencyKey, { intentId, amountCents: req.amountCents }); this.outbox.push(this.event("payment.succeeded", req, intentId)); return { status: "timeout" }; }
    this.charges.set(req.idempotencyKey, { intentId, amountCents: req.amountCents });
    this.outbox.push(this.event("payment.succeeded", req, intentId));
    return { status: "succeeded", intentId };
  }
  event(type: GatewayEvent["type"], req: IntentRequest, paymentRef: string, over: Partial<GatewayEvent> = {}): GatewayEvent {
    return { id: `evt_fake_${randomHex(8)}`, type, claimId: req.metadata.claimId, paymentRef, amountCents: req.amountCents, currency: req.currency, dropId: req.metadata.dropId, fingerprint: req.metadata.fingerprint, atMs: this.now(), ...over };
  }
  /** takes the queued events (webhook delivery is the caller's loop, so duplicates and reordering are the test's to stage) */
  drain(): GatewayEvent[] { const e = this.outbox; this.outbox = []; return e; }
}

/* ---------- OTP verifier ---------- */
export type OtpCheck = "ok" | "wrong" | "expired" | "none";
export interface OtpVerifier { send(phoneE164: string): Promise<void>; check(phoneE164: string, code: string): Promise<OtpCheck>; }
export const OTP_TTL_MS = 120_000;
const randomSixDigits = () => { const a = new Uint32Array(1); globalThis.crypto.getRandomValues(a); return String(a[0] % 1_000_000).padStart(6, "0"); };
/**
 * No SMS is ever sent. Every code is random per send; there is no fixed code. A test reads it from `lastCode`, or the
 * preview hands it to a build-gated test seam through `onSend`. A caller may inject the code source.
 */
export class FakeOtp implements OtpVerifier {
  sent: Array<{ phone: string; atMs: number }> = [];
  private issued = new Map<string, { code: string; atMs: number }>();
  lastCode = "";
  onSend?: (phone: string, code: string) => void;
  constructor(private now: () => number, private makeCode: () => string = randomSixDigits) {}
  async send(phone: string): Promise<void> { const code = this.makeCode(); this.lastCode = code; this.issued.set(phone, { code, atMs: this.now() }); this.sent.push({ phone, atMs: this.now() }); this.onSend?.(phone, code); }
  async check(phone: string, code: string): Promise<OtpCheck> {
    const i = this.issued.get(phone);
    if (!i) return "none";
    if (this.now() - i.atMs > OTP_TTL_MS) return "expired";
    return i.code === code ? "ok" : "wrong";
  }
}
