/**
 * Issue #274 - Gate 3 round 3 release-control repairs on the PR #250 baseline.
 * Behavioral where possible: workflow shell steps and the smoke CLI are executed, not string-matched.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { assertSupabaseSeparation, GuardRefusal } from "../../lib/env/guards.ts";
import { diagnostics } from "../../lib/env/diagnostics.ts";

const read = (p: string) => readFileSync(new URL("../../" + p, import.meta.url), "utf8");
const STG = "stagingprojectref", PRD = "productionprojref";

/** Extract the `run:` body of a named step from a workflow file. */
function stepRun(file: string, name: string): string {
  const text = read(file);
  const at = text.indexOf(`- name: ${name}`);
  assert.ok(at >= 0, `step ${name} missing`);
  const rest = text.slice(at);
  const r = /\n\s+run: \|\n((?:\s{10,}.*\n?)+)/.exec(rest);
  assert.ok(r, "run block missing");
  return r[1].replace(/^ {10}/gm, "");
}
function runBash(script: string, env: Record<string, string>) {
  return spawnSync("bash", ["-c", script], { env: { NODE_ENV: "test", PATH: process.env.PATH ?? "", ...env }, encoding: "utf8" });
}

test("[#274 RD-01] promote validates both expected refs (present, well-formed, distinct) before any vercel promote", () => {
  const text = read(".github/workflows/promote-production.yml");
  const validateAt = text.indexOf("- name: Validate expected database references");
  assert.ok(validateAt >= 0);
  assert.ok(validateAt < text.indexOf("vercel promote"), "validation must precede promote");
  assert.ok(validateAt < text.indexOf("- uses: actions/checkout"), "validation precedes any install/network step");
  const script = stepRun(".github/workflows/promote-production.yml", "Validate expected database references");
  const run = (s: string, p: string) => runBash(script, { STAGING_REF: s, PRODUCTION_REF: p });
  assert.equal(run(STG, PRD).status, 0);
  for (const [s, p] of [["", PRD], [STG, ""], ["", ""], ["BAD!", PRD], [STG, "short"], [STG, "UPPERCASE1234"], [STG, STG]]) {
    assert.notEqual(run(s, p).status, 0, `must refuse ${JSON.stringify([s, p])}`);
  }
  // Post-promotion smoke preserved.
  assert.ok(text.indexOf("vercel promote") < text.indexOf("Verify production serves main HEAD after promotion"));
  assert.match(text, /EXPECTED_ENVIRONMENT: production/);
});

test("[#274 RD-02] daily drift is bound to staging and requires the independent staging ref", () => {
  const text = read(".github/workflows/daily-drift.yml");
  assert.match(text, /EXPECTED_ENVIRONMENT: staging/);
  assert.match(text, /EXPECTED_SUPABASE_REF: \$\{\{ vars\.EXPECTED_STAGING_SUPABASE_REF \}\}/);
  assert.match(text, /REQUIRE_EXPECTED_SUPABASE_REF: "true"/);
  assert.ok(text.indexOf("EXPECTED_ENVIRONMENT: staging") < text.indexOf("scripts/smoke.ts"));
  assert.doesNotMatch(text, /EXPECTED_PRODUCTION/);
});

test("[#274 RD-03] a configured payment link without the public env marker is invalid, never live-ready; no link stays none", () => {
  const base = { NODE_ENV: "development", DEALSPRO_ENV: "production", STRIPE_SECRET_KEY: ["sk", "live", "x"].join("_"),
    NEXT_PUBLIC_SUPABASE_URL: "https://productionprojref.supabase.co",
    DEALSPRO_STAGING_SUPABASE_REF: STG, DEALSPRO_PRODUCTION_SUPABASE_REF: PRD };
  const live = "https://buy.stripe.com/abc";
  assert.equal(diagnostics({ ...base, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: live }).paymentMode, "invalid");
  assert.equal(diagnostics({ ...base, NEXT_PUBLIC_DEALSPRO_ENV: "production", NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: live }).paymentMode, "live");
  assert.equal(diagnostics({ ...base }).paymentMode, "none");
  assert.equal(diagnostics({ ...base, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "" }).paymentMode, "none");
  const stg = { ...base, DEALSPRO_ENV: "staging", STRIPE_SECRET_KEY: ["sk", "test", "x"].join("_"), NEXT_PUBLIC_SUPABASE_URL: `https://${STG}.supabase.co`,
    NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "https://buy.stripe.com/test_abc" };
  assert.equal(diagnostics(stg).paymentMode, "invalid");
  assert.equal(diagnostics({ ...stg, NEXT_PUBLIC_DEALSPRO_ENV: "staging" }).paymentMode, "test");
});

test("[#274 RD-04] hosted Supabase URL must be the canonical https origin; approved loopback preserved", () => {
  const cfg = { DEALSPRO_ENV: "staging", DEALSPRO_STAGING_SUPABASE_REF: STG, DEALSPRO_PRODUCTION_SUPABASE_REF: PRD };
  const ok = (u: string) => assertSupabaseSeparation({ ...cfg, NEXT_PUBLIC_SUPABASE_URL: u });
  assert.equal(ok(`https://${STG}.supabase.co`), STG);
  assert.equal(ok(`https://${STG}.supabase.co/`), STG);
  for (const u of [
    `http://${STG}.supabase.co`, `https://user:pw@${STG}.supabase.co`, `https://${STG}.supabase.co:8443`,
    `https://${STG}.supabase.co/rest/v1`, `https://${STG}.supabase.co/?x=1`, `https://${STG}.supabase.co/#f`,
    `https://x.${STG}.supabase.co`, `https://${STG}.supabase.co\\@evil.com`, `https://evil.com@${STG}.supabase.co`,
  ]) assert.throws(() => ok(u), GuardRefusal, u);
  assert.equal(ok("http://127.0.0.1:54321"), "local:127.0.0.1");
  assert.equal(ok("http://localhost:54321"), "local:localhost");
});

async function cli(env: Record<string, string>) {
  let hits = 0;
  const srv = createServer((req, res) => {
    hits++;
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/version") res.end(JSON.stringify({ commit: "abc", environment: "staging", supabaseRef: STG, paymentMode: "none", messaging: "off" }));
    else res.end("{}");
  });
  srv.listen(0, "127.0.0.1"); await once(srv, "listening");
  const port = (srv.address() as { port: number }).port;
  const r = await new Promise<{ status: number | null; err: string }>((resolve) => {
    const c = spawn("node", ["--import", "tsx", "scripts/smoke.ts"], { cwd: new URL("../../", import.meta.url),
      env: { NODE_ENV: "test", PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", STAGING_URL: `http://127.0.0.1:${port}`, EXPECTED_COMMIT: "abc", ...env } });
    let err = "";
    c.stderr.on("data", (d) => { err += d; });
    c.on("close", (status) => resolve({ status, err }));
  });
  srv.close();
  return { ...r, hits };
}

test("[#274 RD-05] smoke CLI: missing/empty/malformed required ref exits nonzero before any request; valid ref passes the gate", async () => {
  const req = { REQUIRE_EXPECTED_SUPABASE_REF: "true", EXPECTED_ENVIRONMENT: "staging" };
  for (const bad of [{} as Record<string, string>, { EXPECTED_SUPABASE_REF: "" }, { EXPECTED_SUPABASE_REF: "NOT A REF" }, { EXPECTED_SUPABASE_REF: "short" }]) {
    const r = await cli({ ...req, ...bad });
    assert.notEqual(r.status, 0, JSON.stringify(bad));
    assert.equal(r.hits, 0, "no network request before the gate");
  }
  const noEnv = await cli({ REQUIRE_EXPECTED_SUPABASE_REF: "true", EXPECTED_SUPABASE_REF: STG });
  assert.notEqual(noEnv.status, 0); assert.equal(noEnv.hits, 0);
  const good = await cli({ ...req, EXPECTED_SUPABASE_REF: STG });
  assert.equal(good.status, 0, good.err); assert.ok(good.hits > 0);
  const wrong = await cli({ ...req, EXPECTED_SUPABASE_REF: PRD });
  assert.notEqual(wrong.status, 0);
});
