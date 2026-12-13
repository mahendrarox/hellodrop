/**
 * Environment isolation (#225, spec §76 UC-797–UC-800): deployment identity,
 * exact-match Supabase identity, secret-free /api/version, complete smoke
 * schema, the promote workflow and DEPLOY.md.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertStartupSafety, assertSupabaseSeparation, GuardRefusal, type EnvLike } from "../../lib/env/guards.ts";
import { parsePaymentLink, attributePaymentLink } from "../../lib/env/payment-link.ts";
import { runSmoke } from "../../lib/release/smoke.ts";
import { GET } from "../../app/api/version/route.ts";

const STAGING: EnvLike = {
  DEALSPRO_ENV: "staging",
  NEXT_PUBLIC_DEALSPRO_ENV: "staging",
  STRIPE_SECRET_KEY: "sk_test_abc",
  NEXT_PUBLIC_SUPABASE_URL: "https://stagingprojectref.supabase.co",
  DEALSPRO_STAGING_SUPABASE_REF: "stagingprojectref",
  DEALSPRO_PRODUCTION_SUPABASE_REF: "prodprojectrefxx",
  NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "https://buy.stripe.com/test_abc",
};
const PRODUCTION: EnvLike = {
  DEALSPRO_ENV: "production",
  NEXT_PUBLIC_DEALSPRO_ENV: "production",
  STRIPE_SECRET_KEY: "sk_live_abc",
  NEXT_PUBLIC_SUPABASE_URL: "https://prodprojectrefxx.supabase.co",
  DEALSPRO_STAGING_SUPABASE_REF: "stagingprojectref",
  DEALSPRO_PRODUCTION_SUPABASE_REF: "prodprojectrefxx",
  NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "https://buy.stripe.com/abc123",
};
const refuses = (env: EnvLike) =>
  assert.throws(() => assertStartupSafety(env), (e: unknown) => e instanceof GuardRefusal);
const starts = (env: EnvLike) => assert.doesNotThrow(() => assertStartupSafety(env));
const without = (env: EnvLike, ...keys: string[]) => {
  const c = { ...env };
  for (const k of keys) delete c[k];
  return c;
};

test("[#225 RD-05] startup refuses payment-mode, marker and deployment-identity mismatches; legitimate configs start", () => {
  // Legitimate: staging on preview / custom staging / development / local; production on production.
  starts({ ...STAGING, VERCEL: "1", VERCEL_ENV: "preview" });
  starts({ ...STAGING, VERCEL: "1", VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "staging" });
  starts({ ...STAGING, VERCEL: "1", VERCEL_ENV: "development" });
  starts({ ...PRODUCTION, VERCEL: "1", VERCEL_ENV: "production" });
  starts({ ...PRODUCTION, VERCEL: "1", VERCEL_ENV: "production", VERCEL_TARGET_ENV: "production" });
  starts(STAGING); // explicit local development: no Vercel identity at all
  starts({ ...STAGING, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" });
  starts(without(STAGING, "NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL")); // unset link = Opening soon
  starts({ ...without(PRODUCTION, "NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL"), VERCEL_ENV: "production" });

  // Deployment identity, both directions with COMPLETE swapped config sets.
  refuses({ ...PRODUCTION, VERCEL: "1", VERCEL_ENV: "preview" });
  refuses({ ...PRODUCTION, VERCEL: "1", VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "staging" });
  refuses({ ...PRODUCTION, VERCEL: "1", VERCEL_ENV: "development" });
  refuses({ ...STAGING, VERCEL: "1", VERCEL_ENV: "production" });
  refuses({ ...STAGING, VERCEL: "1", VERCEL_ENV: "production", VERCEL_TARGET_ENV: "production" });
  // Unknown / contradictory / partial Vercel identity fails closed; local never passes as Vercel.
  refuses({ ...STAGING, VERCEL: "1" });
  refuses({ ...STAGING, VERCEL: "1", VERCEL_ENV: "weird" });
  refuses({ ...STAGING, VERCEL_URL: "x.vercel.app" });
  refuses({ ...STAGING, VERCEL: "1", VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "production" });
  refuses({ ...STAGING, VERCEL: "1", VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "qa" });
  refuses({ ...PRODUCTION }); // production config with no Vercel identity (local)

  // Marker.
  refuses({ ...STAGING, NEXT_PUBLIC_DEALSPRO_ENV: "production" });
  refuses({ ...PRODUCTION, VERCEL: "1", VERCEL_ENV: "production", NEXT_PUBLIC_DEALSPRO_ENV: "staging" });
  refuses({ ...STAGING, NEXT_PUBLIC_DEALSPRO_ENV: "" });

  // Payment link mode / validity.
  refuses({ ...STAGING, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "https://buy.stripe.com/abc123" });
  refuses({ ...PRODUCTION, VERCEL: "1", VERCEL_ENV: "production", NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "https://buy.stripe.com/test_abc" });
  refuses({ ...STAGING, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "https://checkout.stripe.com/test_abc" });
  refuses({ ...STAGING, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "nonsense" });
});

test("[#225 RD-06] Supabase exact-match matrix", () => {
  const ok = (env: EnvLike, ref: string) => assert.equal(assertSupabaseSeparation(env), ref);
  const no = (env: EnvLike) => assert.throws(() => assertSupabaseSeparation(env), (e: unknown) => e instanceof GuardRefusal);
  ok(STAGING, "stagingprojectref");
  ok(PRODUCTION, "prodprojectrefxx");
  no({ ...STAGING, NEXT_PUBLIC_SUPABASE_URL: "https://prodprojectrefxx.supabase.co" });
  no({ ...PRODUCTION, NEXT_PUBLIC_SUPABASE_URL: "https://stagingprojectref.supabase.co" });
  no({ ...STAGING, NEXT_PUBLIC_SUPABASE_URL: "https://thirdprojectref.supabase.co" });
  no({ ...PRODUCTION, NEXT_PUBLIC_SUPABASE_URL: "https://thirdprojectref.supabase.co" });
  no({ ...PRODUCTION, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" });
  no({ ...PRODUCTION, NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321" });
  no({ ...PRODUCTION, NEXT_PUBLIC_SUPABASE_URL: "https://prodprojectrefxx.supabase.co.evil.com" });
  for (const env of [STAGING, PRODUCTION]) {
    no(without(env, "DEALSPRO_STAGING_SUPABASE_REF"));
    no(without(env, "DEALSPRO_PRODUCTION_SUPABASE_REF"));
    no({ ...env, DEALSPRO_STAGING_SUPABASE_REF: "bad" });
    no({ ...env, DEALSPRO_PRODUCTION_SUPABASE_REF: "stagingprojectref" }); // identical refs
  }
  // Staging loopback only with both refs present and distinct.
  ok({ ...STAGING, NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321" }, "local:localhost");
  no({ ...without(STAGING, "DEALSPRO_STAGING_SUPABASE_REF"), NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321" });
  no({ ...without(STAGING, "DEALSPRO_PRODUCTION_SUPABASE_REF"), NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321" });
});

test("[#225 RD-07] /api/version is secret-free and reports bad config instead of throwing", async () => {
  const saved = { ...process.env };
  const KEYS = Object.keys({ ...STAGING, VERCEL_GIT_COMMIT_SHA: 1 });
  const apply = (e: EnvLike) => {
    for (const k of KEYS) delete process.env[k];
    for (const [k, v] of Object.entries(e)) if (v !== undefined) process.env[k] = v;
  };
  try {
    apply({ ...STAGING, VERCEL_GIT_COMMIT_SHA: "c".repeat(40) });
    const good = (await GET().json()) as Record<string, unknown>;
    assert.deepEqual(good, {
      commit: "c".repeat(40), environment: "staging", supabaseRef: "stagingprojectref", paymentMode: "test", messaging: "off",
    });
    const text = JSON.stringify(good);
    assert.doesNotMatch(text, /sk_test|sk_live|https?:|buy\.stripe/);

    apply({ ...STAGING, STRIPE_SECRET_KEY: "sk_live_secretvalue", NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "https://evil.example/x", DEALSPRO_ENV: "bogus", NEXT_PUBLIC_SUPABASE_URL: "nope" });
    const bad = (await GET().json()) as Record<string, unknown>;
    assert.deepEqual(bad, { commit: null, environment: null, supabaseRef: null, paymentMode: "invalid", messaging: "off" });
    assert.doesNotMatch(JSON.stringify(bad), /sk_live|secretvalue|evil/);

    apply({});
    const empty = (await GET().json()) as Record<string, unknown>;
    assert.equal(empty.environment, null);
    assert.equal(empty.paymentMode, "none");
  } finally {
    for (const k of KEYS) delete process.env[k];
    Object.assign(process.env, saved);
  }
});

const SHA = "a".repeat(40);
const full = (over: Record<string, unknown> = {}) =>
  ({ commit: SHA, environment: "staging", supabaseRef: "stagingprojectref", paymentMode: "test", messaging: "off", ...over });
const smoke = (body: Record<string, unknown>, extra: { expectedEnvironment?: string; expectedSupabaseRef?: string } = {}) =>
  runSmoke({
    baseUrl: "https://s.example", expectedCommit: SHA, ...extra,
    fetch: async (url) => ({ status: 200, ok: true, json: async () => (new URL(url).pathname === "/api/version" ? body : {}) }),
  });
const dropKey = (o: Record<string, unknown>, k: string) => { const c = { ...o }; delete c[k]; return c; };

test("[#225 RD-08] smoke always validates the complete schema and safety conditions", async () => {
  // Green only with a complete, safe body — with or without expectations.
  assert.equal((await smoke(full())).ok, true);
  assert.equal((await smoke(full(), { expectedEnvironment: "staging", expectedSupabaseRef: "stagingprojectref" })).ok, true);
  assert.equal((await smoke(full({ environment: "production", supabaseRef: "prodprojectrefxx", paymentMode: "live" }))).ok, true);
  assert.equal((await smoke(full({ paymentMode: "none" }))).ok, true);

  // The verdict's exact case: no expected environment, body missing paymentMode/supabaseRef.
  const hole = await smoke({ commit: SHA, environment: "production", messaging: "live" });
  assert.equal(hole.ok, false);
  for (const k of ["supabaseRef", "paymentMode", "messaging"]) assert.ok(hole.failures.some((f) => f.includes(k)), k);
  assert.equal((await smoke({ commit: SHA })).ok, false); // legacy commit-only body

  // Every missing / invalid / unsafe case is red with no expectation supplied.
  const red: Record<string, unknown>[] = [
    dropKey(full(), "paymentMode"), dropKey(full(), "supabaseRef"), dropKey(full(), "environment"), dropKey(full(), "messaging"),
    full({ environment: "prod" }), full({ environment: null }), full({ supabaseRef: null }), full({ supabaseRef: "" }),
    full({ messaging: "maybe" }),
    full({ environment: "production", supabaseRef: "prodprojectrefxx", paymentMode: "live", messaging: "live" }),
    full({ paymentMode: "live" }), // staging live
    full({ environment: "production", supabaseRef: "prodprojectrefxx", paymentMode: "test" }),
    full({ paymentMode: "invalid" }), full({ environment: "production", paymentMode: "invalid" }), full({ paymentMode: null }),
  ];
  for (const b of red) assert.equal((await smoke(b)).ok, false, JSON.stringify(b));

  // Expectation mismatches.
  assert.equal((await smoke(full(), { expectedEnvironment: "production" })).ok, false);
  assert.equal((await smoke(full(), { expectedSupabaseRef: "prodprojectrefxx" })).ok, false);
  assert.equal((await smoke(full({ commit: "b".repeat(40) }))).ok, false);
});

const wf = (n: string) => readFileSync(`.github/workflows/${n}`, "utf8");

test("[#225 RD-09] promote workflow verifies www and studio as production after promote; gates unchanged", () => {
  const p = wf("promote-production.yml");
  const promote = p.indexOf("vercel promote");
  const verify = p.indexOf("Verify production serves main HEAD");
  assert.ok(promote > 0 && verify > promote, "verification follows promote");
  const tail = p.slice(verify, p.indexOf("Alert - production not verified"));
  assert.match(tail, /https:\/\/www\.hellodrop\.ai/);
  assert.match(tail, /https:\/\/studio\.hellodrop\.ai/);
  assert.match(tail, /EXPECTED_ENVIRONMENT: production/);
  assert.match(tail, /scripts\/smoke\.ts/);
  assert.ok(p.indexOf("github.repository_owner") < p.indexOf("actions/checkout"), "founder check first");
  assert.ok(p.indexOf("scripts/smoke.ts") < promote, "smoke before promote");
  assert.match(p.slice(p.indexOf("Smoke gate"), promote), /EXPECTED_ENVIRONMENT: staging/);
  assert.doesNotMatch(p, /continue-on-error/);
  const on = p.split(/^jobs:/m)[0];
  assert.match(on, /workflow_dispatch:/);
  for (const t of ["push:", "schedule:", "deployment_status:", "pull_request", "workflow_run:"]) assert.ok(!on.includes(t), t);
  assert.match(wf("staging-smoke.yml"), /EXPECTED_ENVIRONMENT: staging/);
});

test("[#225 RD-10] DEPLOY.md states topology, config matrix, deployment-identity mapping, rollback, kill switch, Drop-window rule", () => {
  const d = readFileSync("docs/DEPLOY.md", "utf8");
  for (const s of [
    "hellodrop-studio", "www.hellodrop.ai", "studio.hellodrop.ai", "staging.hellodrop.ai",
    "`NEXT_PUBLIC_DEALSPRO_ENV`", "`NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL`", "`VERCEL_ENV`", "`VERCEL_TARGET_ENV`",
    "Deployment-identity mapping", "Rollback", "Payment-link kill switch",
    "No production promotion during a live Drop window.",
  ]) assert.ok(d.includes(s), `DEPLOY.md missing: ${s}`);
});

test("payment link parsing preserves query values and attributes exactly once", () => {
  const a = (u: string) => new URL(attributePaymentLink(parsePaymentLink(u)!));
  assert.equal(a("https://buy.stripe.com/test_abc?foo=?").searchParams.get("foo"), "?");
  assert.equal(a("https://buy.stripe.com/test_abc#frag").hash, "#frag");
  assert.equal(a("https://buy.stripe.com/test_abc?client_reference_id=x&client_reference_id=y").searchParams.getAll("client_reference_id").length, 1);
});
