/** Issue #75 - Drop record, create-form rules (UC-011-013, UC-020, UC-205, UC-206, UC-704). */

/** UC-704: pickup and dine-in only. Delivery is never a value. */
export const FULFILLMENT_MODES = ["pickup", "dine-in"] as const;
export type FulfillmentMode = (typeof FULFILLMENT_MODES)[number];
/** Only pickup is enabled at launch. */
export const ENABLED_FULFILLMENT_MODES: readonly FulfillmentMode[] = ["pickup"];

/** UC-700: launch is Bundle-only (Non-bundle returns with UC-702). */
export const DROP_TYPES = ["bundle"] as const;
export type DropType = (typeof DROP_TYPES)[number];
export const BUNDLE_SERVES = ["2", "3", "4", "5", "6+"] as const;
export type Serves = (typeof BUNDLE_SERVES)[number];

export type MediaKind = "" | "photo" | "video";
export const MAX_MEDIA_BYTES = 2_000_000;

/** "12.50" / "$12" -> 1250 / 1200 by string arithmetic (no float). null when not a valid amount. */
export function parseMoneyToCents(raw: string): number | null {
  const m = /^\$?(\d{1,7})(?:\.(\d{1,2}))?$/.exec(raw.trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0");
}
export function formatCents(c: number): string {
  return `$${Math.floor(c / 100)}.${String(c % 100).padStart(2, "0")}`;
}
/** Positive whole number, no decimals or signs. */
export function parseQuantity(raw: string): number | null {
  return /^[1-9]\d{0,5}$/.test(raw.trim()) ? Number(raw.trim()) : null;
}
/** UC-595/604: the verifiable singles-vs-bundle saving in cents, from real prices only; 0 when there is none. Never a percentage. */
export function savingCents(d: Pick<Drop, "priceCents" | "regularPriceCents">): number {
  return d.regularPriceCents > d.priceCents ? d.regularPriceCents - d.priceCents : 0;
}

/** Issue #92 (UC-018/019): pickup timing is structured values in one stated timezone, never free text. */
export const PICKUP_TIMEZONE = "America/Chicago";
export const PICKUP_TIMEZONE_LABEL = "Central Time (America/Chicago)";
export const TIMING_KEYS = ["pickupDate", "pickupStart", "pickupEnd", "cutoffDate", "cutoffTime"] as const;
export type TimingKey = (typeof TIMING_KEYS)[number];
export type Timing = Record<TimingKey, string>;
export const EMPTY_TIMING: Timing = { pickupDate: "", pickupStart: "", pickupEnd: "", cutoffDate: "", cutoffTime: "" };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const CHICAGO = new Intl.DateTimeFormat("en-US", { timeZone: PICKUP_TIMEZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
/**
 * True when this local date and time is a real wall-clock time in America/Chicago: the calendar date exists, and
 * the time is not in the spring-forward gap. Fall-back times (which occur twice) are real.
 */
export function existsInPickupZone(date: string, time: string): boolean {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const probe = new Date(wall);
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return false; // Feb 30 etc.
  return [300, 360].some((offsetMin) => { // Chicago is UTC-5 (CDT) or UTC-6 (CST); the wall time must round-trip under one of them
    const parts = Object.fromEntries(CHICAGO.formatToParts(new Date(wall + offsetMin * 60000)).map((p) => [p.type, p.value]));
    return Number(parts.year) === y && Number(parts.month) === mo && Number(parts.day) === d && Number(parts.hour) === h && Number(parts.minute) === mi;
  });
}

/**
 * Errors for a timing set (field -> message). All empty is allowed (no timing yet); otherwise the pickup window
 * (date, start, end) must be complete with end after start, and a cutoff (date, time) must be complete and
 * strictly before pickup start. Values are zero-padded ISO strings, so string comparison is chronological.
 */
export function timingErrors(t: Partial<Timing>, opts: { allowDateOnly?: boolean } = {}): Record<string, string> {
  const v = { ...EMPTY_TIMING, ...t };
  const e: Record<string, string> = {};
  const win = [v.pickupDate, v.pickupStart, v.pickupEnd];
  const cut = [v.cutoffDate, v.cutoffTime];
  if (win.every((x) => !x) && cut.every((x) => !x)) return e;
  // Issue #115: an UNPUBLISHED DRAFT may store a pickup day with no times (and no cutoff). Confirm never passes this option,
  // so confirmDrop still requires the complete window.
  if (opts.allowDateOnly && v.pickupDate && !v.pickupStart && !v.pickupEnd && cut.every((x) => !x)) {
    if (!DATE_RE.test(v.pickupDate) || !existsInPickupZone(v.pickupDate, "12:00")) e.window = "Pickup date or time is not valid";
    return e;
  }
  if (win.some((x) => !x)) e.window = "Choose the pickup date, start time and end time";
  else if (!DATE_RE.test(v.pickupDate) || !TIME_RE.test(v.pickupStart) || !TIME_RE.test(v.pickupEnd)) e.window = "Pickup date or time is not valid";
  else if (!existsInPickupZone(v.pickupDate, v.pickupStart) || !existsInPickupZone(v.pickupDate, v.pickupEnd)) e.window = "That pickup time does not exist on that date in Central Time";
  else if (v.pickupEnd <= v.pickupStart) e.window = "Pickup end time must be after the start time";
  if (cut.some((x) => x) ) {
    if (cut.some((x) => !x)) e.cutoff = "Choose the cutoff date and time";
    else if (!DATE_RE.test(v.cutoffDate) || !TIME_RE.test(v.cutoffTime)) e.cutoff = "Cutoff date or time is not valid";
    else if (!existsInPickupZone(v.cutoffDate, v.cutoffTime)) e.cutoff = "That cutoff time does not exist on that date in Central Time";
    else if (e.window) { /* the window error is already shown; the cutoff cannot be judged until it is fixed */ }
    else if (`${v.cutoffDate}T${v.cutoffTime}` >= `${v.pickupDate}T${v.pickupStart}`) e.cutoff = "Order cutoff must be before the pickup start";
  }
  return e;
}

/** Fields whose change voids a restaurant confirmation (H8 material-change rule, timing included). */
export const MATERIAL_KEYS = ["portion", "serves", "priceCents", "regularPriceCents", "maxQty", ...TIMING_KEYS] as const;

export type Drop = Timing & {
  id: string;
  restaurant: string;
  dishName: string;
  description: string;
  portion: string;
  dropType: DropType;
  serves: Serves;
  fulfillment_mode: FulfillmentMode;
  /** Issue #80 (UC-014): the dish photo or video shown as the hero; "" when none selected. */
  mediaUrl: string;
  mediaKind: MediaKind;
  /** Issue #80 (UC-015/016/017): money is exact integer cents, never a float. */
  priceCents: number;
  regularPriceCents: number;
  maxQty: number;
  status: "draft"; // UC-020: unpublished. Publishing is out of scope (Marshall).
  restaurantConfirmed: boolean;
  confirmationVoided: boolean;
  /** Per-record revision; bumped on every save so a stale tab's edit is detected. */
  rev: number;
  timezone: string;
  /** Issue #115 (UC-167): customer-facing offer copy for an LLM draft; absent on other Drops. */
  offerCopy?: string;
};

export type DropInput = Partial<Timing> & {
  restaurant: string;
  dishName: string;
  description: string;
  portion: string;
  dropType: string;
  serves: string;
  mediaUrl: string;
  mediaKind: string;
  priceText: string;
  regularPriceText: string;
  maxQtyText: string;
};

/** UC-644: the serves-2 floor. Every Drop feeds 2 or more; a serves-1 bundle is refused, from day one. */
export const SERVES_FLOOR_MESSAGE = "A Drop must serve 2 or more people";
export function servesError(serves: string): string | null {
  if (serves === "1") return SERVES_FLOOR_MESSAGE;
  return (BUNDLE_SERVES as readonly string[]).includes(serves) ? null : "Choose how many it serves";
}

export function servesOptions(dropType: string): readonly Serves[] {
  return dropType === "bundle" ? BUNDLE_SERVES : [];
}

/** UC-206: "Bundle · Serves 4" / "Bundle · Serves 6+". */
export function servingLabel(d: Pick<Drop, "dropType" | "serves">): string {
  return `Bundle · Serves ${d.serves}`;
}

/** Returns field -> message; empty when the input may be saved. */
export function validateDrop(i: DropInput): Record<string, string> {
  const e: Record<string, string> = {};
  if (!i.restaurant.trim()) e.restaurant = "Restaurant is required";
  if (!i.dishName.trim()) e.dishName = "Dish name is required";
  if (!i.description.trim()) e.description = "Description is required";
  if (!i.portion.trim()) e.portion = "Exact portion is required";
  if (!(DROP_TYPES as readonly string[]).includes(i.dropType)) e.dropType = "Choose Bundle";
  else if (!servesOptions(i.dropType).includes(i.serves as Serves)) e.serves = servesError(i.serves) ?? "Choose how many it serves";
  if (parseMoneyToCents(i.priceText) === null || parseMoneyToCents(i.priceText) === 0) e.price = "Selling price must be greater than zero";
  if (parseMoneyToCents(i.regularPriceText) === null || parseMoneyToCents(i.regularPriceText) === 0) e.regularPrice = "Verified regular price must be greater than zero";
  if (parseQuantity(i.maxQtyText) === null) e.maxQty = "Maximum quantity must be a whole number of 1 or more";
  if (!["", "photo", "video"].includes(i.mediaKind)) e.media = "Choose a photo or video";
  Object.assign(e, timingErrors(i));
  return e;
}

/** Errors for the money fields present in a patch only: each must be a positive whole number of cents / units. */
export function moneyPatchErrors(p: Partial<Pick<Drop, "priceCents" | "regularPriceCents" | "maxQty">>): Record<string, string> {
  const e: Record<string, string> = {};
  const bad = (v: number | undefined) => v !== undefined && !(Number.isInteger(v) && v > 0);
  if (bad(p.priceCents)) e.price = "Selling price must be greater than zero";
  if (bad(p.regularPriceCents)) e.regularPrice = "Verified regular price must be greater than zero";
  if (bad(p.maxQty)) e.maxQty = "Maximum quantity must be a whole number of 1 or more";
  return e;
}

/** True when every money field is set (an H8 draft stored before these fields existed is not). */
export function moneyComplete(d: Pick<Drop, "priceCents" | "regularPriceCents" | "maxQty">): boolean {
  return Object.keys(moneyPatchErrors({ priceCents: d.priceCents, regularPriceCents: d.regularPriceCents, maxQty: d.maxQty })).length === 0;
}

/** Validates a stored record (every write path: edit and confirm, not just creation). */
export function validateStored(d: Drop): Record<string, string> {
  const e = validateDrop({
    restaurant: d.restaurant, dishName: d.dishName, description: d.description, portion: d.portion,
    dropType: d.dropType, serves: d.serves, mediaUrl: d.mediaUrl, mediaKind: d.mediaKind,
    priceText: Number.isInteger(d.priceCents) ? formatCents(d.priceCents) : "", 
    regularPriceText: Number.isInteger(d.regularPriceCents) ? formatCents(d.regularPriceCents) : "",
    maxQtyText: String(d.maxQty),
  });
  Object.assign(e, timingErrors(d));
  return e;
}

let counter = 0;
/** UC-011 + UC-020: a new Drop always starts as an unpublished draft. */
export function createDrop(i: DropInput): Drop {
  const errors = validateDrop(i);
  if (Object.keys(errors).length) throw new Error(Object.values(errors).join("; "));
  counter += 1;
  return {
    id: `${Date.now().toString(36)}${counter}`,
    restaurant: i.restaurant.trim(),
    dishName: i.dishName.trim(),
    description: i.description.trim(),
    portion: i.portion.trim(),
    dropType: i.dropType as DropType,
    serves: i.serves as Serves,
    fulfillment_mode: "pickup",
    mediaUrl: i.mediaUrl,
    mediaKind: i.mediaKind as MediaKind,
    priceCents: parseMoneyToCents(i.priceText)!,
    regularPriceCents: parseMoneyToCents(i.regularPriceText)!,
    maxQty: parseQuantity(i.maxQtyText)!,
    status: "draft",
    restaurantConfirmed: false,
    confirmationVoided: false,
    rev: 0,
    timezone: PICKUP_TIMEZONE,
    pickupDate: i.pickupDate ?? "", pickupStart: i.pickupStart ?? "", pickupEnd: i.pickupEnd ?? "",
    cutoffDate: i.cutoffDate ?? "", cutoffTime: i.cutoffTime ?? "",
  };
}

/** UC-013 + Issue #80: a portion, serves, selling-price, regular-price or quantity change after restaurant confirmation voids the confirmation. */
export function editDrop(d: Drop, patch: Partial<Pick<Drop, "portion" | "serves" | "dishName" | "description" | "priceCents" | "regularPriceCents" | "maxQty"> & Partial<Timing>>): Drop {
  const next = { ...d, ...patch };
  // Only the money fields being changed are checked, so a draft stored before they existed stays editable
  // and can be completed field by field (or all together); confirmDrop still requires a complete record.
  const errs = moneyPatchErrors({ priceCents: patch.priceCents, regularPriceCents: patch.regularPriceCents, maxQty: patch.maxQty });
  if (patch.serves !== undefined) { const se = servesError(patch.serves); if (se) errs.serves = se; }
  if (TIMING_KEYS.some((k) => patch[k] !== undefined)) Object.assign(errs, timingErrors(next));
  if (Object.keys(errs).length) throw new Error(Object.values(errs).join("; "));
  const material = MATERIAL_KEYS.some((k) => patch[k] !== undefined && patch[k] !== d[k]);
  if (material && d.restaurantConfirmed) {
    next.restaurantConfirmed = false;
    next.confirmationVoided = true;
  }
  return next;
}

export function confirmDrop(d: Drop): Drop {
  const errs = validateStored(d);
  if (Object.keys(errs).length) throw new Error(Object.values(errs).join("; "));
  return { ...d, restaurantConfirmed: true, confirmationVoided: false };
}

/** Issue #115: id that cannot collide across tabs created in the same millisecond. */
function uniqueId(): string {
  return `${Date.now().toString(36)}${counter++}${Math.random().toString(36).slice(2, 10)}`;
}

export type DraftDropInput = Partial<Timing> & {
  restaurant: string; dishName: string; description: string; offerCopy: string; serves: string;
  mediaUrl: string; mediaKind: MediaKind; priceCents: number; regularPriceCents: number;
};

/**
 * Issue #115 (UC-166): an unpublished draft that may be incomplete: no price (0), no portion, no quantity and a
 * date-only pickup are all allowed to STORE. Nothing is invented to fill them; confirmDrop (validateStored) still
 * refuses the record until they are complete. The serves-2 floor and real timing still apply.
 */
export function createDraftDrop(i: DraftDropInput): Drop {
  const errors: Record<string, string> = {};
  if (!i.restaurant.trim()) errors.restaurant = "Restaurant is required";
  if (!i.dishName.trim()) errors.dishName = "Dish name is required";
  const se = servesError(i.serves); if (se) errors.serves = se;
  Object.assign(errors, timingErrors(i, { allowDateOnly: true }));
  if (Object.keys(errors).length) throw new Error(Object.values(errors).join("; "));
  return {
    id: uniqueId(),
    restaurant: i.restaurant.trim(), dishName: i.dishName.trim(), description: i.description.trim(), offerCopy: i.offerCopy,
    portion: "", dropType: "bundle", serves: i.serves as Serves, fulfillment_mode: "pickup",
    mediaUrl: i.mediaUrl, mediaKind: i.mediaKind,
    priceCents: i.priceCents, regularPriceCents: i.regularPriceCents, maxQty: 0,
    status: "draft", restaurantConfirmed: false, confirmationVoided: false, rev: 0, timezone: PICKUP_TIMEZONE,
    pickupDate: i.pickupDate ?? "", pickupStart: i.pickupStart ?? "", pickupEnd: i.pickupEnd ?? "",
    cutoffDate: i.cutoffDate ?? "", cutoffTime: i.cutoffTime ?? "",
  };
}
