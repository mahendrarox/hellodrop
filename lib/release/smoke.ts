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
    const body = (await r.json()) as Record<string, unknown>;
    if (!r.ok) failures.push(`/api/version returned HTTP ${r.status}`);
    else if (!opts.expectedCommit) failures.push("expected commit (main HEAD) not provided");
    else if (body.commit !== opts.expectedCommit)
      failures.push("deployed commit is not main HEAD");
    const target = opts.expectedEnvironment;
    if (target !== undefined || "paymentMode" in body) {
      const actual = body.environment;
      if ((actual !== "production" && actual !== "staging") || (target !== undefined && target !== actual))
        failures.push("environment mismatch");
      if (body.paymentMode !== "off" && body.paymentMode !== (actual === "production" ? "live" : "test"))
        failures.push("invalid checkout mode");
      if (body.messaging !== "off" && !(actual === "staging" && body.messaging === "live"))
        failures.push("invalid messaging mode");
      if (typeof body.supabaseRef !== "string" || !/^[a-z0-9]{8,}$/.test(body.supabaseRef))
        failures.push("invalid hosted database");
    }
    if (opts.expectedSupabaseRef !== undefined && (!opts.expectedSupabaseRef || body.supabaseRef !== opts.expectedSupabaseRef))
      failures.push("database mismatch");
  } catch (e) {
    failures.push(`/api/version unreachable: ${(e as Error).message}`);
  }
  return { ok: failures.length === 0, failures };
}
