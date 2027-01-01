/** CLI (async main, so it also runs when tsx treats this file as CommonJS): STAGING_URL and EXPECTED_COMMIT in env. Exit 1 = red (blocks promotion). */
import { verifyStagingVersions } from "../lib/release/version.ts";
import { runSmoke } from "../lib/release/smoke.ts";

async function main(): Promise<void> {
  if (process.argv.includes("--protected")) {
    const {protectedSmoke} = await import("../lib/release/protected-smoke.ts");
    try {
      await protectedSmoke(process.env);
      console.log("Verified protected staging identity and role access");
    } catch {
      console.error("Protected smoke failed. Check deployment identity, aliases and role sessions.");
      process.exitCode = 1;
    }
    return;
  }
  const baseUrl = process.env.STAGING_URL ?? "";
  const expectedCommit = process.env.EXPECTED_COMMIT ?? "";
  if (process.argv.includes("--versions")) {
    await verifyStagingVersions(expectedCommit);
    console.log("Both private staging hosts serve " + expectedCommit);
    return;
  }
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
}

main().catch((e) => {
  console.error(`SMOKE RED: ${(e as Error).message}`);
  process.exit(1);
});
