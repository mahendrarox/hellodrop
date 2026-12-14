import { resolveEnv } from "../../env/guards";
import { createOpenAiProvider, readProviderConfig } from "./openai-provider";
import { ProviderError, type Candidate, type ProviderResult, type ResearchProvider, type ResearchResponse, type Target } from "./types";
import { cleanResearch, pickResolved, readCandidates, sameArea } from "./validate";

export type Limiter = { take(operator: string, now: number): "ok" | "busy" | "rate"; release(operator: string): void };

/** Per-operator limits: one run in flight and a bounded number per window. */
export function createLimiter(max = 6, windowMs = 60 * 60_000, maxConcurrent = 1): Limiter {
  const hits = new Map<string, number[]>(); const inflight = new Map<string, number>();
  return {
    take(op, now) {
      if ((inflight.get(op) ?? 0) >= maxConcurrent) return "busy";
      const recent = (hits.get(op) ?? []).filter((t) => now - t < windowMs);
      if (recent.length >= max) { hits.set(op, recent); return "rate"; }
      hits.set(op, [...recent, now]); inflight.set(op, (inflight.get(op) ?? 0) + 1); return "ok";
    },
    release(op) { inflight.set(op, Math.max(0, (inflight.get(op) ?? 1) - 1)); },
  };
}

const clean = (s: unknown, n: number) => (typeof s === "string" ? s.trim().slice(0, n) : "");

/** Parses and bounds the request. Returns null when name, city or state is missing. */
export function readTarget(body: unknown): { target: Target; selected: Candidate | null; runId: string } | null {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const target = { name: clean(b.name, 120), city: clean(b.city, 80), state: clean(b.state, 40) };
  if (!target.name || !target.city || !target.state) return null;
  const s = b.selected && typeof b.selected === "object" ? (b.selected as Record<string, unknown>) : null;
  const selected = s ? { name: clean(s.name, 120), address: clean(s.address, 200), city: clean(s.city, 80), state: clean(s.state, 40), ...(clean(s.website, 300) ? { website: clean(s.website, 300) } : {}) } : null;
  return { target, selected, runId: clean(b.runId, 60) || "run" };
}

export type Deps = { provider: ResearchProvider | null; env: string; now?: () => Date; signal?: AbortSignal };

/** Provider selection: fixtures only on explicit opt-in outside production; never as a fallback. */
export function selectProvider(env: Record<string, string | undefined>, fixture: () => ResearchProvider): ResearchProvider | null {
  if (env.HUNTER_RESEARCH_PROVIDER === "fixture" && resolveEnv(env) !== "production") return fixture();
  const cfg = readProviderConfig(env);
  return cfg ? createOpenAiProvider(cfg) : null;
}

const unavailable = (runId: string, e: unknown): ResearchResponse => {
  if (e instanceof ProviderError) return { state: "unavailable", runId, reason: e.reason, message: e.message };
  return { state: "unavailable", runId, reason: "provider-error", message: "The research provider failed." };
};
const noCitations = (r: ProviderResult) => r.citations.length === 0;

export async function runResearch(input: { target: Target; selected: Candidate | null; runId: string }, deps: Deps): Promise<ResearchResponse> {
  const { target, selected, runId } = input;
  if (!deps.provider) return { state: "unavailable", runId, reason: "missing-config", message: "Research is not configured on this server (no provider key). Nothing was simulated." };
  const signal = deps.signal ?? new AbortController().signal;
  const now = (deps.now ?? (() => new Date()))();
  try {
    let resolved: Candidate;
    if (selected) {
      // A human-selected candidate must still be in the requested city/state.
      if (!sameArea(selected, target) || !selected.name) return { state: "rejected", runId, message: "That candidate is not in the requested city and state." };
      resolved = selected;
    } else {
      const r = await deps.provider.resolve(target, signal);
      const cands = readCandidates(r.data, target);
      if (cands.length === 0) return { state: "not-found", runId, target };
      const one = pickResolved(cands, target);
      if (!one) return { state: "ambiguous", runId, target, candidates: cands.slice(0, 5) };
      resolved = one;
    }
    const res = await deps.provider.research(resolved, signal);
    if (noCitations(res)) return { state: "unavailable", runId, reason: "empty-search", message: "The search returned no sources, so there is nothing to report." };
    if (!res.data) return { state: "unavailable", runId, reason: "bad-output", message: "The provider's answer could not be read." };
    const c = cleanResearch(res.data, res.citations, now, resolved.name);
    return {
      state: "ok", mode: deps.provider.mode, env: deps.env, runId, target, resolved, generatedAt: now.toISOString(),
      sources: c.sources, claims: c.claims, flagged: c.flagged, unknowns: c.unknowns, proposals: c.proposals,
      insufficiency: c.proposals.length === 0 ? "Evidence is too weak to recommend a Drop. No proposal is made." : null,
      usage: res.usage, persistence: "session-only", unconfirmed: true,
    };
  } catch (e) {
    if (signal.aborted) return { state: "unavailable", runId, reason: "timeout", message: "The run was cancelled." };
    return unavailable(runId, e);
  }
}
