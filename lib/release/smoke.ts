/**
 * Post-deploy smoke check (Issue #135). Pure logic: the caller supplies fetch,
 * so the same code is tested offline and run against staging.
 */
export const SMOKE_PATHS = ["/", "/studio", "/studio/discover", "/studio/drops"] as const;

export type SmokeResult = { ok: boolean; failures: string[] };
type FetchLike = (url: string) => Promise<{ status: number; ok: boolean; json(): Promise<unknown> }>;

/**
 * Validate the COMPLETE /api/version diagnostic schema and its safety
 * conditions. Always runs; the expected values only add comparisons.
 * Anything missing or invalid is a failure, never a skip.
 */
export function validateDiagnostics(
  body: Record<string, unknown>,
  expected: { environment?: string; supabaseRef?: string } = {},
): string[] {
  const f: string[] = [];
  const { environment, supabaseRef, paymentMode, messaging } = body;
  const envOk = environment === "staging" || environment === "production";
  if (!envOk) f.push(`environment is ${JSON.stringify(environment ?? null)}, not exactly staging or production`);
  if (typeof supabaseRef !== "string" || supabaseRef === "") f.push("supabaseRef is missing or invalid");
  if (paymentMode !== "none" && paymentMode !== "test" && paymentMode !== "live") {
    f.push(`paymentMode is ${JSON.stringify(paymentMode ?? null)}, missing or invalid`);
  } else if (envOk) {
    if (environment === "staging" && paymentMode === "live") f.push("staging reports a LIVE payment mode");
    if (environment === "production" && paymentMode === "test") f.push("production reports a TEST payment mode");
  }
  if (messaging !== "off" && messaging !== "live") f.push(`messaging is ${JSON.stringify(messaging ?? null)}, missing or invalid`);
  else if (envOk && environment === "production" && messaging === "live") f.push("production reports messaging LIVE");
  if (expected.environment !== undefined && environment !== expected.environment) {
    f.push(`environment ${JSON.stringify(environment ?? null)} is not the expected ${expected.environment}`);
  }
  if (expected.supabaseRef !== undefined && supabaseRef !== expected.supabaseRef) {
    f.push("supabaseRef does not match the expected database project");
  }
  return f;
}

export async function runSmoke(opts: {
  baseUrl: string;
  expectedCommit: string;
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
    const raw = await r.json();
    const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (!r.ok) failures.push(`/api/version returned HTTP ${r.status}`);
    else {
      if (!opts.expectedCommit) failures.push("expected commit (main HEAD) not provided");
      else if (body.commit !== opts.expectedCommit)
        failures.push(`deployed commit ${body.commit ?? "unknown"} is not main HEAD ${opts.expectedCommit}`);
      failures.push(
        ...validateDiagnostics(body, {
          environment: opts.expectedEnvironment || undefined,
          supabaseRef: opts.expectedSupabaseRef || undefined,
        }),
      );
    }
  } catch (e) {
    failures.push(`/api/version unreachable: ${(e as Error).message}`);
  }
  return { ok: failures.length === 0, failures };
}
