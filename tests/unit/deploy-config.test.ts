import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertStartupSafety, GuardRefusal } from "../../lib/env/guards.ts";

const vercel = readFileSync("vercel.json", "utf8");
const deploy = readFileSync("docs/DEPLOY.md", "utf8");

test("[#129 RD-01] [#208 RD-10] vercel.json and DEPLOY.md state the mapping, rewrite note and promotion rule", () => {
  const cfg = JSON.parse(vercel);
  assert.equal(cfg.framework, "nextjs");
  assert.equal(cfg.git.deploymentEnabled.main, true);
  for (const s of [
    "hellodrop-studio",
    "`hellodrop`",
    "www.hellodrop.ai",
    "| `NEXT_PUBLIC_DEALSPRO_ENV` | `production` | `staging` | `staging` |",
    "Rollback",
    "Payment-link kill switch",
    "hellodrop.ai",
    "staging.hellodrop.ai",
    "studio.hellodrop.ai",
    "| `DEALSPRO_ENV` | `production` | `staging` | `staging` |",
    "`DEALSPRO_ALLOW_SMS`",
    "TEMPORARY",
    "PR #128",
    "server-side-store milestone",
    "No production promotion during a live Drop window.",
  ]) {
    assert.ok(deploy.includes(s), `DEPLOY.md missing: ${s}`);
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
  assert.throws(() => assertStartupSafety({}), (e: unknown) => e instanceof GuardRefusal);
});
