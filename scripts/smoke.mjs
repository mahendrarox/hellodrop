#!/usr/bin/env node
/**
 * Post-deploy smoke test. Usage: node scripts/smoke.mjs <baseUrl> <expectedSha>
 *
 * Proves the deployed app booted (so the startup env guards passed): /,
 * /discover and /drops must answer 200, and /api/version must report the
 * expected commit (main HEAD). Exits 1 on any failure.
 */
const PAGES = ["/", "/discover", "/drops"];

export async function runSmoke(baseUrl, expectedSha, fetchImpl = fetch) {
  const base = baseUrl.replace(/\/+$/, "");
  const failures = [];
  for (const p of PAGES) {
    try {
      const r = await fetchImpl(base + p, { redirect: "follow" });
      if (r.status !== 200) failures.push(`${p} answered ${r.status}`);
    } catch (e) {
      failures.push(`${p} unreachable: ${e.message}`);
    }
  }
  try {
    const r = await fetchImpl(base + "/api/version");
    const body = r.status === 200 ? await r.json() : null;
    if (!body) failures.push(`/api/version answered ${r.status}`);
    else if (!expectedSha || body.commit !== expectedSha)
      failures.push(`deployed commit ${body.commit} != expected ${expectedSha}`);
  } catch (e) {
    failures.push(`/api/version failed: ${e.message}`);
  }
  return { ok: failures.length === 0, failures };
}

import { pathToFileURL } from "node:url";

async function main() {
  const [, , url, sha] = process.argv;
  if (!url || !sha) {
    console.error("usage: smoke.mjs <baseUrl> <expectedSha>");
    process.exit(2);
  }
  const { ok, failures } = await runSmoke(url, sha);
  if (!ok) {
    for (const f of failures) console.error(`SMOKE FAIL: ${f}`);
    process.exit(1);
  }
  console.log(`smoke ok: ${url} serves ${sha}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
