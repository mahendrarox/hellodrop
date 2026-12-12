import { APPROVED_INFO } from "../../../lib/hunter/approved-info";
import { draftFromInstruction, newDraftId, ruleBasedClient, type ApprovedInfo, type DraftOutcome, type LlmClient } from "../../../lib/hunter/llm-draft";
import { addDropUnique } from "./store";

/** Test seam in the browser: this localStorage key set to "1" makes the LLM call fail (RD-09). */
export const LLM_FAIL_KEY = "hellodrop.llm.fail";
const appClient: LlmClient = (req) => {
  if (typeof localStorage !== "undefined" && localStorage.getItem(LLM_FAIL_KEY) === "1") return Promise.reject(new Error("LLM unavailable"));
  return ruleBasedClient(req);
};

/**
 * Instruction -> unpublished draft, stored inside the cross-tab transaction next to any other draft.
 * A duplicate id is retried with a fresh id, never overwritten. Nothing is stored on any refusal.
 */
export async function createLlmDraft(instruction: string, opts: { approved?: ApprovedInfo; client?: LlmClient; now?: Date; makeId?: () => string } = {}): Promise<DraftOutcome> {
  const makeId = opts.makeId ?? newDraftId;
  const out = await draftFromInstruction(instruction, opts.approved ?? APPROVED_INFO, opts.client ?? appClient, opts.now, makeId);
  if (!out.ok) return out;
  try {
    const stored = await addDropUnique(out.drop, newDraftId);
    return { ...out, drop: stored };
  } catch (e) {
    // the specific storage refusal is carried to the caller as written; it is never mapped to a generic notice
    return { ok: false, notice: e instanceof Error && e.message ? e.message : "Draft not created — the draft could not be saved." };
  }
}
