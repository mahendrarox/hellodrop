/**
 * Issue #147 (Marshall M1; UC-061, UC-067, UC-068, UC-070, UC-399, UC-400): the two human publish gates.
 * Nothing publishes until the restaurant has confirmed the EXACT offer and the operator has authorized publish.
 * Loading a link, reading a message or doing nothing is never acceptance: only an explicit accept records one.
 */
import type { Drop } from "./drop";

export const CONFIRM_CHANNELS = ["link", "board", "phone"] as const;
export type ConfirmChannel = (typeof CONFIRM_CHANNELS)[number];

export type Confirmation = {
  dropId: string; restaurant: string; actor: string; at: string; channel: ConfirmChannel;
  /** Who recorded it: the restaurant itself (offer link), or the operator logging a phone call. */
  role: "restaurant" | "operator";
  /** Hash of price, quantity, pickup window, video and dish/portion as confirmed (UC-400). */
  fingerprint: string;
  /** The offer version this accept was made against (equals the fingerprint it covers). */
  offerVersion: string;
  /** Phone confirmations only: the restaurant person who gave it, recorded apart from the operator actor. */
  callerName?: string;
};
export type Rejection = {
  dropId: string; restaurant: string; actor: string; at: string; channel: ConfirmChannel; role: "restaurant" | "operator"; reason: string; callerName?: string;
};
export type Authorization = { actor: string; at: string; fingerprint: string };

export const MSG = {
  awaitingConfirmation: "Cannot publish: awaiting restaurant confirmation.",
  awaitingAuthorization: "Cannot publish: awaiting operator authorization.",
  rejected: "Cannot publish: this Drop was rejected.",
  notSubmittedPublish: "Cannot publish: this Drop has not been submitted to the restaurant.",
  notSubmittedConfirm: "Cannot confirm: this Drop has not been submitted to the restaurant.",
  notSubmittedAuthorize: "Cannot authorize: this Drop has not been submitted to the restaurant.",
  saveForged: "Cannot save: the confirmation does not match this offer.",
  saveAuthNoConfirmation: "Cannot save: authorization without a valid restaurant confirmation.",
  saveOperatorRecorded: "Cannot save: an operator-recorded confirmation must be phone-logged with the caller's name.",
  saveDeclineNoReason: "Cannot save: the decline record is missing its reason.",
  saveGateInvalid: "Cannot save: the gate records on this Drop do not validate.",
  publishGateInvalid: "Cannot publish: the gate records on this Drop do not validate.",
  declineStale: "Cannot record the decline: this offer changed since it was displayed.",
  authorizeStale: "Cannot authorize: this offer changed since it was displayed.",
  authorizeGateInvalid: "Cannot authorize: the gate records on this Drop do not validate.",
  phoneNameRequired: "Enter the name of the person who confirmed or declined.",
} as const;
export const STATE_LABEL = {
  notConfirmed: "Not yet confirmed by restaurant",
  confirmed: "Confirmed — awaiting operator authorization",
  authorized: "Authorized — ready to publish",
  rejected: "Rejected — returned for correction",
} as const;

/** The server-assigned clock. A client-supplied timestamp is never read. */
let clock: () => Date = () => new Date();
export function setGateClock(c: (() => Date) | null): void { clock = c ?? (() => new Date()); }

/** Two independent 32-bit FNV-1a passes over the canonical offer, as a 16-hex-digit string. */
function hash(s: string): string {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0xdeadbeef;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x85ebca6b) >>> 0;
    b = ((b << 13) | (b >>> 19)) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}
/**
 * UC-400: price, quantity, pickup window, video, dish/portion, plus (Issue #149) regular price, serves and order
 * cutoff: terms the restaurant is confirming. Nothing else (an operator note does not change it).
 */
export function offerFingerprint(d: Drop): string {
  const v = d.mediaKind === "video" ? d.mediaUrl : "";
  return hash(JSON.stringify([d.priceCents, d.maxQty, d.pickupDate, d.pickupStart, d.pickupEnd, v, d.dishName, d.portion, d.regularPriceCents, d.serves, d.cutoffDate, d.cutoffTime]));
}
/** The version a confirm link carries. */
export const offerVersion = offerFingerprint;

/** UC-061: submit for review; a corrected draft is resubmitted the same way and leaves the rejected state. */
export function submitDrop(d: Drop): Drop {
  const { rejection: _r, ...rest } = d;
  return { ...rest, submitted: true };
}

type Who = { actor: string; channel: ConfirmChannel; offerVersion: string; role?: "restaurant" | "operator"; callerName?: string };

/** Voids both gates (used on any change that no longer matches the confirmed offer). */
export function voidGates(d: Drop): Drop {
  const { confirmation: _c, authorization: _a, ...rest } = d;
  return { ...rest, restaurantConfirmed: false };
}

/** The confirmation if it still covers the offer as it is now; else null. */
export function validConfirmation(d: Drop): Confirmation | null {
  const c = d.confirmation;
  return c && d.restaurantConfirmed && c.fingerprint === offerFingerprint(d) && c.offerVersion === c.fingerprint ? c : null;
}
export function validAuthorization(d: Drop): Authorization | null {
  const a = d.authorization;
  return a && validConfirmation(d) && a.fingerprint === offerFingerprint(d) ? a : null;
}

function checkWho(w: Who): { actor: string; role: "restaurant" | "operator" } {
  const actor = (w.actor ?? "").trim();
  if (!actor) throw new Error("Refused: an accept with no actor is not an accept");
  if (!(w.offerVersion ?? "").trim()) throw new Error("Refused: an accept with no offer version is not an accept");
  if (!(CONFIRM_CHANNELS as readonly string[]).includes(w.channel)) throw new Error("Refused: unknown confirmation channel");
  const role = w.role === "operator" ? "operator" : "restaurant";
  if (role === "operator") {
    if (w.channel !== "phone") throw new Error("Refused: an operator can record a restaurant confirmation only as a phone-logged one");
    if (!(w.callerName ?? "").trim()) throw new Error("Refused: a phone confirmation needs the caller's name");
  } else if (w.channel === "phone") throw new Error("Refused: only the operator logs a phone confirmation");
  return { actor, role };
}

/** UC-067/UC-399/UC-400: record an explicit accept of the exact offer. The timestamp is ours; any client `at` is ignored. */
export function recordConfirmation(d: Drop, w: Who): Drop {
  const { actor, role } = checkWho(w);
  if (!d.submitted) throw new Error(MSG.notSubmittedConfirm);
  if (d.rejection) throw new Error("Refused: this Drop was rejected; correct it and resubmit first");
  const fp = offerFingerprint(d);
  if (w.offerVersion !== fp) throw new Error("Refused: this accept is for an older version of the offer");
  const c: Confirmation = { dropId: d.id, restaurant: d.restaurant, actor, at: clock().toISOString(), channel: w.channel, role, fingerprint: fp, offerVersion: w.offerVersion };
  if (w.channel === "phone") c.callerName = (w.callerName ?? "").trim();
  const { authorization: _a, ...rest } = d;
  return { ...rest, confirmation: c, restaurantConfirmed: true, confirmationVoided: false };
}

/** UC-068: a decline records its reason and returns the draft for correction. */
export function recordRejection(d: Drop, w: Omit<Who, "offerVersion"> & { reason: string; offerVersion?: string }): Drop {
  const actor = (w.actor ?? "").trim();
  const reason = (w.reason ?? "").trim();
  if (!actor) throw new Error("Refused: a decline with no actor is not recorded");
  if (!reason) throw new Error("Refused: a decline needs a reason");
  if (w.role === "operator" ? w.channel !== "phone" || !(w.callerName ?? "").trim() : w.channel === "phone") throw new Error("Refused: only the operator logs a phone decline, with the caller's name");
  const r: Rejection = { dropId: d.id, restaurant: d.restaurant, actor, at: clock().toISOString(), channel: w.channel, role: w.role === "operator" ? "operator" : "restaurant", reason };
  if (w.channel === "phone") r.callerName = (w.callerName ?? "").trim();
  return { ...voidGates(d), rejection: r, confirmationVoided: false };
}

/** The operator's authorization: refused unless the restaurant's confirmation still covers the current offer. */
export function authorizeDrop(d: Drop, actor: string): Drop {
  if (!actor?.trim()) throw new Error("Refused: an authorization needs the operator's name");
  if (d.rejection) throw new Error(MSG.rejected);
  if (!d.submitted) throw new Error(MSG.notSubmittedAuthorize);
  // the same well-formedness rule as every other surface that acts on a gate record, never a weaker re-derivation
  if (!gateRecordsWellFormed(d)) throw new Error(MSG.authorizeGateInvalid);
  if (!validConfirmation(d)) throw new Error("Refused: the restaurant has not confirmed this offer");
  return { ...d, authorization: { actor: actor.trim(), at: clock().toISOString(), fingerprint: offerFingerprint(d) } };
}

export type PublishCheck = { ok: true } | { ok: false; reason: string };
/** UC-070: publish is blocked until every approval condition holds, judged on the offer as it is now. */
export function publishCheck(d: Drop): PublishCheck {
  // publish is the last gate and the read path is unvalidated: judge the complete gate records here, not the store's word
  if (!gateRecordsWellFormed(d)) return { ok: false, reason: MSG.publishGateInvalid };
  if (d.rejection) return { ok: false, reason: MSG.rejected };
  if (!d.submitted) return { ok: false, reason: MSG.notSubmittedPublish };
  if (!validConfirmation(d)) return { ok: false, reason: MSG.awaitingConfirmation };
  if (!validAuthorization(d)) return { ok: false, reason: MSG.awaitingAuthorization };
  return { ok: true };
}
/** Refuses in code until both gates have passed. Returns the published record (persisting it is not part of this slice). */
export function publishDrop(d: Drop): Drop {
  const c = publishCheck(d);
  if (!c.ok) throw new Error(c.reason);
  return { ...d, published: true };
}

/** What the draft shows for its gate state. */
export function gateLabel(d: Drop): string {
  if (!gateRecordsWellFormed(d)) return STATE_LABEL.notConfirmed; // a malformed stored record never reads as Confirmed
  if (d.rejection) return STATE_LABEL.rejected;
  if (validAuthorization(d)) return STATE_LABEL.authorized;
  if (validConfirmation(d)) return STATE_LABEL.confirmed;
  return STATE_LABEL.notConfirmed;
}

/** Loading a confirm link only reads: it shows the offer and the version; it never records anything. */
export function openConfirmLink(d: Drop | undefined, version: string | null): { valid: boolean; drop?: Drop } {
  if (!d || !version) return { valid: false };
  return { valid: true, drop: d };
}
export function confirmLinkPath(d: Drop): string { return `/studio/confirm?drop=${encodeURIComponent(d.id)}&v=${offerVersion(d)}`; }

const ROLES = ["restaurant", "operator"];
const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const validTime = (v: unknown): boolean => typeof v === "string" && v.trim() !== "" && !Number.isNaN(Date.parse(v));
const isBool = (v: unknown): boolean => v === undefined || typeof v === "boolean";

/**
 * The ONE role/channel/caller rule for every gate record that persists (confirmation and rejection alike):
 * an operator records a restaurant gate by phone, with the caller's name; a restaurant record comes over the
 * confirm link and never carries a caller name. The board channel is valid for neither at save (it stays
 * record-level in the gate functions until restaurant auth exists).
 */
function roleChannelCallerOk(g: { role: unknown; channel: unknown; callerName?: unknown }): boolean {
  if (g.callerName !== undefined && typeof g.callerName !== "string") return false;
  if (g.role === "operator") return g.channel === "phone" && nonEmpty(g.callerName);
  if (g.role === "restaurant") return g.channel === "link" && g.callerName === undefined;
  return false;
}

/**
 * The invariant: a gate record persists only if the gate functions could have produced it on this Drop.
 * Whole-record shape and cross-field consistency (not the role/channel/caller rule and not the specific refusals,
 * which are judged after it). `onOffer` also binds the records to the offer as it is now; publishCheck leaves that
 * to its own fingerprint comparison so a changed offer reads "awaiting confirmation", not "malformed".
 */
function gateShapeValid(d: Drop, onOffer: boolean): boolean {
  const c = d.confirmation, a = d.authorization, r = d.rejection;
  // the three state flags are real booleans, never a truthy string or number
  if (!isBool(d.submitted) || !isBool(d.restaurantConfirmed) || !isBool(d.confirmationVoided)) return false;
  // a rejection voids both gates and a rejected draft cannot be confirmed or authorized: the three never coexist
  if (r && (c || a)) return false;
  // confirming and authorizing both need the Drop to have been submitted (UC-061)
  if ((c || a) && d.submitted !== true) return false;
  // the gate functions set the confirmed flag together with the confirmation, and clear it with the record
  if (c && d.restaurantConfirmed !== true) return false;
  if (d.restaurantConfirmed === true && !c) return false;
  // a voided flag means the records were cleared: it never sits beside a gate record
  if (d.confirmationVoided === true && (c || a || r)) return false;
  for (const g of [c, r]) {
    if (!g) continue;
    if (typeof g !== "object") return false;
    if (g.dropId !== d.id) return false;
    if (g.restaurant !== d.restaurant) return false;
    if (!nonEmpty(g.actor)) return false;
    if (!ROLES.includes(g.role)) return false;
    if (!(CONFIRM_CHANNELS as readonly string[]).includes(g.channel)) return false;
    if (!validTime(g.at)) return false;
    if (g.callerName !== undefined && typeof g.callerName !== "string") return false;
    if (g === r && typeof r.reason !== "string") return false;
  }
  if (c && !nonEmpty(c.fingerprint)) return false;
  if (c && onOffer && c.offerVersion !== offerVersion(d)) return false;
  if (a) {
    if (typeof a !== "object" || !nonEmpty(a.actor) || !validTime(a.at) || !nonEmpty(a.fingerprint)) return false;
  }
  return true;
}

/** True when the Drop's gate records are complete and consistent; publishCheck uses it so it never trusts the store. */
export function gateRecordsWellFormed(d: Drop): boolean {
  if (!gateShapeValid(d, false)) return false;
  if (d.confirmation && !roleChannelCallerOk(d.confirmation)) return false;
  if (d.rejection && !roleChannelCallerOk(d.rejection)) return false;
  if (d.rejection && !nonEmpty(d.rejection.reason)) return false;
  return true;
}

/**
 * Store-level check on every write, whoever calls it: a gate record that could not have come from the gate
 * functions is refused, so a forged or hand-built record never persists. Returns the refusal, or null.
 */
export function gateRecordError(d: Drop): string | null {
  if (!gateShapeValid(d, true)) return MSG.saveGateInvalid;
  const c = d.confirmation;
  if (c) {
    if (c.fingerprint !== offerFingerprint(d)) return MSG.saveForged;
    if (!roleChannelCallerOk(c)) return MSG.saveOperatorRecorded;
  }
  if (d.rejection && !roleChannelCallerOk(d.rejection)) return MSG.saveGateInvalid;
  if (d.authorization && !(c && d.restaurantConfirmed && d.authorization.fingerprint === offerFingerprint(d))) return MSG.saveAuthNoConfirmation;
  if (d.rejection && !(d.rejection.reason ?? "").trim()) return MSG.saveDeclineNoReason;
  return null;
}
