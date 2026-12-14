/**
 * Issue #254 - Hunter live restaurant research. Types shared by server and Studio.
 * Read-only: nothing here creates or changes a Drop, contacts anyone, or publishes.
 */
export type Target = { name: string; city: string; state: string };
export type Candidate = { name: string; address: string; city: string; state: string; website?: string; sourceUrl?: string };

export type ClaimKind = "menu" | "price" | "review" | "promotion" | "safety" | "comparable";
/** observation = seen on a source; estimate = inferred; conflicting/stale/unknown = flagged; unsupported = no traceable source. */
export type ClaimStatus = "observation" | "estimate" | "conflicting" | "stale" | "unknown" | "unsupported";

export type Source = { url: string; title: string; retrievedAt: string };
export type Claim = {
  id: string; kind: ClaimKind; text: string; status: ClaimStatus;
  sourceUrl: string | null; sourceTitle: string | null; retrievedAt: string | null;
  dish?: string; priceCents?: number; observedOn?: string; channel?: string;
  /** Why it was flagged (not trusted evidence). */
  flag?: string;
};

export type Economics = {
  illustrative: true; unitPriceCents: number; quantity: number; grossCents: number;
  scenarios: { label: string; feePct: number; feeCents: number; netCents: number }[];
  note: string;
};
export type Comparison =
  | { verified: true; retailCents: number; bundleCents: number; savingsCents: number; portion: string; sourceUrl: string }
  | { verified: false; note: string };

export type Proposal = {
  rank: number; title: string; kind: "bundle" | "family-tray";
  dishes: { name: string; priceCents: number; claimId: string; sourceUrl: string }[];
  portion: string; serves: number; priceCents: number; quantity: number; pickupWindow: string;
  rationale: string; facts: string[]; assumptions: string[]; risks: string[]; questions: string[];
  comparison: Comparison; economics: Economics; unconfirmed: true;
};

export type Usage = { model: string; toolCalls: number; inputTokens: number; outputTokens: number };
export type Report = {
  state: "ok"; mode: "live" | "fixture"; env: string; runId: string; target: Target; resolved: Candidate;
  generatedAt: string; sources: Source[]; claims: Claim[]; flagged: Claim[]; unknowns: string[];
  proposals: Proposal[]; insufficiency: string | null; usage: Usage; persistence: "session-only"; unconfirmed: true;
};
export type UnavailableReason = "missing-config" | "timeout" | "provider-error" | "empty-search" | "bad-output";
export type ResearchResponse =
  | Report
  | { state: "ambiguous"; runId: string; target: Target; candidates: Candidate[] }
  | { state: "not-found"; runId: string; target: Target }
  | { state: "unavailable"; runId: string; reason: UnavailableReason; message: string }
  | { state: "rejected"; runId: string; message: string };

/** What a provider hands back: parsed model JSON plus provider-reported citations and usage. */
export type ProviderResult = { data: unknown; citations: { url: string; title: string }[]; usage: Usage };
export class ProviderError extends Error {
  constructor(readonly reason: UnavailableReason, message: string) { super(message); }
}
export interface ResearchProvider {
  mode: "live" | "fixture";
  resolve(target: Target, signal: AbortSignal): Promise<ProviderResult>;
  research(resolved: Candidate, signal: AbortSignal): Promise<ProviderResult>;
}
