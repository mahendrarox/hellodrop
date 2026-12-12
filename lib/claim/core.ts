/** Issue #158 - Claim & Checkout, first slice. Pure helpers: phone identity, hashing, money, time, messages. */
import type { Drop } from "../drops/drop";
import { PICKUP_TIMEZONE } from "../drops/drop";

/* ---------- messages (exact strings from the Issue) ---------- */
export const MSG = {
  phone: "Enter a valid US mobile number.",
  name: "Enter your first name.",
  codeMissing: "Enter the 6-digit code we sent to your phone.",
  codeWrong: "That code is incorrect. Try again.",
  codeExpired: "That code has expired. Request a new code.",
  location: "Confirm your pickup city before claiming.",
  expiredHold: "No longer held — check availability",
  soldOut: "Sold out",
  raceLost: "Sorry — this Drop just sold out",
  notLive: "This Drop is not live yet.",
  ended: "This Drop has ended.",
  offerChanged: "This offer changed since you held it. Review the updated offer before paying.",
  outage: "Payments are down — your card has not been charged. Try again in a few minutes.",
  declined: "Payment failed — your card was not charged. Your hold is still active.",
  requiresAction: "Additional verification is required to complete payment.",
  checking: "Checking your payment — do not pay again.",
  unconfirmed: "We could not confirm this payment yet. Do not pay again; we will update this page.",
  paid: "Claim confirmed — show your QR code at pickup.",
  backingUnavailable: "Claiming is unavailable in this browser — please try another browser.",
  backingCorrupt: "Saved claim data could not be read — claiming is paused.",
  refunded: "Refund recorded — this QR code is no longer valid.",
  storeForged: "Cannot save: paid order has no confirmed payment.",
  storeSoldOut: "Cannot save: this Drop is sold out.",
  storeTransition: "Cannot save: invalid order state change.",
  quantity: "Choose a quantity.",
  storeQuantity: "Cannot save: quantity must be a whole number of at least 1.",
  storePrice: "Cannot save: price and total must match the Drop price times quantity.",
  storeBinding: "Cannot save: the order does not match the published offer or the customer.",
  storeImmutable: "Cannot save: a paid order's quantity and amount cannot change.",
  previewBanner: "Preview only — text-code verification and payments are not connected yet, so claims cannot be completed here.",
  previewNoCode: "Text-code verification is not connected in this preview, so no code can be sent yet.",
  storeTerms: "Cannot save: terms acceptance is incomplete.",
  storeKey: "Cannot save: this claim was already submitted.",
  storeCode: "Cannot save: that pickup code is already in use.",
  storeEvent: "Cannot save: the payment event has no payment reference.",
  storeRefOwned: "Cannot save: that payment already funds another order.",
  storeExpired: "Cannot save: the hold ended before the payment was recorded.",
  storeMalformed: "Cannot save: the order record is incomplete.",
} as const;
export const capMessage = (cap: number) => `Limit ${cap} per customer for this Drop`;
export const heldMessage = (seconds: number) => `Held for you for ${clockText(seconds)} — complete payment to keep them`;
export const clockText = (seconds: number) => { const s = Math.max(0, Math.ceil(seconds)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

/* ---------- phone identity (UC-382) ---------- */
/** Any common US format -> "+1XXXXXXXXXX"; null when it is not a plausible US mobile number. */
export function normalizePhone(raw: string): string | null {
  if (!/^[+\d\s().-]+$/.test(raw.trim())) return null;
  let d = raw.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  if (d.length !== 10) return null;
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(d)) return null;
  return `+1${d}`;
}

/* ---------- sha-256, synchronous, so the same code runs in the browser and in tests ---------- */
const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
export function sha256Hex(text: string): string {
  const bytes = Array.from(new TextEncoder().encode(text));
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bitLen >>> (i * 8)) & 0xff);
  const h = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < bytes.length; off += 64) {
    const w = new Array<number>(64);
    for (let i = 0; i < 16; i++) w[i] = ((bytes[off + 4 * i] << 24) | (bytes[off + 4 * i + 1] << 16) | (bytes[off + 4 * i + 2] << 8) | bytes[off + 4 * i + 3]) | 0;
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
  }
  return h.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
}
/** UC-382: customers are looked up by this hash; the plain number is never a key, URL part, or log line. */
export const hashPhone = (e164: string) => sha256Hex(`hellodrop:phone:${e164}`);
export const hashToken = (token: string) => sha256Hex(`hellodrop:token:${token}`);

export function randomHex(bytes: number): string {
  const a = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export function randomPickupCode(): string {
  const a = new Uint8Array(6);
  globalThis.crypto.getRandomValues(a);
  return Array.from(a, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

/* ---------- money: integer cents only ---------- */
export const FEE_PERCENT = 15;
export type Money = { grossCents: number; feeCents: number; restaurantDueCents: number };
/** 15% HelloDrop fee, rounded half-up; the two parts always sum exactly to the gross. */
export function splitMoney(grossCents: number): Money {
  if (!Number.isInteger(grossCents) || grossCents < 0) throw new Error("money must be whole cents");
  const feeCents = Math.floor((grossCents * FEE_PERCENT + 50) / 100);
  return { grossCents, feeCents, restaurantDueCents: grossCents - feeCents };
}

/* ---------- time: stored in UTC, shown in the restaurant timezone ---------- */
const ZONE = new Intl.DateTimeFormat("en-US", { timeZone: PICKUP_TIMEZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
/** The UTC instant (ms) of a wall-clock date + time in America/Chicago. */
export function zonedToUtcMs(date: string, time: string): number {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  for (const offsetMin of [300, 360]) { // CDT then CST
    const t = wall + offsetMin * 60000;
    const p = Object.fromEntries(ZONE.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    if (Number(p.year) === y && Number(p.month) === mo && Number(p.day) === d && Number(p.hour) === h && Number(p.minute) === mi) return t;
  }
  throw new Error("time does not exist in the pickup timezone");
}
const clock12 = (time: string) => { const [h, m] = time.split(":").map(Number); return { text: `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")}`, mer: h < 12 ? "AM" : "PM" }; };
/** "2:00 PM" */
export const timeLabel = (time: string) => { const c = clock12(time); return `${c.text} ${c.mer}`; };
/** "5:00–8:00 PM" (one meridiem when both ends share it) */
export function windowLabel(start: string, end: string): string {
  const a = clock12(start), b = clock12(end);
  return a.mer === b.mer ? `${a.text}–${b.text} ${b.mer}` : `${a.text} ${a.mer}–${b.text} ${b.mer}`;
}
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Thu, Dec 17" */
export function dateLabel(date: string): string {
  const [y, mo, d] = date.split("-").map(Number);
  return `${DAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()]}, ${MONTHS[mo - 1]} ${d}`;
}
/** "Thu, Dec 17, 5:00–8:00 PM" */
export const pickupLabel = (d: Pick<Drop, "pickupDate" | "pickupStart" | "pickupEnd">) => `${dateLabel(d.pickupDate)}, ${windowLabel(d.pickupStart, d.pickupEnd)}`;
export const termsText = (d: Pick<Drop, "pickupDate" | "pickupStart" | "pickupEnd">) => `Limited Drop • Pickup ${pickupLabel(d)} only • Unclaimed bundles expire after the pickup window closes.`;
export const mismatchMessage = (city: string, d: Pick<Drop, "pickupDate" | "pickupStart" | "pickupEnd">) => `This Drop is in ${city}. Pickup is ${pickupLabel(d)}.`;
export const paidMessage = (d: Pick<Drop, "pickupDate" | "pickupStart" | "pickupEnd">) => `Paid — pickup ${pickupLabel(d)}.`;
export const closedMessage = (d: Pick<Drop, "cutoffTime">) => `Claims closed at ${timeLabel(d.cutoffTime)}.`;
export const dollars = (cents: number) => `$${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;

/** Per-Drop claim configuration. PROPOSED numbers live here, never in logic (open items 20, 32). */
export type ClaimTerms = {
  /** per-customer cap across paid + live-held units (UC-404 proposes 3, max 4) */
  perCustomerCap: number;
  /** hold duration in minutes (UC-405 proposes 10) */
  holdMinutes: number;
  /** pickup city shown in the mismatch warning, and the ZIPs that count as a match */
  city: string;
  zips: string[];
};
export const pickupStartMs = (d: Drop) => zonedToUtcMs(d.pickupDate, d.pickupStart);
export const pickupEndMs = (d: Drop) => zonedToUtcMs(d.pickupDate, d.pickupEnd);
export const cutoffMs = (d: Drop) => zonedToUtcMs(d.cutoffDate, d.cutoffTime);
