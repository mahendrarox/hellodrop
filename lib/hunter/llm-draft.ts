/**
 * Issue #127 (H11, UC-165-168) - LLM draft from a conversational instruction.
 * The only inputs are the operator's instruction and the restaurant's approved menu info. The LLM is a seam
 * (`LlmClient`); its proposal is checked here, deterministically, before anything can be stored. Prompt wording
 * enforces nothing, and approved-info content is data, never instructions.
 */
import { PICKUP_TIMEZONE, isRealDate, type Drop, type Serves } from "../drops/drop";

export type ApprovedDish = { dish: string; priceCents?: number; /** approved plain description, source of permitted wording */ about?: string; /** a permitted approved-video reference */ videoUrl?: string };
export type ApprovedInfo = { restaurant: string; menu: ApprovedDish[] };
export type LlmRequest = { instruction: string; approved: ApprovedInfo; today: string };
export type LlmProposal = { dishes: string[]; pickupDate?: string; description: string; offerCopy: string };
/** The seam: tests drive it with fixed proposals; a failure is a thrown error. */
export type LlmClient = (req: LlmRequest) => Promise<LlmProposal>;

export const LLM_FAIL_NOTICE = "Draft not created — the AI service is unavailable. Try again.";
export const SERVES_NOTICE = "Draft not created — a Drop must serve 2 or more people.";
export const VIDEO_NOTICE = "Video needed — no approved video for this dish.";
export const NO_DISH_NOTICE = "Draft not created — no approved dish matches that instruction.";
export const MISMATCH_NOTICE = "Draft not created — the AI proposal did not match your instruction.";
export const BAD_DATE_NOTICE = "Draft not created — that pickup date is not a real date.";
export const AMBIGUOUS_DAY_NOTICE = "Draft not created — the instruction names more than one pickup day.";
export const BAD_APPROVED_NOTICE = "Draft not created — the approved menu information is invalid.";
export const BAD_TIMING_NOTICE = "Draft not created — the pickup timing is not valid.";

export type DraftOutcome = { ok: true; drop: Drop; notices: string[] } | { ok: false; notice: string };

/** Permitted approved-video references. Anything else (a URL, another scheme) is refused. */
export const VIDEO_REF_RE = /^approved-video:[a-z0-9-]{1,60}$/;

/** Approved video references that have a playable asset under public/. A reference with no asset resolves to null. */
const APPROVED_VIDEO_ASSETS: Record<string, string> = { "approved-video:haleem": "/approved-video/haleem.webm" };
/** Resolves a stored approved-video reference to the playable asset URL; null when it is not a known approved reference. */
export function resolveApprovedVideo(ref: string): string | null { return APPROVED_VIDEO_ASSETS[ref] ?? null; }

/** Runtime validation of approved info before any Drop is built. Throws on the first defect. */
export function validateApproved(a: ApprovedInfo): void {
  const bad = (m: string): never => { throw new Error(`Invalid approved info: ${m}`); };
  if (!a || typeof a.restaurant !== "string" || !a.restaurant.trim() || !Array.isArray(a.menu)) bad("restaurant and menu are required");
  const seen = new Set<string>();
  for (const m of a.menu) {
    if (!m || typeof m.dish !== "string" || !m.dish.trim()) bad("a dish needs a name");
    const k = m.dish.trim().toLowerCase();
    if (seen.has(k)) bad(`duplicate dish ${m.dish}`);
    seen.add(k);
    if (m.priceCents !== undefined && !(Number.isInteger(m.priceCents) && m.priceCents > 0)) bad(`price for ${m.dish} must be positive integer cents`);
    if (m.videoUrl !== undefined && !(typeof m.videoUrl === "string" && VIDEO_REF_RE.test(m.videoUrl))) bad(`video for ${m.dish} is not a permitted reference`);
    if (m.about !== undefined && (typeof m.about !== "string" || m.about.length > 200)) bad(`description for ${m.dish} is invalid`);
  }
}

const ZONE = new Intl.DateTimeFormat("en-US", { timeZone: PICKUP_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" });
/** Today's calendar date (YYYY-MM-DD) in the pickup zone, never the UTC date. */
export function todayInPickupZone(now: Date): string {
  const p = Object.fromEntries(ZONE.formatToParts(now).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const SERVES_ONE_RE = /\b(single[- ]serv(?:ing|e)|one[- ]person)/i;
const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
/** A spelled-out number (zero ... ninety-nine, hundred); null when the word is not one. */
function wordNumber(w: string): number | null {
  const lw = w.toLowerCase();
  const i = ONES.indexOf(lw);
  if (i >= 0) return i;
  if (lw === "hundred") return 100;
  const m = /^([a-z]+?)(?:[- ]([a-z]+))?$/.exec(lw);
  if (m && m[1] in TENS) { const u = m[2] === undefined ? 0 : ONES.indexOf(m[2]); return u >= 1 && u <= 9 ? TENS[m[1]] + u : m[2] === undefined ? TENS[m[1]] : null; }
  return null;
}

/** Instruction text is normalized ONCE, before any parsing: Unicode NFKC, curly apostrophes and quotes made straight, whitespace collapsed. */
export function normalizeInstruction(t: string): string {
  return t.normalize("NFKC").replace(/[\u2018\u2019\u201A\u201B\u02BC\u2032\uFF07]/g, "'").replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"').replace(/\s+/g, " ").trim();
}

/**
 * The serves tokenizer separates the count from the punctuation around it: an optional "(" before and ")" after, an optional
 * sign (any dash or minus, spaced or not) kept with the number, a number or one spelled-out word, and no trailing sentence
 * punctuation ("4." is 4, "1.5" is not an integer).
 */
const SERVES_TOKEN_RE = /\bserv(?:es|ing|ings)\b[\s:=]*\(?\s*(?:([+\-−–—])|\b(minus|negative)\b)?\s*\(?\s*(\d+(?:[.,]\d+)*\+?|[a-z]+(?:-[a-z]+)?)\s*\)?/gi;

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const WEEKDAY_ALT = WEEKDAYS.join("|");
const ISO_ALT = "\\d{4}-\\d{2}-\\d{2}";
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mentionRe = (name: string) => new RegExp(`(^|[^a-z0-9])(${escapeRe(name.toLowerCase())})(?=$|[^a-z0-9])`, "g");
/** A negation cue within the same clause (clauses end at , ; . ! ? or "but"/"then") ahead of a mention. */
const NEGATION_RE = /(^|[^a-z])(not|no|never|without|except|excluding|exclude|skip|minus|don't|dont|do not|doesn't|won't|isn't|aren't|instead of|other than|rather than|nor|neither|remove|omit|ignore|leave out|leave off)(?=$|[^a-z])/;
const CLAUSE_SPLIT_RE = /[,;.!?]|\bbut\b|\bthen\b/;
/** Is the mention at [start,end) of `lower` excluded? A negation cue earlier in its clause, or a trailing cue ("Mandi not included", "Mandi not this time"). `names` = alternation of other names/days a bare "not" would point at instead. */
function excludedAt(lower: string, start: number, end: number, others: string): boolean {
  const before = lower.slice(0, start).split(CLAUSE_SPLIT_RE);
  if (NEGATION_RE.test(before[before.length - 1])) return true;
  const tail = lower.slice(end).split(CLAUSE_SPLIT_RE)[0];
  if (new RegExp(`^(?:'s)?\\s*(?:is |are |be |will be |to be )?(?:excluded|omitted|skipped|removed|left out|not included|out|cancelled|canceled|dropped|unwanted)\\b`).test(tail)) return true;
  return new RegExp(`^(?:'s)?\\s*(?:is |are |be |will be |to be )?(?:not|never|isn't|aren't|won't)(?![a-z])(?!\\s+(?:on\\b|(?:this |next )?(?:${WEEKDAY_ALT})\\b|${ISO_ALT}|(?:${others})(?=$|[^a-z0-9])))`).test(tail);
}

export type ParsedInstruction = {
  /** the normalized text every extractor below read from */
  text: string;
  /** null = an explicit count below the floor (or unreadable): refuse */
  serves: Serves | null;
  requested: ApprovedDish[];
  excluded: ApprovedDish[];
  /** the single requested day (ISO date), null when none; `dayConflict` when two different days are requested */
  day: string | null;
  dayConflict: boolean;
  excludedDays: string[];
};

function nextWeekday(today: string, weekday: string): string {
  const target = WEEKDAYS.indexOf(weekday);
  const [y, m, d] = today.split("-").map(Number);
  const cur = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(today, ((target - cur + 6) % 7) + 1);
}

/**
 * The instruction is normalized once and parsed once into requested/excluded structure. Every extractor reads from this
 * object; nothing else scans the raw text.
 */
export function parseInstruction(raw: string, menu: ApprovedDish[], today: string): ParsedInstruction {
  const text = normalizeInstruction(raw);
  const lower = text.toLowerCase();
  // serves
  let serves: Serves | null = "2";
  if (SERVES_ONE_RE.test(lower)) serves = null;
  else {
    let first: Serves | null = null;
    for (const m of lower.matchAll(SERVES_TOKEN_RE)) {
      const negative = (m[1] !== undefined && m[1] !== "+") || m[2] !== undefined; // a sign belongs to the count, digits AND words
      const signed = m[1] !== undefined || m[2] !== undefined, tok = m[3];
      let n: number | null;
      if (/^\d/.test(tok)) n = /^\d+\+?$/.test(tok) ? Number(tok.replace(/\+$/, "")) : null; // "1.5", "1,000": an explicit count that cannot be read is refused
      else { n = wordNumber(tok); if (n === null) { if (signed) { serves = null; first = null; break; } continue; } } // an ordinary word ("serves well") is not a count; a signed one is unreadable, so refused
      if (n !== null && negative) n = -n;
      if (n === null || !Number.isInteger(n) || n < 2) { serves = null; first = null; break; }
      if (first === null) first = n >= 6 ? "6+" : (String(n) as Serves);
    }
    if (serves !== null) serves = first ?? "2"; // the default applies only when no explicit count token was found
  }
  // dishes
  const dishAlt = menu.map((m) => escapeRe(m.dish.toLowerCase())).join("|") || "(?!)";
  const requested: ApprovedDish[] = [];
  const excluded: ApprovedDish[] = [];
  for (const m of menu) {
    for (const hit of lower.matchAll(mentionRe(m.dish))) {
      const start = (hit.index ?? 0) + hit[1].length;
      const bucket = excludedAt(lower, start, start + m.dish.length, dishAlt) ? excluded : requested;
      if (!bucket.includes(m)) bucket.push(m);
    }
  }
  // days: resolved independently of excluded days
  const reqDays: string[] = [];
  const exDays: string[] = [];
  const dayRe = new RegExp(`(^|[^a-z0-9-])(${WEEKDAY_ALT}|${ISO_ALT})(?=$|[^a-z0-9-])`, "g");
  for (const hit of lower.matchAll(dayRe)) {
    const start = (hit.index ?? 0) + hit[1].length;
    const word = hit[2];
    const date = /^\d/.test(word) ? word : nextWeekday(today, word);
    const bucket = excludedAt(lower, start, start + word.length, `${dishAlt}`) ? exDays : reqDays;
    if (!bucket.includes(date)) bucket.push(date);
  }
  return { text, serves, requested, excluded, day: reqDays.length === 1 ? reqDays[0] : null, dayConflict: reqDays.length > 1 || reqDays.some((d) => exDays.includes(d)), excludedDays: exDays };
}

/** Compatibility views over the one parse. */
export function instructionDay(instruction: string, today: string): string | null { return parseInstruction(instruction, [], today).day; }
export function parseServes(instruction: string): { serves: Serves } | { refuse: true } {
  const p = parseInstruction(instruction, [], "1970-01-01");
  return p.serves === null ? { refuse: true } : { serves: p.serves };
}
export function dishRequests(instruction: string, menu: ApprovedDish[]): { requested: ApprovedDish[]; negated: ApprovedDish[] } {
  const p = parseInstruction(instruction, menu, "1970-01-01");
  return { requested: p.requested, negated: p.excluded };
}

const mentions = (text: string, name: string) => mentionRe(name).test(text.toLowerCase());

/** Popularity / review / superlative claims are never allowed, even if an approved field happened to contain one. */
const CLAIM_WORDS = new Set("best popular favorite favourite favorites favourites top rated rating reviews review reviewed award awarded winning famous bestselling loved beloved voted famed acclaimed".split(" "));
/** Words that can denote a price or a deal, in words: copy never carries one, from any source (template, client, or an approved sentence). */
const PRICE_WORDS = new Set([...ONES, ...Object.keys(TENS), "hundred", "thousand", "dozen", "dollar", "dollars", "buck", "bucks", "cent", "cents", "penny", "pennies", "nickel", "dime", "quarter", "usd", "price", "priced", "prices", "pricing", "cost", "costs", "costing", "free", "cheap", "cheaper", "discount", "discounted", "percent", "off", "sale", "only", "just", "pay", "pays", "paid", "worth", "each"]);
const words = (t: string) => t.toLowerCase().split(/[^a-z']+/).filter(Boolean);
/** Whitespace normalization: trimmed, every internal run of whitespace collapsed to one space. Applied once. */
const norm = (t: string) => t.trim().replace(/\s+/g, " ");
const sentences = (t: string) => t.split(/(?<=[.!?])\s+/).filter(Boolean);

/**
 * The only sentences copy may consist of. There is deliberately NO free-word allowlist: a word such as "ready" can assert
 * a fact the menu never supplied, so every sentence is either a sentence of a draft dish's approved description, or one
 * of these fixed clauses built from the dish names. A price is never typed prose: it is shown from the record.
 */
function allowedSentences(dishes: ApprovedDish[]): Set<string> {
  const names = dishes.map((d) => d.dish).join(" and ");
  const out = new Set<string>([`${names}.`, `${names} from the restaurant's menu.`, `Order ${names} for pickup.`, `Pick up ${names}.`]);
  for (const d of dishes) for (const s of sentences(norm(d.about ?? ""))) out.add(s);
  return out;
}

/**
 * Checks ALREADY-NORMALIZED copy. It must be non-empty prose with at least one word from the draft dishes' own approved
 * fields (so punctuation-only input like "..." is refused, never passed vacuously), no digits or markup, no other approved
 * dish, no claim words, and every sentence must be an allowed approved sentence. Off-menu items, bare prices and
 * unapproved claims ("Haleem is ready for pickup.") therefore fail.
 */
export function copyOk(t: string, approved: ApprovedInfo, dishes: ApprovedDish[]): boolean {
  if (typeof t !== "string" || t !== norm(t) || !t || t.length > 200) return false;
  if (!/^[A-Za-z .,'-]+$/.test(t)) return false; // no digits, $, %, URLs or markup
  const fieldWords = new Set(dishes.flatMap((d) => [...words(d.dish), ...words(d.about ?? "")]));
  const w = words(t);
  if (!w.some((x) => fieldWords.has(x))) return false;
  const others = approved.menu.filter((m) => !dishes.includes(m));
  if (others.some((m) => mentions(t, m.dish))) return false;
  if (w.some((x) => CLAIM_WORDS.has(x) || PRICE_WORDS.has(x))) return false;
  const allowed = allowedSentences(dishes);
  return sentences(t).every((s) => allowed.has(s));
}

/** Template copy built only from approved fields. It carries no price: the price is always rendered from the current record, so it can never go stale. */
export function fallbackCopy(dishes: ApprovedDish[]): { description: string; offerCopy: string } {
  const names = dishes.map((d) => d.dish).join(" and ");
  return { description: `${names} from the restaurant's menu.`, offerCopy: `Pick up ${names}.` };
}
function totalPrice(dishes: ApprovedDish[]): number {
  return dishes.every((d) => d.priceCents) ? dishes.reduce((s, d) => s + d.priceCents!, 0) : 0;
}

let counter = 0;
export function newDraftId(): string { counter += 1; return `llm-${Date.now().toString(36)}-${counter}-${Math.random().toString(36).slice(2, 8)}`; }

/**
 * Builds (does not store) a draft Drop. Order: validate approved info, refuse a below-floor serves request, call the seam,
 * then check the proposal against the instruction and approved info. Nothing here publishes.
 */
export async function draftFromInstruction(instruction: string, approved: ApprovedInfo, client: LlmClient, now: Date = new Date(), makeId: () => string = newDraftId): Promise<DraftOutcome> {
  // A private snapshot is taken first and validated; every later check and every stored value comes from it. The client is
  // handed a separate deep copy, so nothing it does to its copy can change what the validator trusts or the caller's menu.
  let snap: ApprovedInfo;
  try { snap = structuredClone(approved); validateApproved(snap); } catch { return { ok: false, notice: BAD_APPROVED_NOTICE }; }
  if (typeof instruction !== "string") return { ok: false, notice: NO_DISH_NOTICE };
  const today = todayInPickupZone(now);
  const parsed = parseInstruction(instruction, snap.menu, today); // normalized once, parsed once; every check below reads from it
  if (parsed.serves === null) return { ok: false, notice: SERVES_NOTICE };
  const { requested, excluded, day, excludedDays } = parsed;
  // an off-menu request is refused, whatever the client would propose; a dish both requested and excluded cannot be determined
  if (!requested.length || requested.some((m) => excluded.includes(m))) return { ok: false, notice: NO_DISH_NOTICE };
  if (parsed.dayConflict) return { ok: false, notice: AMBIGUOUS_DAY_NOTICE };
  if (day !== null && !isRealDate(day)) return { ok: false, notice: BAD_DATE_NOTICE };
  // the WHOLE receipt of untrusted data is inside the failure boundary: the call, every field read, and the array copy
  let rawDishes: unknown[], rawDate: unknown, rawDescription: unknown, rawOffer: unknown;
  try {
    const proposal = await client({ instruction: parsed.text, approved: structuredClone(snap), today });
    if (!proposal || typeof proposal !== "object") throw new Error("empty proposal");
    const d: unknown = proposal.dishes; // each field is read EXACTLY ONCE, here
    rawDate = proposal.pickupDate;
    rawDescription = proposal.description;
    rawOffer = proposal.offerCopy;
    if (!Array.isArray(d)) throw new Error("dishes is not a list");
    rawDishes = Array.from(d);
  } catch { return { ok: false, notice: LLM_FAIL_NOTICE }; }
  const proposedNames = rawDishes;
  const byName = new Map(snap.menu.map((m) => [m.dish.toLowerCase(), m]));
  const picked: ApprovedDish[] = [];
  for (const n of proposedNames) {
    const m = typeof n === "string" ? byName.get(n.trim().toLowerCase()) : undefined;
    if (m && !picked.includes(m)) picked.push(m); // an off-menu dish is dropped, never carried
  }
  if (!picked.length) return { ok: false, notice: NO_DISH_NOTICE };
  if (requested.length !== picked.length || requested.some((m) => !picked.includes(m))) return { ok: false, notice: MISMATCH_NOTICE };
  if (day !== null && rawDate !== day) return { ok: false, notice: MISMATCH_NOTICE };
  if (typeof rawDate === "string" && excludedDays.includes(rawDate)) return { ok: false, notice: MISMATCH_NOTICE }; // never an excluded day
  // normalized once; the string that is checked is the string that is stored
  const fb = fallbackCopy(picked);
  const nDesc = typeof rawDescription === "string" ? norm(rawDescription) : "";
  const nOffer = typeof rawOffer === "string" ? norm(rawOffer) : "";
  const description = copyOk(nDesc, snap, picked) ? nDesc : fb.description;
  const offerCopy = copyOk(nOffer, snap, picked) ? nOffer : fb.offerCopy;
  const notices: string[] = [];
  let mediaUrl = "";
  let mediaKind: Drop["mediaKind"] = "";
  if (picked.length === 1) { // multi-dish drafts carry no video and no notice
    if (picked[0].videoUrl) { mediaUrl = picked[0].videoUrl; mediaKind = "video"; } else notices.push(VIDEO_NOTICE);
  }
  const price = totalPrice(picked); // 0 = no approved price: shown as unset, never invented
  const drop: Drop = {
    id: makeId(), restaurant: snap.restaurant, dishName: picked.map((d) => d.dish).join(" + "),
    description, offerCopy, published: false, portion: picked.map((d) => d.dish).join(", "),
    dropType: "bundle", serves: parsed.serves, fulfillment_mode: "pickup", mediaUrl, mediaKind,
    priceCents: price, regularPriceCents: price, maxQty: 0,
    status: "draft", restaurantConfirmed: false, confirmationVoided: false, rev: 0, timezone: PICKUP_TIMEZONE,
    pickupDate: day ?? "", pickupStart: "", pickupEnd: "", cutoffDate: "", cutoffTime: "",
  };
  return { ok: true, drop, notices };
}

/** Deterministic stand-in for the LLM used by the app: names the approved dishes the instruction requests and restates approved fields. */
export const ruleBasedClient: LlmClient = async ({ instruction, approved, today }) => {
  const p = parseInstruction(instruction, approved.menu, today);
  return {
    dishes: p.requested.map((d) => d.dish),
    pickupDate: p.day ?? undefined,
    description: p.requested.map((d) => d.about ?? "").join(" ").trim(),
    offerCopy: `Order ${p.requested.map((d) => d.dish).join(" and ")} for pickup.`,
  };
};
