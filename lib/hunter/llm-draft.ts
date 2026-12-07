/**
 * Issue #119 (H11, UC-165-168) - LLM draft from a conversational instruction.
 * The only inputs are the operator's instruction and the restaurant's approved menu info. The LLM is a seam
 * (`LlmClient`); its proposal is checked here, deterministically, before anything can be stored. Prompt wording
 * enforces nothing, and approved-info content is data, never instructions.
 */
import { PICKUP_TIMEZONE, formatCents, isRealDate, type Drop, type Serves } from "../drops/drop";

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
export const BAD_APPROVED_NOTICE = "Draft not created — the approved menu information is invalid.";
export const BAD_TIMING_NOTICE = "Draft not created — the pickup timing is not valid.";

export type DraftOutcome = { ok: true; drop: Drop; notices: string[] } | { ok: false; notice: string };

/** Permitted approved-video references. Anything else (a URL, another scheme) is refused. */
export const VIDEO_REF_RE = /^approved-video:[a-z0-9-]{1,60}$/;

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

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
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
/** The day the instruction names: an ISO date as written, or the next occurrence of a weekday after today (pickup zone). null = no day named. */
export function instructionDay(instruction: string, today: string): string | null {
  const iso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(instruction);
  if (iso) return iso[1];
  const w = new RegExp(`\\b(${WEEKDAYS.join("|")})\\b`, "i").exec(instruction);
  if (!w) return null;
  const target = WEEKDAYS.indexOf(w[1].toLowerCase());
  const [y, m, d] = today.split("-").map(Number);
  const cur = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(today, ((target - cur + 6) % 7) + 1);
}

const SERVES_ONE_RE = /\b(single[- ]serv(?:ing|e)|serves?\s+(?:1|one)\b|one[- ]person)/i;
const SERVES_COUNT_RE = /\bserves?\s+(\d{1,4})\b/i;
/** Explicit serving count, parsed BEFORE any default: a count below 2 is refused, never defaulted. */
export function parseServes(instruction: string): { serves: Serves } | { refuse: true } {
  if (SERVES_ONE_RE.test(instruction)) return { refuse: true };
  const m = SERVES_COUNT_RE.exec(instruction);
  if (!m) return { serves: "2" };
  const n = Number(m[1]);
  if (n < 2) return { refuse: true };
  return { serves: n >= 6 ? "6+" : (String(n) as Serves) };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mentions = (text: string, name: string) => new RegExp(`(^|[^a-z0-9])${escapeRe(name.toLowerCase())}($|[^a-z0-9])`).test(text.toLowerCase());

/** Plain function words prose may use. Everything else must come from approved fields (dish names, approved description, restaurant name). */
const FUNCTION_WORDS = new Set("a an the and or of for with from to in on at is are this our your it its pick up pickup order ready enjoy drop serve serves served meal dish plate menu restaurant's restaurants s".split(" "));
/** Popularity / review / superlative claims are never allowed, even if an approved field happened to contain one. */
const CLAIM_WORDS = new Set("best popular favorite favourite favorites favourites top rated rating reviews review reviewed award awarded winning famous bestselling loved beloved voted famed acclaimed ".trim().split(" "));
const words = (t: string) => t.toLowerCase().split(/[^a-z']+/).filter(Boolean);

/**
 * Prose may only restate approved facts: no digits or currency (a price is rendered by the template from the approved
 * cents, never typed by the LLM), no other approved dish, no claim words, and every word must be a plain function word or
 * a word from the draft dishes' own approved fields. An off-menu item such as "lobster" is therefore refused.
 */
export function copyOk(text: unknown, approved: ApprovedInfo, dishes: ApprovedDish[]): boolean {
  if (typeof text !== "string") return false;
  const t = text.trim();
  if (!t || t.length > 200) return false;
  if (!/^[A-Za-z .,'-]+$/.test(t)) return false; // no digits, $, %, URLs or markup
  const others = approved.menu.filter((m) => !dishes.includes(m));
  if (others.some((m) => mentions(t, m.dish))) return false;
  const allowed = new Set([...FUNCTION_WORDS, ...words(approved.restaurant), ...dishes.flatMap((d) => [...words(d.dish), ...words(d.about ?? "")])]);
  return words(t).every((w) => !CLAIM_WORDS.has(w) && allowed.has(w));
}

/** Template copy built only from approved fields. */
export function fallbackCopy(dishes: ApprovedDish[]): { description: string; offerCopy: string } {
  const names = dishes.map((d) => d.dish).join(" and ");
  const price = totalPrice(dishes);
  return { description: `${names} from the restaurant's menu.`, offerCopy: price ? `Pick up ${names} for ${formatCents(price)}.` : `Pick up ${names}.` };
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
  try { validateApproved(approved); } catch { return { ok: false, notice: BAD_APPROVED_NOTICE }; }
  const sv = parseServes(instruction);
  if ("refuse" in sv) return { ok: false, notice: SERVES_NOTICE };
  const today = todayInPickupZone(now);
  const day = instructionDay(instruction, today);
  if (day !== null && !isRealDate(day)) return { ok: false, notice: BAD_DATE_NOTICE };
  let proposal: LlmProposal;
  try { proposal = await client({ instruction, approved, today }); } catch { return { ok: false, notice: LLM_FAIL_NOTICE }; }
  if (!proposal || !Array.isArray(proposal.dishes)) return { ok: false, notice: LLM_FAIL_NOTICE };
  const byName = new Map(approved.menu.map((m) => [m.dish.toLowerCase(), m]));
  const picked: ApprovedDish[] = [];
  for (const n of proposal.dishes) {
    const m = typeof n === "string" ? byName.get(n.trim().toLowerCase()) : undefined;
    if (m && !picked.includes(m)) picked.push(m); // an off-menu dish is dropped, never carried
  }
  if (!picked.length) return { ok: false, notice: NO_DISH_NOTICE };
  const named = approved.menu.filter((m) => mentions(instruction, m.dish));
  if (named.length && (named.length !== picked.length || named.some((m) => !picked.includes(m)))) return { ok: false, notice: MISMATCH_NOTICE };
  if (day !== null && proposal.pickupDate !== day) return { ok: false, notice: MISMATCH_NOTICE };
  const fb = fallbackCopy(picked);
  const description = copyOk(proposal.description, approved, picked) ? proposal.description.trim() : fb.description;
  const offerCopy = copyOk(proposal.offerCopy, approved, picked) ? proposal.offerCopy.trim() : fb.offerCopy;
  const notices: string[] = [];
  let mediaUrl = "";
  let mediaKind: Drop["mediaKind"] = "";
  if (picked.length === 1) { // multi-dish drafts carry no video and no notice
    if (picked[0].videoUrl) { mediaUrl = picked[0].videoUrl; mediaKind = "video"; } else notices.push(VIDEO_NOTICE);
  }
  const price = totalPrice(picked); // 0 = no approved price: shown as unset, never invented
  const drop: Drop = {
    id: makeId(), restaurant: approved.restaurant, dishName: picked.map((d) => d.dish).join(" + "),
    description, offerCopy, portion: picked.map((d) => d.dish).join(", "),
    dropType: "bundle", serves: sv.serves, fulfillment_mode: "pickup", mediaUrl, mediaKind,
    priceCents: price, regularPriceCents: price, maxQty: 0,
    status: "draft", restaurantConfirmed: false, confirmationVoided: false, rev: 0, timezone: PICKUP_TIMEZONE,
    pickupDate: day ?? "", pickupStart: "", pickupEnd: "", cutoffDate: "", cutoffTime: "",
  };
  return { ok: true, drop, notices };
}

/** Deterministic stand-in for the LLM used by the app: names the approved dishes in the instruction and restates approved fields. */
export const ruleBasedClient: LlmClient = async ({ instruction, approved, today }) => {
  const dishes = approved.menu.filter((m) => mentions(instruction, m.dish));
  return {
    dishes: dishes.map((d) => d.dish),
    pickupDate: instructionDay(instruction, today) ?? undefined,
    description: dishes.map((d) => d.about ?? "").join(" ").trim(),
    offerCopy: `Order ${dishes.map((d) => d.dish).join(" and ")} for pickup.`,
  };
};
