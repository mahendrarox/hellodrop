/**
 * Issue #115 (H11, UC-165-168) - conversational LLM draft.
 * The ONLY inputs are the operator's instruction and the restaurant's approved info. The LLM sits behind a seam
 * (`LlmClient`) so tests drive it deterministically and can make it fail. Its output is untrusted: every dish, price
 * and video in the draft is looked up from approved info by the deterministic validator below; prompt wording is not
 * an enforcement mechanism and approved-info text is data, never instructions.
 * Nothing here publishes: the result is an unpublished draft Drop (the two human gates are process, not code).
 */
import { createDraftDrop, servesError, timingErrors, type Drop, type MediaKind, type Timing } from "../drops/drop";

/** One approved menu line. `priceCents` absent/null = no approved price; `videoUrl` absent/null = no approved video. */
export type ApprovedDish = { dish: string; priceCents?: number | null; videoUrl?: string | null };
export type ApprovedInfo = { restaurant: string; menu: ApprovedDish[] };

/** What the LLM proposes. Untrusted: it is never stored as-is. */
export type LlmProposal = {
  dishes?: unknown; serves?: unknown; description?: unknown; offerCopy?: unknown;
  pickupDate?: unknown; pickupStart?: unknown; pickupEnd?: unknown;
};
export type LlmRequest = { instruction: string; approved: ApprovedInfo };
/** The seam. Rejecting (or returning a non-object) is an LLM failure. */
export type LlmClient = (req: LlmRequest) => Promise<LlmProposal>;

export const VIDEO_NEEDED_NOTICE = "Video needed — no approved video for this dish.";
export const LLM_FAILED_NOTICE = "Draft not created — the AI service is unavailable. Try again.";
export const SERVES_FLOOR_NOTICE = "Draft not created — a Drop must serve 2 or more people.";
export const NO_APPROVED_DISH_NOTICE = "Draft not created — none of the named dishes are on the approved menu.";
export const BAD_TIMING_NOTICE = "Draft not created — the pickup day or time is not valid.";

export type DraftLine = { dish: string; priceCents: number | null; videoUrl: string | null };
export type LlmDraftResult =
  | { ok: true; drop: Drop; lines: DraftLine[]; notices: string[] }
  | { ok: false; notice: string };

/** Claims about popularity or reviews are never allowed in generated copy. */
const CLAIM_RE = /\b(best|popular|favou?rite|top[- ]rated|best[- ]?sell\w*|#1|number one|reviews?|reviewed|rated|ratings?|stars?|loved|raves?|award\w*|acclaimed|famous|must[- ]try|customers?\s+(love|say))\b/i;
const MONEY_RE = /\$\s?(\d{1,7})(?:\.(\d{1,2}))?/g;
const money = (c: number) => `$${Math.floor(c / 100)}.${String(c % 100).padStart(2, "0")}`;
/** Serves-1 asked for in the instruction itself, so a client that ignores it cannot slip a serves-1 Drop through. */
const SERVES_ONE_RE = /\b(serves?\s*(only\s*)?(1|one)\b(?!\s*\d)|single[- ]serv\w*|(for|feeds?)\s+(1|one)\s+(person|people|guest)|one[- ]person)/i;

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Deterministic offer copy built from approved info alone. */
export function templateCopy(lines: DraftLine[]): { description: string; offerCopy: string } {
  const names = lines.map((l) => l.dish).join(" + ");
  const priced = lines.every((l) => l.priceCents !== null) ? ` for ${money(lines.reduce((s, l) => s + (l.priceCents ?? 0), 0))}` : "";
  return { description: `${names} from the restaurant's menu.`, offerCopy: `Pick up ${names} in one Drop${priced}.` };
}

/** Generated copy passes only if it names a draft dish, names no other menu dish, makes no popularity claim, and states no unapproved price. */
function copyOk(text: string, lines: DraftLine[], approved: ApprovedInfo): boolean {
  if (!text || CLAIM_RE.test(text)) return false;
  const low = text.toLowerCase();
  if (!lines.some((l) => low.includes(l.dish.toLowerCase()))) return false;
  const inDraft = new Set(lines.map((l) => l.dish.toLowerCase()));
  if (approved.menu.some((m) => !inDraft.has(m.dish.toLowerCase()) && low.includes(m.dish.toLowerCase()))) return false;
  const allowed = new Set(lines.flatMap((l) => (l.priceCents === null ? [] : [l.priceCents])));
  if (lines.every((l) => l.priceCents !== null)) allowed.add(lines.reduce((s, l) => s + (l.priceCents ?? 0), 0));
  for (const m of text.matchAll(MONEY_RE)) if (!allowed.has(Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0"))) return false;
  return true;
}

export async function createLlmDraft(args: { instruction: string; approved: ApprovedInfo; llm: LlmClient }): Promise<LlmDraftResult> {
  const { instruction, approved, llm } = args;
  // the serves-2 floor on the instruction itself: refused before the LLM is even asked
  if (SERVES_ONE_RE.test(instruction)) return { ok: false, notice: SERVES_FLOOR_NOTICE };

  let p: LlmProposal;
  try {
    // the client receives copies: it cannot mutate the approved info the validator then reads
    p = await llm({ instruction, approved: structuredClone(approved) });
    if (!p || typeof p !== "object") throw new Error("empty LLM output");
  } catch {
    return { ok: false, notice: LLM_FAILED_NOTICE };
  }

  // serves: a below-floor value is refused, never repaired. Absent -> the floor itself (2), which the instruction did not contradict.
  const rawServes = p.serves === undefined || p.serves === null || p.serves === "" ? "2" : String(p.serves);
  if (Number(rawServes) < 2) return { ok: false, notice: SERVES_FLOOR_NOTICE };
  if (servesError(rawServes)) return { ok: false, notice: SERVES_FLOOR_NOTICE };

  // dishes: only approved menu dishes survive, and each is read back from approved info (name, price, video as a unit)
  const named = Array.isArray(p.dishes) ? p.dishes.filter((d): d is string => typeof d === "string") : [];
  const lines: DraftLine[] = [];
  for (const n of named) {
    const item = approved.menu.find((m) => m.dish.toLowerCase() === n.trim().toLowerCase());
    if (!item || lines.some((l) => l.dish === item.dish)) continue;
    const price = typeof item.priceCents === "number" && Number.isInteger(item.priceCents) && item.priceCents > 0 ? item.priceCents : null;
    lines.push({ dish: item.dish, priceCents: price, videoUrl: item.videoUrl ? item.videoUrl : null });
  }
  if (!lines.length) return { ok: false, notice: NO_APPROVED_DISH_NOTICE };

  // timing: shape-checked here; a date with no times is a valid draft, a half-given window is not
  const timing: Partial<Timing> = { pickupDate: str(p.pickupDate), pickupStart: str(p.pickupStart), pickupEnd: str(p.pickupEnd) };
  if (Object.keys(timingErrors(timing, { allowDateOnly: true })).length) return { ok: false, notice: BAD_TIMING_NOTICE };

  const fallback = templateCopy(lines);
  const description = copyOk(str(p.description), lines, approved) ? str(p.description) : fallback.description;
  const offerCopy = copyOk(str(p.offerCopy), lines, approved) ? str(p.offerCopy) : fallback.offerCopy;

  // Drop has one media slot: a video is carried only for a single-dish draft, and only that dish's own approved video
  const video = lines.length === 1 ? lines[0].videoUrl : null;
  const notices = lines.length === 1 && !video ? [VIDEO_NEEDED_NOTICE] : [];
  const total = lines.every((l) => l.priceCents !== null) ? lines.reduce((s, l) => s + (l.priceCents ?? 0), 0) : 0;
  let drop: Drop;
  try {
    drop = createDraftDrop({
      restaurant: approved.restaurant, dishName: lines.map((l) => l.dish).join(" + "), description, offerCopy, serves: rawServes,
      mediaUrl: video ?? "", mediaKind: (video ? "video" : "") as MediaKind,
      priceCents: total, regularPriceCents: total, ...timing,
    });
  } catch {
    return { ok: false, notice: servesError(rawServes) ? SERVES_FLOOR_NOTICE : BAD_TIMING_NOTICE };
  }
  return { ok: true, drop, lines, notices };
}

/** Built-in deterministic client (no network, no key): reads dishes, an ISO pickup day and serves from the instruction. */
export const ruleBasedClient: LlmClient = async ({ instruction, approved }) => {
  const low = instruction.toLowerCase();
  const dishes = approved.menu.filter((m) => low.includes(m.dish.toLowerCase())).map((m) => m.dish);
  const day = /\b(\d{4}-\d{2}-\d{2})\b/.exec(instruction)?.[1];
  const serves = /\bserves?\s*(\d+)/i.exec(instruction);
  return { dishes, pickupDate: day, serves: serves ? (Number(serves[1]) >= 6 ? "6+" : serves[1]) : undefined };
};

declare global { interface Window { __HELLODROP_LLM__?: LlmClient } }
/** The seam the UI calls: an injected client (tests) or the built-in deterministic one. */
export function getLlmClient(): LlmClient {
  return (typeof window !== "undefined" && window.__HELLODROP_LLM__) || ruleBasedClient;
}

export const APPROVED_INFO_KEY = "hellodrop.approved-info.v1";
