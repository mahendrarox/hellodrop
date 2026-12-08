import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertStartupSafety, GuardRefusal } from "../../lib/env/guards.ts";

const vercel = readFileSync("vercel.json", "utf8");
const deploy = readFileSync("docs/DEPLOY.md", "utf8");

test("[#129 RD-01] vercel.json and DEPLOY.md state the mapping, temporary rewrite and live-Drop rule", () => {
  const cfg = JSON.parse(vercel);
  assert.equal(cfg.framework, "nextjs");
  assert.equal(cfg.git.deploymentEnabled.staging, false);
  for (const s of [
    "hellodrop-studio", "staging.hellodrop.ai", "studio.hellodrop.ai",
    "hellodrop.ai", "explicit promotion", "push to `main`",
    "DEALSPRO_ENV", "TEMPORARY", "/d/:id", "server-side-store milestone",
    "no production promotion during a live Drop window",
  ]) {
    assert.ok(deploy.toLowerCase().includes(s.toLowerCase()), `DEPLOY.md missing: ${s}`);
  }
});

test("[#129 RD-02] assertStartupSafety passes with a staging-shaped env and refuses with vars unset", () => {
  const staging = {
    DEALSPRO_ENV: "staging",
    STRIPE_SECRET_KEY: "sk_test_abc",
    NEXT_PUBLIC_SUPABASE_URL: "https://stagingprojectref.supabase.co",
    DEALSPRO_STAGING_SUPABASE_REF: "stagingprojectref",
    DEALSPRO_PRODUCTION_SUPABASE_REF: "prodprojectrefxx",
  };
  assert.equal(assertStartupSafety(staging).environment, "staging");
  assert.throws(() => assertStartupSafety({}), GuardRefusal);
});
