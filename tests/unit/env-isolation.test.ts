/**
 * Environment isolation (spec §76, UC-797–UC-800; Issue #208).
 * Every value below is fabricated; no real key, URL or project is used.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Release } from "../../app/release.tsx";
import { assertStartupSafety, assertSupabaseSeparation, GuardRefusal } from "../../lib/env/guards.ts";
import { GET } from "../../app/api/version/route.ts";
import { runSmoke } from "../../lib/release/smoke.ts";

const TEST = "https://buy.stripe.com/test_4gwAbc123";
const LIVE = "https://buy.stripe.com/4gwAbc123";
const NOW = Date.parse("2026-12-10T12:00:00Z");
const render = (url: string | undefined, env: string | undefined) =>
  renderToStaticMarkup(createElement(Release, { url, env, now: NOW, mobile: true }));
const enabled = (html: string) => /<a [^>]*href="https:\/\/buy\.stripe\.com\//.test(html) && html.includes("Claim this Drop");
const disabled = (html: string) =>
  html.includes("Opening soon") && !/<a /.test(html) && !html.includes("buy.stripe.com") && !html.includes("Claim this Drop");
const wf = (n: string) => readFileSync(`.github/workflows/${n}`, "utf8");

test("[#208 RD-01] staging enables Claim only for a test_ link; a live link is disabled", () => {
  assert.ok(enabled(render(TEST, "staging")));
  assert.ok(disabled(render(LIVE, "staging")));
});

test("[#208 RD-02] production enables Claim only for a live link; a test_ link is disabled", () => {
  assert.ok(enabled(render(LIVE, "production")));
  assert.ok(disabled(render(TEST, "production")));
});

test("[#208 RD-03] unapproved destinations are disabled in both environments", () => {
  const bad = [
    "https://example.com/test_abc", "https://checkout.stripe.com/test_abc", "https://sub.buy.stripe.com/test_abc",
    "https://buy.stripe.com.evil.com/test_abc", "https://evilbuy.stripe.com/test_abc", "https://buy-stripe.com/test_abc",
    "http://buy.stripe.com/test_abc", "https://user:pw@buy.stripe.com/test_abc", "https://user@buy.stripe.com/abc",
    "https://buy.stripe.com", "https://buy.stripe.com/", "https://buy.stripe.com/a/b", "https://buy.stripe.com/abc/",
    "https://buy.stripe.com/te-st", "https://buy.stripe.com:444/abc", "https:buy.stripe.com/abc", "",
  ];
  for (const env of ["staging", "production"]) for (const u of bad) assert.ok(disabled(render(u, env)), `${env} ${u}`);
  // Query (attribution) is allowed and preserved.
  assert.match(render(TEST + "?prefilled_promo_code=X", "staging"), /prefilled_promo_code=X&amp;client_reference_id=hellodrop-site/);
});

test("[#208 RD-04] missing payment URL or a missing/invalid environment marker disables checkout", () => {
  assert.ok(disabled(render(undefined, "staging")));
  assert.ok(disabled(render(undefined, "production")));
  for (const m of [undefined, "", "Staging", "prod", "test", "development"]) {
    assert.ok(disabled(render(TEST, m)), `test link, marker ${m}`);
    assert.ok(disabled(render(LIVE, m)), `live link, marker ${m}`);
  }
});

const STAGING = {
  DEALSPRO_ENV: "staging", STRIPE_SECRET_KEY: "sk_test_abc",
  NEXT_PUBLIC_SUPABASE_URL: "https://stagingprojectref.supabase.co",
  DEALSPRO_STAGING_SUPABASE_REF: "stagingprojectref", DEALSPRO_PRODUCTION_SUPABASE_REF: "prodprojectrefxx",
};
const PROD = {
  DEALSPRO_ENV: "production", STRIPE_SECRET_KEY: "sk_live_abc",
  NEXT_PUBLIC_SUPABASE_URL: "https://prodprojectrefxx.supabase.co",
  DEALSPRO_STAGING_SUPABASE_REF: "stagingprojectref", DEALSPRO_PRODUCTION_SUPABASE_REF: "prodprojectrefxx",
};
const refuses = (env: Record<string, string | undefined>) =>
  assert.throws(() => assertStartupSafety(env), (e: unknown) => e instanceof GuardRefusal);

test("[#208 RD-05] startup refuses payment-mode and marker mismatches; unset payment URL starts", () => {
  const P = "NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL";
  assert.equal(assertStartupSafety(STAGING).environment, "staging");
  assert.equal(assertStartupSafety(PROD).environment, "production");
  assert.equal(assertStartupSafety({ ...STAGING, [P]: TEST, NEXT_PUBLIC_DEALSPRO_ENV: "staging" }).environment, "staging");
  assert.equal(assertStartupSafety({ ...PROD, [P]: LIVE, NEXT_PUBLIC_DEALSPRO_ENV: "production" }).environment, "production");
  refuses({ ...STAGING, [P]: LIVE });
  refuses({ ...PROD, [P]: TEST });
  refuses({ ...STAGING, [P]: "https://example.com/test_abc" });
  refuses({ ...STAGING, NEXT_PUBLIC_DEALSPRO_ENV: "production" });
  refuses({ ...PROD, NEXT_PUBLIC_DEALSPRO_ENV: "staging" });
  refuses({ ...STAGING, NEXT_PUBLIC_DEALSPRO_ENV: "" });
});

test("[#208 RD-06] Supabase exact-match matrix", () => {
  const ok = (e: Record<string, string>) => assert.doesNotThrow(() => assertSupabaseSeparation(e));
  const no = (e: Record<string, string | undefined>) =>
    assert.throws(() => assertSupabaseSeparation(e), (x: unknown) => x instanceof GuardRefusal);
  ok(STAGING);
  ok(PROD);
  no({ ...STAGING, NEXT_PUBLIC_SUPABASE_URL: PROD.NEXT_PUBLIC_SUPABASE_URL });
  no({ ...PROD, NEXT_PUBLIC_SUPABASE_URL: STAGING.NEXT_PUBLIC_SUPABASE_URL });
  no({ ...STAGING, NEXT_PUBLIC_SUPABASE_URL: "https://thirdprojectxx.supabase.co" });
  no({ ...PROD, NEXT_PUBLIC_SUPABASE_URL: "https://thirdprojectxx.supabase.co" });
  no({ ...PROD, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" });
  no({ ...PROD, NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321" });
  no({ ...PROD, NEXT_PUBLIC_SUPABASE_URL: "https://prodprojectrefxx.supabase.co.evil.com" });
  no({ ...STAGING, DEALSPRO_STAGING_SUPABASE_REF: undefined });
  no({ ...STAGING, DEALSPRO_PRODUCTION_SUPABASE_REF: undefined });
  no({ ...PROD, DEALSPRO_STAGING_SUPABASE_REF: undefined });
  no({ ...PROD, DEALSPRO_PRODUCTION_SUPABASE_REF: undefined });
  no({ ...STAGING, DEALSPRO_PRODUCTION_SUPABASE_REF: "stagingprojectref" });
  ok({ ...STAGING, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" });
  no({ ...STAGING, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321", DEALSPRO_STAGING_SUPABASE_REF: undefined });
});

test("[#208 RD-07] /api/version is secret-free and never throws on bad config", async () => {
  const saved = { ...process.env };
  try {
    Object.assign(process.env, STAGING, {
      VERCEL_GIT_COMMIT_SHA: "a".repeat(40), NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: TEST,
    });
    const good = await GET().json();
    assert.deepEqual(good, {
      commit: "a".repeat(40), environment: "staging", supabaseRef: "stagingprojectref",
      paymentMode: "test", messaging: "off",
    });
    const text = JSON.stringify(good);
    for (const secret of ["sk_test", "supabase.co", "buy.stripe.com", "http"]) assert.ok(!text.includes(secret), secret);

    for (const k of Object.keys(STAGING)) delete process.env[k];
    process.env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL = "https://evil.example/x?token=SECRETVALUE";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://garbage";
    const bad = await GET().json();
    assert.deepEqual(bad, {
      commit: "a".repeat(40), environment: null, supabaseRef: null, paymentMode: "invalid", messaging: "off",
    });
    assert.ok(!JSON.stringify(bad).includes("SECRETVALUE"));
    delete process.env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL;
    assert.equal((await GET().json()).paymentMode, "off");
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
});

const SHA = "b".repeat(40);
type V = Record<string, unknown>;
const GOOD_S: V = { commit: SHA, environment: "staging", supabaseRef: "stagingprojectref", paymentMode: "test", messaging: "off" };
const GOOD_P: V = { commit: SHA, environment: "production", supabaseRef: "prodprojectrefxx", paymentMode: "live", messaging: "off" };
const smoke = (body: V, expectedEnvironment?: "staging" | "production", expectedSupabaseRef?: string) =>
  runSmoke({
    baseUrl: "https://s.example", expectedCommit: SHA, expectedEnvironment, expectedSupabaseRef,
    fetch: async (u) => ({ status: 200, ok: true, json: async () => (new URL(u).pathname === "/api/version" ? body : {}) }),
  });

test("[#208 RD-08] smoke is red on isolation mismatches and green when everything matches", async () => {
  assert.equal((await smoke(GOOD_S, "staging", "stagingprojectref")).ok, true);
  assert.equal((await smoke(GOOD_P, "production", "prodprojectrefxx")).ok, true);
  assert.equal((await smoke(GOOD_S, "production")).ok, false, "environment mismatch");
  assert.equal((await smoke(GOOD_P, "staging")).ok, false, "environment mismatch");
  assert.equal((await smoke({ ...GOOD_S, paymentMode: "live" }, "staging")).ok, false, "staging live");
  assert.equal((await smoke({ ...GOOD_P, paymentMode: "test" }, "production")).ok, false, "production test");
  assert.equal((await smoke({ ...GOOD_P, paymentMode: "invalid" }, "production")).ok, false, "production invalid");
  assert.equal((await smoke({ ...GOOD_S, paymentMode: "invalid" }, "staging")).ok, false, "staging invalid");
  assert.equal((await smoke({ ...GOOD_P, messaging: "live" }, "production")).ok, false, "production messaging");
  assert.equal((await smoke(GOOD_S, "staging", "otherprojectxx")).ok, false, "db ref mismatch");
  assert.equal((await smoke({ ...GOOD_S, supabaseRef: null }, "staging", "stagingprojectref")).ok, false, "null ref");
  assert.equal((await smoke({ commit: SHA }, "staging")).ok, false, "missing fields when expectation given");
  assert.equal((await smoke({ ...GOOD_S, paymentMode: "off" }, "staging")).ok, true, "off is compatible");
  const cli = readFileSync("scripts/smoke.ts", "utf8");
  assert.match(cli, /EXPECTED_ENVIRONMENT/);
  assert.match(cli, /EXPECTED_SUPABASE_REF/);
  assert.match(wf("staging-smoke.yml"), /EXPECTED_ENVIRONMENT: staging/);
});

test("[#208 RD-09] promote workflow verifies www and studio as production; gates unchanged", () => {
  const p = wf("promote-production.yml");
  const promote = p.indexOf("vercel promote");
  const after = p.slice(promote);
  assert.ok(after.includes("https://www.hellodrop.ai") && after.includes("studio.hellodrop.ai"));
  assert.match(after, /EXPECTED_ENVIRONMENT: production/);
  assert.ok(after.indexOf("scripts/smoke.ts") > 0);
  assert.ok(p.indexOf("github.repository_owner") < p.indexOf("actions/checkout"), "founder check first");
  assert.ok(p.indexOf("api.vercel.com/v13/deployments") < p.indexOf("scripts/smoke.ts") && p.indexOf("scripts/smoke.ts") < promote);
  assert.doesNotMatch(p, /continue-on-error/);
  const on = p.split(/^jobs:/m)[0];
  assert.match(on, /workflow_dispatch:/);
  for (const t of ["push:", "schedule:", "deployment_status:", "pull_request", "workflow_run:"]) assert.ok(!on.includes(t), t);
});

test("[#208 RD-10] DEPLOY.md states two-project truth, config matrix, rollback, kill switch and Drop-window rule", () => {
  const d = readFileSync("docs/DEPLOY.md", "utf8");
  for (const s of [
    "One codebase", "hellodrop-studio", "www.hellodrop.ai", "studio.hellodrop.ai", "staging.hellodrop.ai",
    "NEXT_PUBLIC_DEALSPRO_ENV", "NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL", "DEALSPRO_STAGING_SUPABASE_REF",
    "## Rollback", "## Payment-link kill switch", "six", "No production promotion during a live Drop window.",
  ]) assert.ok(d.includes(s), `DEPLOY.md missing: ${s}`);
});
