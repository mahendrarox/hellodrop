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
  fetch: FetchLike;
  /** When given, /api/version must report exactly this environment. */
  expectedEnvironment?: "staging" | "production";
  /** When given, /api/version must report exactly this Supabase project ref. */
  expectedSupabaseRef?: string;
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
    const body = (await r.json()) as {
      commit?: string | null; environment?: string | null; supabaseRef?: string | null;
      paymentMode?: string; messaging?: string;
    };
    if (!r.ok) failures.push(`/api/version returned HTTP ${r.status}`);
    else if (!opts.expectedCommit) failures.push("expected commit (main HEAD) not provided");
    else if (body.commit !== opts.expectedCommit)
      failures.push(`deployed commit ${body.commit ?? "unknown"} is not main HEAD ${opts.expectedCommit}`);
    if (r.ok) checkIsolation(body, opts, failures);
  } catch (e) {
    failures.push(`/api/version unreachable: ${(e as Error).message}`);
  }
  return { ok: failures.length === 0, failures };
}

/** Environment-isolation checks (spec §76, UC-800). Values are never echoed. */
function checkIsolation(
  body: { environment?: string | null; supabaseRef?: string | null; paymentMode?: string; messaging?: string },
  opts: { expectedEnvironment?: string; expectedSupabaseRef?: string },
  failures: string[],
): void {
  const expected = opts.expectedEnvironment;
  if (expected && body.environment !== expected)
    failures.push(`environment mismatch: expected ${expected}, deployment reports ${body.environment ?? "unknown"}`);
  const env = expected ?? body.environment;
  if (body.paymentMode === "invalid") failures.push("paymentMode is invalid");
  else if (expected && body.paymentMode === undefined) failures.push("paymentMode not reported");
  else if (env === "staging" && body.paymentMode === "live") failures.push("staging reports a live paymentMode");
  else if (env === "production" && body.paymentMode === "test") failures.push("production reports a test paymentMode");
  else if (body.paymentMode !== undefined && !["test", "live", "off"].includes(body.paymentMode))
    failures.push("paymentMode is invalid");
  if (env === "production" && body.messaging !== "off") failures.push("production messaging is not off");
  if (opts.expectedSupabaseRef && body.supabaseRef !== opts.expectedSupabaseRef)
    failures.push("supabaseRef does not match the expected database project");
}
