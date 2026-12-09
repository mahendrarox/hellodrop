/** CLI: STAGING_URL and EXPECTED_COMMIT in env. Exit 1 = red (blocks promotion). */
import { runSmoke } from "../lib/release/smoke.ts";

const baseUrl = process.env.STAGING_URL ?? "";
const expectedCommit = process.env.EXPECTED_COMMIT ?? "";
if (!baseUrl) {
  console.error("STAGING_URL is not set");
  process.exit(1);
}
const res = await runSmoke({ baseUrl, expectedCommit, fetch: (u) => fetch(u, { cache: "no-store" }) });
if (res.ok) console.log(`smoke green: ${baseUrl} serves ${expectedCommit}`);
else {
  for (const f of res.failures) console.error(`SMOKE RED: ${f}`);
  process.exit(1);
}
