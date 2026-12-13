/**
 * Post-deploy smoke check (Issue #135). Pure logic: the caller supplies fetch,
 * so the same code is tested offline and run against staging.
 */
export const SMOKE_PATHS = ["/", "/studio", "/studio/discover", "/studio/drops"] as const;

export type SmokeResult = { ok: boolean; failures: string[] };
type FetchLike = (url: string) => Promise<{ status: number; ok: boolean; json(): Promise<unknown> }>;

export async function runSmoke(opts: {
  baseUrl: string;
  expectedCommit: string;
  /** Optional comparison only; schema and safety checks always run. */
  expectedEnvironment?: string;
  expectedSupabaseRef?: string;
  fetch: FetchLike;
}): Promise<SmokeResult> {
  const base = opts.baseUrl.replace(/\/+$/, "");
  const failures: string[] = [];
  for (const p of SMOKE_PATHS) {
    try {
      const r = await opts.fetch(base + p);
      if (!r.ok) failures.push(`${p} returned HTTP ${r.status}`);
    } catch (e) {
      failures.push(`${p} unreachable: ${(e as Error).message}`);
    }
  }
  try {
    const r = await opts.fetch(base + "/api/version");
    const body = (await r.json()) as Record<string, unknown> | null;
    if (!r.ok) failures.push(`/api/version returned HTTP ${r.status}`);
    else {
      if (!opts.expectedCommit) failures.push("expected commit (main HEAD) not provided");
      else if (body?.commit !== opts.expectedCommit)
        failures.push(`deployed commit ${String(body?.commit ?? "unknown")} is not main HEAD ${opts.expectedCommit}`);
      failures.push(...validateDiagnostics(body, opts));
    }
  } catch (e) {
    failures.push(`/api/version unreachable: ${(e as Error).message}`);
  }
  return { ok: failures.length === 0, failures };
}

/** Same project-ref format as lib/env/guards.ts; staging alone may report the two explicit local identifiers the startup guard returns. */
const PROJECT_REF_RE = /^[a-z0-9]{8,}$/;
const STAGING_LOCAL_REFS = ["local:localhost", "local:127.0.0.1"];

/** Complete schema + safety validation. Only comparison with expectations is optional. */
export function validateDiagnostics(
  body: Record<string, unknown> | null,
  expected: { expectedEnvironment?: string; expectedSupabaseRef?: string } = {},
): string[] {
  const f: string[] = [];
  if (!body || typeof body !== "object") return ["/api/version body is not an object"];
  const { environment, supabaseRef, paymentMode, messaging } = body;
  const envOk = environment === "staging" || environment === "production";
  if (!envOk) f.push(`environment is ${JSON.stringify(environment ?? null)}; must be exactly staging or production`);
  if (typeof supabaseRef !== "string" || supabaseRef === "") f.push("supabaseRef is missing or invalid");
  else if (!PROJECT_REF_RE.test(supabaseRef) && !(environment === "staging" && STAGING_LOCAL_REFS.includes(supabaseRef)))
    f.push("supabaseRef is not a legal database identity for this environment");
  if (!["test", "live", "none"].includes(paymentMode as string)) {
    f.push(`paymentMode is ${JSON.stringify(paymentMode ?? null)}; must be test, live or none`);
  } else if (envOk) {
    if (environment === "staging" && paymentMode === "live") f.push("staging reports a live payment mode");
    if (environment === "production" && paymentMode === "test") f.push("production reports a test payment mode");
  }
  if (messaging !== "off" && messaging !== "live") f.push("messaging is missing or invalid");
  else if (environment === "production" && messaging !== "off") f.push("production messaging is not off");
  if (expected.expectedEnvironment && environment !== expected.expectedEnvironment)
    f.push(`environment ${JSON.stringify(environment ?? null)} is not the expected ${expected.expectedEnvironment}`);
  if (expected.expectedSupabaseRef && supabaseRef !== expected.expectedSupabaseRef)
    f.push("supabaseRef does not match the expected database ref");
  return f;
}
