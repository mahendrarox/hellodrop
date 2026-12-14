/**
 * Issue #254 - the server path for one research request. Pure over injected deps so tests never touch the network.
 * Order: configuration -> operator auth (BEFORE any provider call) -> input -> rate limit -> resolve identity -> research.
 * Read-only: nothing here touches Drops, offers, messages, payments, inventory or publishing.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { buildReport, stateCode, parseCityState, signCandidate, verifyCandidate, type Merchant, type Report, type ResearchProvider, type Candidate, type Usage } from "./research";

export type ServiceEnv = { operatorToken?: string; envName: string };
export type RunLog = { at: string; operator: string; state: string; source?: string; usage?: Usage[] };
export type Limiter = { take(operator: string): "ok" | "busy" | "limited"; release(operator: string): void };
export type ResearchResponse =
  | { state: "ok"; runId: string; key: string; report: Report }
  | { state: "ambiguous"; runId: string; key: string; candidates: Candidate[] }
  | { state: "not_found" | "unavailable" | "unauthorized" | "bad_request" | "rate_limited"; runId: string; key: string; message: string };

export const TIMEOUT_MS = 90_000;
export const RATE_PER_MINUTE = 5;

/** Per-operator: one run in flight and a bounded number per minute. In-memory, so per server instance. */
export function makeLimiter(now: () => number = Date.now, perMinute = RATE_PER_MINUTE, maxConcurrent = 1): Limiter {
  const hits = new Map<string, number[]>(), inflight = new Map<string, number>();
  return {
    take(op) {
      if ((inflight.get(op) ?? 0) >= maxConcurrent) return "busy";
      const recent = (hits.get(op) ?? []).filter((t) => now() - t < 60_000);
      if (recent.length >= perMinute) { hits.set(op, recent); return "limited"; }
      hits.set(op, [...recent, now()]); inflight.set(op, (inflight.get(op) ?? 0) + 1); return "ok";
    },
    release(op) { const n = (inflight.get(op) ?? 1) - 1; if (n > 0) inflight.set(op, n); else inflight.delete(op); },
  };
}

const sha = (s: string) => createHash("sha256").update(s).digest();
export const operatorId = (token: string) => sha(token).toString("hex").slice(0, 12);
export function tokenOk(given: string | null | undefined, want: string | undefined): boolean {
  if (!want || !given) return false;
  return timingSafeEqual(sha(given), sha(want));
}

const tokenFrom = (h: { get(n: string): string | null }) => { const a = h.get("authorization"); return a?.startsWith("Bearer ") ? a.slice(7).trim() : h.get("x-operator-token"); };
const fail = (state: "not_found" | "unavailable" | "unauthorized" | "bad_request" | "rate_limited", message: string, runId = "", key = ""): { status: number; body: ResearchResponse } =>
  ({ status: { not_found: 200, unavailable: 503, unauthorized: 401, bad_request: 400, rate_limited: 429 }[state], body: { state, runId, key, message } });

export async function handleResearch(
  req: { headers: { get(n: string): string | null }; body: unknown },
  deps: { env: ServiceEnv; provider: ResearchProvider | null; limiter: Limiter; log: (r: RunLog) => void; now?: () => Date },
): Promise<{ status: number; body: ResearchResponse }> {
  const { env, provider, limiter } = deps;
  const b = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;
  const runId = typeof b.runId === "string" ? b.runId.slice(0, 64) : "", key = typeof b.key === "string" ? b.key.slice(0, 300) : "";
  if (!env.operatorToken) return fail("unavailable", "Research is unavailable: operator access is not configured on this server.", runId, key);
  const given = tokenFrom(req.headers);
  if (!tokenOk(given, env.operatorToken)) return fail("unauthorized", "Operator sign-in required.", runId, key);
  const op = operatorId(env.operatorToken);
  if (!provider) { deps.log({ at: new Date().toISOString(), operator: op, state: "unavailable" }); return fail("unavailable", "Research is unavailable: the research provider is not configured. No simulated data is shown.", runId, key); }
  const secret = env.operatorToken;
  let target: Candidate | null = null;
  let name = "", cityState = "";
  if (b.candidateId !== undefined) {
    target = verifyCandidate(b.candidateId, secret);
    if (!target) return fail("bad_request", "That restaurant selection is not valid. Search again and pick one of the listed matches.", runId, key);
  } else {
    name = typeof b.name === "string" ? b.name.trim().slice(0, 120) : "";
    cityState = typeof b.cityState === "string" ? b.cityState.trim().slice(0, 100) : "";
    if (!name || !parseCityState(cityState)) return fail("bad_request", "Enter a restaurant name and a city and state, like “Prosper, TX”.", runId, key);
  }
  const gate = limiter.take(op);
  if (gate !== "ok") return fail("rate_limited", gate === "busy" ? "A research run is already in progress. Wait for it to finish." : "Too many research runs. Try again in a minute.", runId, key);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  const now = deps.now ?? (() => new Date());
  const unavailable = (why: string) => { deps.log({ at: now().toISOString(), operator: op, state: `unavailable:${why}`, source: provider.kind }); return fail("unavailable", "Research is unavailable: the provider did not return a usable answer. No simulated data is shown.", runId, key); };
  try {
    let usedResolve: Usage = { provider: provider.kind, model: "", toolCalls: 0, inputTokens: 0, outputTokens: 0, elapsedMs: 0 };
    if (!target) {
      const loc = parseCityState(cityState)!;
      const res = await provider.resolve(name, cityState, ctl.signal);
      usedResolve = res.usage;
      // identity must really be in the requested city/state; anything else is not a candidate
      const here = res.candidates.filter((c) => c.name && c.city.toLowerCase() === loc.city.toLowerCase() && stateCode(c.state) === stateCode(loc.state));
      if (!here.length) { deps.log({ at: now().toISOString(), operator: op, state: "not_found", source: provider.kind, usage: [res.usage] }); return { status: 200, body: { state: "not_found", runId, key, message: "No restaurant with that name was found in that city and state." } }; }
      if (here.length > 1) { deps.log({ at: now().toISOString(), operator: op, state: "ambiguous", source: provider.kind, usage: [res.usage] }); return { status: 200, body: { state: "ambiguous", runId, key, candidates: here.slice(0, 5).map((m) => signCandidate(m, secret)) } }; }
      target = signCandidate(here[0], secret);
    }
    const m: Merchant = { name: target.name, address: target.address, city: target.city, state: target.state };
    const raw = await provider.research(m, ctl.signal);
    const report = buildReport(raw, target, provider.kind, usedResolve, now());
    deps.log({ at: now().toISOString(), operator: op, state: report.proposals.length ? "ok" : "insufficient", source: provider.kind, usage: report.usage });
    return { status: 200, body: { state: "ok", runId, key, report } };
  } catch (e) {
    return unavailable(ctl.signal.aborted ? "timeout" : e instanceof Error ? e.name : "error");
  } finally { clearTimeout(timer); limiter.release(op); }
}
