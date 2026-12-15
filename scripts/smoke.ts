/** CLI (async main, so it also runs when tsx treats this file as CommonJS): STAGING_URL and EXPECTED_COMMIT in env; optional EXPECTED_ENVIRONMENT / EXPECTED_SUPABASE_REF. Exit 1 = red (blocks promotion). */
import { runSmoke } from "../lib/release/smoke.ts";
import { PROJECT_REF_RE } from "../lib/env/guards.ts";

async function main(): Promise<void> {
  const baseUrl = process.env.STAGING_URL ?? "";
  const expectedCommit = process.env.EXPECTED_COMMIT ?? "";
  if (!baseUrl) {
    console.error("STAGING_URL is not set");
    process.exit(1);
  }
  const expectedEnvironment = process.env.EXPECTED_ENVIRONMENT || undefined;
  const expectedSupabaseRef = process.env.EXPECTED_SUPABASE_REF || undefined;
  // Workflows that gate on an independently maintained expected ref set this: empty = red, never skipped.
  if (process.env.REQUIRE_EXPECTED_SUPABASE_REF === "true") {
    if (!expectedSupabaseRef) {
      console.error("SMOKE RED: EXPECTED_SUPABASE_REF is required here but missing or empty (set the GitHub repository variable)");
      process.exit(1);
    }
    if (!PROJECT_REF_RE.test(expectedSupabaseRef)) {
      console.error("SMOKE RED: EXPECTED_SUPABASE_REF is not a valid Supabase project ref");
      process.exit(1);
    }
    if (expectedEnvironment !== "staging" && expectedEnvironment !== "production") {
      console.error("SMOKE RED: EXPECTED_ENVIRONMENT must be exactly staging or production when an expected ref is required");
      process.exit(1);
    }
  }
  const res = await runSmoke({ baseUrl, expectedCommit, expectedEnvironment, expectedSupabaseRef, fetch: (u) => fetch(u, { cache: "no-store" }) });
  if (res.ok) console.log(`smoke green: ${baseUrl} serves ${expectedCommit}`);
  else {
    for (const f of res.failures) console.error(`SMOKE RED: ${f}`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(`SMOKE RED: ${(e as Error).message}`);
  process.exit(1);
});
