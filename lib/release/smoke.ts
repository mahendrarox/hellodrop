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
    const body = (await r.json()) as { commit?: string | null };
    if (!r.ok) failures.push(`/api/version returned HTTP ${r.status}`);
    else if (!opts.expectedCommit) failures.push("expected commit (main HEAD) not provided");
    else if (body.commit !== opts.expectedCommit)
      failures.push(`deployed commit ${body.commit ?? "unknown"} is not main HEAD ${opts.expectedCommit}`);
  } catch (e) {
    failures.push(`/api/version unreachable: ${(e as Error).message}`);
  }
  return { ok: failures.length === 0, failures };
}
