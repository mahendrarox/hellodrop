/**
 * Scout shortlist: pure logic (no network, no writes).
 * Requirements: Issue #23 (S-01..S-09). Cuisine list per UC-466; city
 * hierarchy State > Metroplex > Sub-city per UC-195 / UC-196.
 */

export const CUISINES = ["Indian", "Pizza", "Thai", "Mexican", "Chinese", "Other"] as const;

/** State > Metroplex > Sub-city. Only the first slice's area is known. */
export const AREAS: ReadonlyArray<{ state: string; metroplex: string; subCity: string }> = [
  { state: "Texas", metroplex: "Dallas-Fort Worth Metroplex", subCity: "Frisco" },
];

export const SHORTLIST_SIZE = 10;

export interface Cited<T> { value: T; sourceUrl: string }
export interface RedFlag { kind: string; evidence: string; sourceUrl: string }
/** Every factual claim in a pitch carries its own source URL. */
export interface PitchClaim { text: string; sourceUrl: string }
export interface Pitch { claims: PitchClaim[] }
export interface Candidate {
  name: string;
  cuisine: string;
  rating: Cited<number>;
  reviewVolume: Cited<number>;
  takeout: { fit: boolean; evidence: string; sourceUrl: string };
  redFlags: RedFlag[];
  /** Recent 1-star reviews counted on the cited listing (Issue #55). */
  recentOneStarReviews?: { count: number; sourceUrl: string };
  pitch: Pitch;
  permanentlyClosed?: { verified: boolean; sourceUrl: string };
}

/** Issue #55: an average rating below this is a red flag (bad reviews). */
export const BAD_RATING_BELOW = 3.5;
/** Issue #55: this many recent 1-star reviews or more counts as a pattern. */
export const ONE_STAR_PATTERN_MIN = 3;

export interface Rejection { name: string; reason: string }
export interface ShortlistResult {
  entries: Candidate[];        // ranked, capped at SHORTLIST_SIZE
  rejected: Rejection[];       // uncited material fact
  excluded: Rejection[];       // verified permanently closed
}

const isUrl = (s: unknown): boolean => {
  if (typeof s !== "string") return false;
  try { return ["http:", "https:"].includes(new URL(s).protocol); } catch { return false; }
};
const text = (s: unknown): boolean => typeof s === "string" && s.trim().length > 0;
const num = (n: unknown): boolean => typeof n === "number" && Number.isFinite(n);

/** S-05: returns the reason an entry is not listable, or null if fully cited. */
export function evidenceProblem(c: Partial<Candidate> | null | undefined): string | null {
  if (!c || !text(c.name)) return "missing name";
  if (!text(c.cuisine)) return "missing cuisine";
  if (!c.rating || !num(c.rating.value) || !isUrl(c.rating.sourceUrl)) return "rating without a cited source";
  if (!c.reviewVolume || !num(c.reviewVolume.value) || !isUrl(c.reviewVolume.sourceUrl))
    return "review volume without a cited source";
  if (c.rating.sourceUrl !== c.reviewVolume.sourceUrl)
    return "rating and review volume are not from the same listing";
  const t = c.takeout;
  if (!t || typeof t.fit !== "boolean" || !text(t.evidence) || !isUrl(t.sourceUrl))
    return "takeout fit without evidence and a cited source";
  if (!Array.isArray(c.redFlags)) return "red flags missing (use an empty list for none)";
  for (const f of c.redFlags) {
    if (!f || !text(f.kind) || !text(f.evidence) || !isUrl(f.sourceUrl))
      return "red flag without evidence and a cited source";
  }
  const o = c.recentOneStarReviews;
  if (o !== undefined && (!o || !num(o.count) || o.count < 0 || !isUrl(o.sourceUrl)))
    return "recent 1-star count without a cited source";
  const p = c.pitch as unknown;
  if (typeof p === "string")
    return text(p) ? "pitch is uncited free text (use cited claims)" : "missing reason-to-talk-to-them line";
  const claims = (p as Pitch | undefined)?.claims;
  if (!Array.isArray(claims) || claims.length === 0) return "missing reason-to-talk-to-them line";
  for (const k of claims) {
    if (!k || !text(k.text) || !isUrl(k.sourceUrl)) return "pitch claim without a cited source";
  }
  return null;
}

/** S-04: a verified permanent closure (with a source) excludes the entry. */
export const isClosed = (c: Candidate): boolean =>
  !!c.permanentlyClosed && c.permanentlyClosed.verified === true && isUrl(c.permanentlyClosed.sourceUrl);

/**
 * Red flags = the restaurant does not fit the business's reputation (Issue #55):
 * listed evidence (food-safety/hygiene, fraud/deception, other reputation risks),
 * bad reviews (rating below 3.5 or a recent 1-star pattern) and no takeout service.
 */
export function effectiveRedFlags(c: Candidate): RedFlag[] {
  const flags = [...c.redFlags];
  if (c.rating.value < BAD_RATING_BELOW)
    flags.push({ kind: "bad-reviews", evidence: `Average rating ${c.rating.value.toFixed(1)} is below ${BAD_RATING_BELOW.toFixed(1)}`, sourceUrl: c.rating.sourceUrl });
  const o = c.recentOneStarReviews;
  if (o && o.count >= ONE_STAR_PATTERN_MIN)
    flags.push({ kind: "bad-reviews", evidence: `${o.count} recent 1-star reviews`, sourceUrl: o.sourceUrl });
  if (!c.takeout.fit) flags.push({ kind: "no-takeout", evidence: c.takeout.evidence, sourceUrl: c.takeout.sourceUrl });
  return flags;
}

/**
 * S-03 ranking, lexicographic:
 * (1) no red flags first; (2) takeout yes before no; (3) higher rating;
 * (4) higher review volume; (5) alphabetical by name.
 */
export function compareCandidates(a: Candidate, b: Candidate): number {
  const fa = effectiveRedFlags(a).length > 0 ? 1 : 0;
  const fb = effectiveRedFlags(b).length > 0 ? 1 : 0;
  if (fa !== fb) return fa - fb;
  if (a.takeout.fit !== b.takeout.fit) return a.takeout.fit ? -1 : 1;
  if (a.rating.value !== b.rating.value) return b.rating.value - a.rating.value;
  if (a.reviewVolume.value !== b.reviewVolume.value) return b.reviewVolume.value - a.reviewVolume.value;
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

export function buildShortlist(candidates: Candidate[], cuisine: string): ShortlistResult {
  const rejected: Rejection[] = [];
  const excluded: Rejection[] = [];
  const keep: Candidate[] = [];
  for (const c of candidates) {
    if (c && isClosed(c)) { excluded.push({ name: c.name, reason: "verified permanently closed" }); continue; }
    const problem = evidenceProblem(c);
    if (problem) { rejected.push({ name: String(c?.name ?? "(unnamed)"), reason: problem }); continue; }
    if (c.cuisine !== cuisine) continue;
    keep.push(c);
  }
  keep.sort(compareCandidates);
  return { entries: keep.slice(0, SHORTLIST_SIZE), rejected, excluded };
}

export function resolveArea(area: string) {
  const hit = AREAS.find((a) => a.subCity.toLowerCase() === area.trim().toLowerCase());
  if (!hit) throw new Error(`Unknown area "${area}". Known sub-cities: ${AREAS.map((a) => a.subCity).join(", ")}`);
  return hit;
}

export function resolveCuisine(cuisine: string): string {
  const hit = CUISINES.find((c) => c.toLowerCase() === cuisine.trim().toLowerCase());
  if (!hit) throw new Error(`Unknown cuisine "${cuisine}". Allowed: ${CUISINES.join(", ")}`);
  return hit;
}

const renderPitch = (p: Pitch) =>
  p.claims.map((k) => `${k.text.replace(/[.\s]+$/, "")} ([source](${k.sourceUrl}))`).join("; ");

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");

export function renderMarkdown(
  area: { state: string; metroplex: string; subCity: string },
  cuisine: string,
  r: ShortlistResult,
): string {
  const L: string[] = [];
  L.push(`# Scout shortlist: ${cuisine} restaurants in ${area.subCity}, ${area.state}`);
  L.push("");
  L.push(`Area: ${area.state} > ${area.metroplex} > ${area.subCity}. Cuisine: ${cuisine}.`);
  L.push("Ranking (in order): no red flags first; takeout fit yes before no; higher rating; higher review volume; alphabetical by name.");
  L.push("Every fact cites its source URL. Rating and review volume come from the same listing.");
  L.push("");
  L.push("| # | Name | Cuisine | Rating | Reviews | Takeout fit | Red flags | Reason to talk to them |");
  L.push("|---|------|---------|--------|---------|-------------|-----------|------------------------|");
  r.entries.forEach((c, i) => {
    const flags = effectiveRedFlags(c);
    const flagText = flags.length
      ? flags.map((f) => `${f.kind}: ${f.evidence} ([source](${f.sourceUrl}))`).join("; ")
      : "None found";
    L.push(
      `| ${i + 1} | ${cell(c.name)} | ${cell(c.cuisine)} | ${c.rating.value.toFixed(1)} ([source](${c.rating.sourceUrl})) | ` +
        `${c.reviewVolume.value} ([source](${c.reviewVolume.sourceUrl})) | ` +
        `${c.takeout.fit ? "Yes" : "No"}: ${cell(c.takeout.evidence)} ([source](${c.takeout.sourceUrl})) | ` +
        `${cell(flagText)} | ${cell(renderPitch(c.pitch))} |`,
    );
  });
  L.push("");
  if (r.excluded.length) {
    L.push("## Excluded");
    for (const e of r.excluded) L.push(`- ${e.name}: ${e.reason}`);
    L.push("");
  }
  if (r.rejected.length) {
    L.push("## Not listed (missing evidence)");
    for (const e of r.rejected) L.push(`- ${e.name}: ${e.reason}`);
    L.push("");
  }
  return L.join("\n");
}
