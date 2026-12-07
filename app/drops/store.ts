import { EMPTY_TIMING, MATERIAL_KEYS, PICKUP_TIMEZONE, TIMING_KEYS, moneyPatchErrors, servesError, timingErrors, type Drop } from "../../lib/drops/drop";

export const DROPS_KEY = "hellodrop.drops.v1";

export function loadDrops(): Drop[] {
  try {
    const raw = JSON.parse(localStorage.getItem(DROPS_KEY) || "[]") as Drop[];
    return raw.map((d) => ({ ...d, rev: d.rev ?? 0, mediaUrl: d.mediaUrl ?? "", mediaKind: d.mediaKind ?? "", priceCents: d.priceCents ?? 0, regularPriceCents: d.regularPriceCents ?? 0, maxQty: d.maxQty ?? 0, timezone: d.timezone ?? PICKUP_TIMEZONE, ...Object.fromEntries(TIMING_KEYS.map((k) => [k, d[k] ?? EMPTY_TIMING[k]])) }));
  } catch { return []; }
}
function write(all: Drop[]): void { localStorage.setItem(DROPS_KEY, JSON.stringify(all)); }

const LOCK = "hellodrop.drops.lock";

/** Runs a read-check-write as one transaction across tabs (Web Locks); falls back to direct run if unavailable. */
async function transaction<T>(fn: () => T): Promise<T> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (!locks) return fn();
  return locks.request(LOCK, async () => fn());
}

/** Adds one new record inside a transaction, so another tab's records are never overwritten. */
export function addDrop(d: Drop): Promise<void> {
  return transaction(() => {
    const serr = servesError(d.serves); // UC-644: the store never persists a serves-1 (or unknown) bundle, whoever calls it
    if (serr) throw new Error(serr);
    const terrs = timingErrors(d, { allowDateOnly: true }); // stored records are unpublished drafts; confirm stays strict.
    // the store never persists a nonexistent time, whoever calls it
    if (Object.keys(terrs).length) throw new Error(Object.values(terrs).join("; "));
    write([d, ...loadDrops().filter((x) => x.id !== d.id)]);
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
    const cur = all.find((x) => x.id === (typeof nextOrBuild === "function" ? id : nextOrBuild.id)) ?? null;
    if (!cur || cur.rev !== baseRev) return { ok: false, current: cur };
    // a builder is evaluated INSIDE the lock, so it sees every edit made while this save waited; null = nothing to write
    const next = typeof nextOrBuild === "function" ? nextOrBuild() : nextOrBuild;
    if (!next) return { ok: true, drop: cur };
    // the store enforces identity: the result must be the checked record, or nothing is written
    if (next.id !== cur.id) throw new Error("Refused: the save result is for a different Drop than the one checked");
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
    // a material change to an already-confirmed record voids the confirmation, whoever the caller is
    const changed = MATERIAL_KEYS.some((k) => next[k] !== cur[k]);
    if (cur.restaurantConfirmed && changed) { saved.restaurantConfirmed = false; saved.confirmationVoided = true; }
    write(all.map((x) => (x.id === saved.id ? saved : x)));
    return { ok: true, drop: saved };
  });
}
