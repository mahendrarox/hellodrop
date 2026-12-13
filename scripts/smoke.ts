/** CLI (async main, so it also runs when tsx treats this file as CommonJS): STAGING_URL and EXPECTED_COMMIT in env. Exit 1 = red (blocks promotion). */
import { runSmoke } from "../lib/release/smoke.ts";

async function main(): Promise<void> {
  const baseUrl = process.env.STAGING_URL ?? "";
  const expectedCommit = process.env.EXPECTED_COMMIT ?? "";
  if (!baseUrl) {
    console.error("STAGING_URL is not set");
    process.exit(1);
  }
  const res = await runSmoke({ baseUrl, expectedCommit, expectedEnvironment: process.env.EXPECTED_ENVIRONMENT,
    expectedSupabaseRef: process.env.EXPECTED_SUPABASE_REF,
    fetch: (u) => fetch(u, { cache: "no-store", redirect: "error" }) });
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
