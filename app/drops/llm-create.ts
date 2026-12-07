import { APPROVED_INFO } from "../../lib/hunter/approved-info";
import { BAD_TIMING_NOTICE, draftFromInstruction, newDraftId, ruleBasedClient, LLM_FAIL_NOTICE, type ApprovedInfo, type DraftOutcome, type LlmClient } from "../../lib/hunter/llm-draft";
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
    return { ok: false, notice: /valid|exist|date|time/i.test(String((e as Error).message)) ? BAD_TIMING_NOTICE : LLM_FAIL_NOTICE };
  }
}
