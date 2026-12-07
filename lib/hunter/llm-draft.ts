/**
 * Issue #117 (H11) - LLM-assisted Drop drafts (UC-165-168).
 * Inputs: the operator's instruction + the restaurant's approved info. Nothing else.
 * The LLM is a seam (LlmClient); its output is only a PROPOSAL. validateProposal decides, deterministically,
 * what enters the draft. Approved info is data, never instructions. Nothing here publishes or stores.
 */
import { PICKUP_TIMEZONE, formatCents, servesError, timingErrors, type Drop, type Serves } from "../drops/drop";

/** One approved menu line. `priceCents` / `videoUrl` are absent when not approved. */
export type ApprovedDish = { dish: string; priceCents?: number; videoUrl?: string };
export type ApprovedInfo = { restaurant: string; menu: ApprovedDish[] };

/** What an LLM may propose. Every field is checked before it can reach a draft. */
export type LlmProposal = {
  dishes: string[]; description: string; offerCopy: string; serves?: string;
  pickupDate?: string; pickupStart?: string; pickupEnd?: string;
};
export type LlmRequest = { instruction: string; approved: ApprovedInfo; today: string };
export type LlmClient = (req: LlmRequest) => Promise<LlmProposal>;

export const VIDEO_NOTICE = "Video needed — no approved video for this dish.";
export const LLM_FAILED_NOTICE = "Draft not created — the AI service is unavailable. Try again.";
export const SERVES_ONE_NOTICE = "Draft not created — a Drop must serve 2 or more people.";
export const NO_DISH_NOTICE = "Draft not created — none of the named dishes is on the approved menu.";
export const BAD_TIMING_NOTICE = "Draft not created — the pickup window needs both a start and an end time, or neither.";

/** Misses the phrasing "Haleem for 1" (the rule-based client then defaults to serves 2). */
export const SERVES_ONE_RE = /\b(single[- ]serv(?:ing|e)|serves?\s*1\b|serving\s+for\s+1\b|for\s+one\b|one[- ]person|1[- ]person)/i;

export type LlmDraftResult =
  | { ok: true; drop: Drop; notices: string[] }
  | { ok: false; notice: string };

const CLAIM_RE = /\b(best|top[- ]rated|stars?|loved|favou?rite|popular|famous|award|reviews?|rated|#1|number one)\b/i;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mentions = (text: string, dish: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(dish)}($|[^\\p{L}\\p{N}])`, "iu").test(text);

/** Copy is acceptable only if it names the draft's dish(es), no other approved dish, no popularity claim, and no price but the approved one. */
function copyOk(text: unknown, picks: ApprovedDish[], menu: ApprovedDish[]): text is string {
  if (typeof text !== "string" || !text.trim() || CLAIM_RE.test(text)) return false;
  if (!picks.every((p) => mentions(text, p.dish))) return false;
  if (menu.some((m) => !picks.includes(m) && mentions(text, m.dish))) return false;
  const allowed = picks.length === 1 && picks[0].priceCents ? [formatCents(picks[0].priceCents)] : [];
  return (text.match(/\$\s?\d[\d,]*(?:\.\d+)?/g) ?? []).every((m) => allowed.includes(m.replace(/\s/g, "")));
}

let seq = 0;
/** Collision-proof id: two tabs (or two clicks) never produce the same id, so no draft overwrites another. */
function draftId(): string {
  seq += 1;
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return `llm-${c?.randomUUID ? c.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${seq}`}`;
}

/** The deterministic gate between an LLM proposal and a stored draft. */
export function validateProposal(instruction: string, approved: ApprovedInfo, p: LlmProposal): LlmDraftResult {
  if (!p || typeof p !== "object" || !Array.isArray(p.dishes)) return { ok: false, notice: LLM_FAILED_NOTICE };
  // the serves-2 floor is refused loudly, never repaired
  if (SERVES_ONE_RE.test(instruction) || (p.serves !== undefined && servesError(p.serves))) return { ok: false, notice: SERVES_ONE_NOTICE };
  const picks: ApprovedDish[] = [];
  for (const name of p.dishes) {
    const m = approved.menu.find((x) => typeof name === "string" && x.dish.toLowerCase() === name.trim().toLowerCase());
    if (m && !picks.includes(m)) picks.push(m);
  }
  if (!picks.length) return { ok: false, notice: NO_DISH_NOTICE };
  const date = p.pickupDate ?? "", start = p.pickupStart ?? "", end = p.pickupEnd ?? "";
  if (!date && (start || end)) return { ok: false, notice: BAD_TIMING_NOTICE };
  if ((start && !end) || (!start && end)) return { ok: false, notice: BAD_TIMING_NOTICE };
  if (Object.keys(timingErrors({ pickupDate: date, pickupStart: start, pickupEnd: end })).length) return { ok: false, notice: BAD_TIMING_NOTICE };

  const names = picks.map((x) => x.dish).join(" + ");
  const price = picks.every((x) => x.priceCents) ? picks.reduce((s, x) => s + x.priceCents!, 0) : 0; // approved prices only; none invented
  const description = copyOk(p.description, picks, approved.menu) ? p.description.trim() : `${names} from the restaurant's menu.`;
  const offerCopy = copyOk(p.offerCopy, picks, approved.menu) ? p.offerCopy.trim() : price ? `Pick up ${names} for ${formatCents(price)}.` : `Pick up ${names}.`;
  const single = picks.length === 1 ? picks[0] : null;
  const video = single?.videoUrl ?? ""; // exactly this dish's approved video, never another's
  const notices = single && !video ? [VIDEO_NOTICE] : [];
  const drop: Drop = {
    id: draftId(), restaurant: approved.restaurant, dishName: names, description, offerCopy, portion: "",
    dropType: "bundle", serves: (p.serves ?? "2") as Serves, fulfillment_mode: "pickup",
    mediaUrl: video, mediaKind: video ? "video" : "",
    priceCents: price, regularPriceCents: price, maxQty: 0,
    status: "draft", published: false, restaurantConfirmed: false, confirmationVoided: false, rev: 0, timezone: PICKUP_TIMEZONE,
    pickupDate: date, pickupStart: start, pickupEnd: end, cutoffDate: "", cutoffTime: "",
  };
  return { ok: true, drop, notices };
}

/** Runs the client seam, then the deterministic gate. A client failure creates nothing and invents nothing. */
export async function createLlmDraft(instruction: string, approved: ApprovedInfo, client: LlmClient, today = new Date().toISOString().slice(0, 10)): Promise<LlmDraftResult> {
  let proposal: LlmProposal;
  try { proposal = await client({ instruction, approved: structuredClone(approved), today }); } catch { return { ok: false, notice: LLM_FAILED_NOTICE }; }
  return validateProposal(instruction, approved, proposal);
}

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
function to24(h: string, m: string | undefined, ap: string): string {
  let n = Number(h) % 12; if (ap.toLowerCase() === "pm") n += 12;
  return `${String(n).padStart(2, "0")}:${m ?? "00"}`;
}
/** Deterministic stand-in for a live model: reads dishes, a day, optional times and serves out of the instruction, and writes template copy. */
export const ruleBasedClient: LlmClient = async ({ instruction, approved, today }) => {
  const dishes = approved.menu.filter((m) => mentions(instruction, m.dish)).map((m) => m.dish);
  let pickupDate = instruction.match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1];
  if (!pickupDate) {
    const day = DAYS.findIndex((d) => new RegExp(`\\b${d}\\b`, "i").test(instruction));
    if (day >= 0) {
      const t = new Date(`${today}T12:00:00Z`);
      t.setUTCDate(t.getUTCDate() + ((day - t.getUTCDay() + 7) % 7 || 7));
      pickupDate = t.toISOString().slice(0, 10);
    }
  }
  const tm = [...instruction.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/gi)];
  const serves = SERVES_ONE_RE.test(instruction) ? "1" : instruction.match(/\bserves?\s*([2-5])\b/i)?.[1] ?? (/\bserves?\s*(?:6|7|8|9)/i.test(instruction) ? "6+" : "2");
  const dish = dishes.join(" + ");
  return {
    dishes, serves, pickupDate,
    pickupStart: tm[0] ? to24(tm[0][1], tm[0][2], tm[0][3]) : undefined,
    pickupEnd: tm[1] ? to24(tm[1][1], tm[1][2], tm[1][3]) : undefined,
    description: `${dish} from the restaurant's menu.`,
    offerCopy: `Pick up ${dish} from ${approved.restaurant}.`,
  };
};
