import type { ResearchResponse } from "./types";

export type SmokeCase = { label: string; query: { name: string; city: string; state: string }; response: ResearchResponse | null; error?: string };
export type Receipt = {
  acceptance: "blocked" | "live-evidence" | "not-live";
  reason: string;
  cases: { label: string; state: string; mode?: string; resolved?: string; sources?: string[]; proposals?: string[]; insufficiency?: string | null; usage?: unknown; unavailable?: string; candidates?: number; disclosures?: string[] }[];
};

/**
 * Sanitized receipt for the staging smoke run. Holds no tokens, headers or raw model text. Live research is told apart
 * from fixtures by report mode: only mode "live" counts, so fixture results can never read as operational proof.
 */
export function buildReceipt(cases: SmokeCase[], configured: boolean): Receipt {
  if (!configured) return { acceptance: "blocked", reason: "Staging URL or operator token not provided; staging acceptance is blocked, not operational.", cases: [] };
  const out: Receipt["cases"] = cases.map((c) => {
    const r = c.response;
    if (!r) return { label: c.label, state: "no-response", unavailable: c.error ?? "request failed" };
    if (r.state === "ok") return {
      label: c.label, state: r.state, mode: r.mode, resolved: `${r.resolved.name}, ${r.resolved.address}, ${r.resolved.city}, ${r.resolved.state}`,
      sources: r.sources.map((s) => s.url), proposals: r.proposals.map((p) => `#${p.rank} ${p.title}`), insufficiency: r.insufficiency, usage: r.usage,
      disclosures: [...r.flagged.map((f) => `${f.status}: ${f.kind}`), ...r.unknowns],
    };
    if (r.state === "ambiguous") return { label: c.label, state: r.state, candidates: r.candidates.length };
    if (r.state === "unavailable") return { label: c.label, state: r.state, unavailable: r.reason };
    return { label: c.label, state: r.state };
  });
  const dlf = out.find((c) => c.label === "dlf");
  const live = dlf?.state === "ok" && dlf.mode === "live";
  return live
    ? { acceptance: "live-evidence", reason: "DLF run was live research; needs separate human review of this receipt.", cases: out }
    : { acceptance: "not-live", reason: "No live DLF research result; do not claim operational.", cases: out };
}
