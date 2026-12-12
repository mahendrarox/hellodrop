import { gateRecordError, offerFingerprint } from "../../../lib/drops/gates";
import { EMPTY_TIMING, PUBLISHED_REFUSAL, materialChanged, validateStored, PICKUP_TIMEZONE, TIMING_KEYS, moneyPatchErrors, servesError, timingErrors, type Drop } from "../../../lib/drops/drop";

export const DROPS_KEY = "hellodrop.drops.v1";

export function loadDrops(): Drop[] {
  try {
    const raw = JSON.parse(localStorage.getItem(DROPS_KEY) || "[]") as Drop[];
    // a legacy draft carrying only the confirmed flag (no confirmation record) loads as not confirmed, so it can be
    // submitted and edited without a material edit first; every other field is left exactly as stored
    return raw.map((d) => (d.restaurantConfirmed === true && !d.confirmation ? { ...d, restaurantConfirmed: false } : d)).map((d) => ({ ...d, rev: d.rev ?? 0, mediaUrl: d.mediaUrl ?? "", mediaKind: d.mediaKind ?? "", priceCents: d.priceCents ?? 0, regularPriceCents: d.regularPriceCents ?? 0, maxQty: d.maxQty ?? 0, timezone: d.timezone ?? PICKUP_TIMEZONE, ...Object.fromEntries(TIMING_KEYS.map((k) => [k, d[k] ?? EMPTY_TIMING[k]])) }));
  } catch { return []; }
}
function write(all: Drop[]): void { localStorage.setItem(DROPS_KEY, JSON.stringify(all)); }

const LOCK = "hellodrop.drops.lock";

export const NO_LOCKS_REFUSAL = "Refused: this browser cannot save safely across tabs (Web Locks unavailable)";

/**
 * Runs a read-check-write as one transaction across tabs (Web Locks). Without Web Locks, a browser context (another tab
 * may share the storage) is REFUSED: two tabs could read the same list before either writes and lose a draft. Outside a
 * browser (one synchronous JS thread, no other tab) the run is itself atomic.
 */
async function transaction<T>(fn: () => T): Promise<T> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (locks) return locks.request(LOCK, async () => fn());
  if (typeof window !== "undefined") throw new Error(NO_LOCKS_REFUSAL);
  return fn();
}

const SCALAR_KEYS = ["id", "restaurant", "dishName", "description", "offerCopy", "operatorNote", "submitted", "published", "portion", "dropType", "serves", "fulfillment_mode", "mediaUrl", "mediaKind", "priceCents", "regularPriceCents", "maxQty", "status", "restaurantConfirmed", "confirmationVoided", "rev", "timezone", ...TIMING_KEYS] as const;
/**
 * The canonical record: the store's OWN plain copy of the permitted fields, each read from the caller's object exactly
 * once. Every check and every serialization works on this object, never on the caller's, so a getter cannot answer one
 * way at the check and another at the write. An absent field stays absent.
 */
export function plainRecord(input: Drop): Drop {
  const src = input as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of SCALAR_KEYS) { const v = src[k]; if (v !== undefined) out[k] = v; }
  for (const k of ["confirmation", "authorization", "rejection"] as const) { const v = src[k]; if (v && typeof v === "object") out[k] = { ...(v as object) }; } // Issue #147 gate records
  return out as unknown as Drop;
}

/** Checks every write path shares: published, money, serves, timing (date-only draft allowed), and a confirmed record must be one confirmDrop would accept. */
function checkRecord(d: Drop): void {
  if (d.published === true) throw new Error(PUBLISHED_REFUSAL); // create, save or patch, confirmed or not
  const serr = servesError(d.serves); // UC-644: the store never persists a serves-1 (or unknown) bundle, whoever calls it
  if (serr) throw new Error(serr);
  // zero means "not set yet" (a draft); anything else must be a positive whole number
  for (const v of [d.priceCents, d.regularPriceCents, d.maxQty]) if (v !== 0 && !(Number.isInteger(v) && v > 0)) throw new Error("Refused: money and quantity must be whole positive numbers");
  const terrs = timingErrors(d, { allowDateOnly: true }); // the store never persists a nonexistent time, whoever calls it
  if (Object.keys(terrs).length) throw new Error(Object.values(terrs).join("; "));
  const gerr = gateRecordError(d); // Issue #149: gate records are validated on every write, whoever calls it
  if (gerr) throw new Error(gerr);
  if (d.restaurantConfirmed) {
    const cerrs = validateStored(d); // no store entry point persists a confirmed record that confirmDrop would refuse
    if (Object.keys(cerrs).length) throw new Error(`Refused: a confirmed Drop must be complete. ${Object.values(cerrs).join("; ")}`);
  }
}

/**
 * Adds a new record without ever replacing an existing one. A duplicate id is retried with a fresh id from
 * `newId` inside the same transaction, or rejected when none is given or retries run out. Returns the stored record.
 */
export function addDropUnique(d: Drop, newId?: () => string): Promise<Drop> {
  return transaction(() => {
    let rec = plainRecord(d);
    const all = loadDrops();
    for (let i = 0; all.some((x) => x.id === rec.id); i++) {
      if (!newId || i >= 5) throw new Error("Refused: a Drop with this id already exists");
      rec = { ...rec, id: newId() };
    }
    checkRecord(rec);
    write([rec, ...all]);
    return rec;
  });
}

/** Adds one new record inside a transaction, so another tab's records are never overwritten. */
export function addDrop(d: Drop): Promise<void> {
  return transaction(() => {
    const rec = plainRecord(d);
    checkRecord(rec);
    write([rec, ...loadDrops().filter((x) => x.id !== rec.id)]);
  });
}

export type SaveResult = { ok: true; drop: Drop } | { ok: false; current: Drop | null };

/**
 * Persists ONE record atomically: the revision check and the write happen
 * inside one cross-tab lock, over the freshest stored list, replacing only
 * this record. `baseRev` is the revision the edit began from; if the stored
 * record has moved on the edit is rejected, never silently applied.
 */
export function saveDrop(nextOrBuild: Drop | (() => Drop | null), baseRev: number, id?: string): Promise<SaveResult> {
  return transaction<SaveResult>(() => {
    const all = loadDrops();
    const given = typeof nextOrBuild === "function" ? null : plainRecord(nextOrBuild);
    const cur = all.find((x) => x.id === (given ? given.id : id)) ?? null;
    if (!cur || cur.rev !== baseRev) return { ok: false, current: cur };
    // a builder is evaluated INSIDE the lock, so it sees every edit made while this save waited; null = nothing to write
    const built = typeof nextOrBuild === "function" ? nextOrBuild() : null;
    const next = given ?? (built ? plainRecord(built) : null);
    if (!next) return { ok: true, drop: cur };
    // the store enforces identity: the result must be the checked record, or nothing is written
    if (next.id !== cur.id) throw new Error("Refused: the save result is for a different Drop than the one checked");
    if (next.published === true) throw new Error(PUBLISHED_REFUSAL); // refused before anything is written
    const errs = moneyPatchErrors({
      priceCents: next.priceCents !== cur.priceCents ? next.priceCents : undefined,
      regularPriceCents: next.regularPriceCents !== cur.regularPriceCents ? next.regularPriceCents : undefined,
      maxQty: next.maxQty !== cur.maxQty ? next.maxQty : undefined,
    });
    if (Object.keys(errs).length) throw new Error(Object.values(errs).join("; "));
    // the store never persists a nonexistent time: judged on the RESULTING record, on every write, whatever fields changed.
    // A legacy invalid draft can still be corrected (its next has valid timing); anything that leaves it invalid is refused.
    const terrs = timingErrors(next, { allowDateOnly: true });
    if (Object.keys(terrs).length) throw new Error(Object.values(terrs).join("; "));
    const serr = servesError(next.serves); if (serr) throw new Error(serr); // on the RESULTING record, every write
    const saved = { ...next, id: cur.id, rev: baseRev + 1 };
    // a material change (offer copy included) to an already-confirmed record voids the confirmation, whoever the caller is
    if (cur.restaurantConfirmed && (materialChanged(next, cur) || offerFingerprint(next) !== offerFingerprint(cur))) { saved.restaurantConfirmed = false; saved.confirmationVoided = true; delete saved.confirmation; delete saved.authorization; }
    // the RESULTING record: a confirmed one must be complete (a date-only draft can never be saved as confirmed)
    const gerr = gateRecordError(saved); // after the void rule: a stale confirmation on a changed offer is voided, a forged one is refused
    if (gerr) throw new Error(gerr);
    if (saved.restaurantConfirmed) checkRecord(saved);
    write(all.map((x) => (x.id === saved.id ? saved : x)));
    return { ok: true, drop: saved };
  });
}
