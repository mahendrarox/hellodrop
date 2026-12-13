/**
 * Issue #237 (supersedes #228/#233/PR #235) - environment isolation repair (spec §76, UC-797-UC-800).
 * One tagged test per criterion; each asserts a matrix of instances.
 * Synthetic keys are assembled at runtime so no key-shaped literal is
 * committed (the secret scan must stay un-weakened).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Release } from "../../app/release.tsx";
import { assertStartupSafety, assertSupabaseSeparation, GuardRefusal } from "../../lib/env/guards.ts";
import { runSmoke } from "../../lib/release/smoke.ts";
import { GET } from "../../app/api/version/route.ts";

const key = (mode: "test" | "live") => ["sk", mode, "synthetic"].join("_");
const TEST_LINK = "https://buy.stripe.com/test_abc";
const LIVE_LINK = "https://buy.stripe.com/abc";
const NOW = Date.parse("2026-12-17T12:00:00Z");
const HOST = { staging: "staging.hellodrop.ai", production: "www.hellodrop.ai" };

function render(env: string | undefined, url: string | undefined, host?: string) {
  return renderToStaticMarkup(
    createElement(Release, { now: NOW, mobile: false, url, env, host: host ?? (env === "production" ? HOST.production : HOST.staging) }),
  );
}
const claimHref = (html: string) => /class="hd-action"[^>]*href="([^"]+)"/.exec(html)?.[1]?.replace(/&amp;/g, "&");
const opensSoon = (html: string) => /<button class="hd-action" disabled="">Opening soon<\/button>/.test(html) && !/hd-action"[^>]*href=/.test(html);
function assertAttributed(html: string, base: string, expected: Record<string, string>) {
  const href = claimHref(html);
  assert.ok(href, `no claim anchor for ${base}`);
  const u = new URL(href);
  assert.equal(u.origin + u.pathname, new URL(base).origin + new URL(base).pathname);
  assert.deepEqual(u.searchParams.getAll("client_reference_id"), ["hellodrop-site"]);
  for (const [k, v] of Object.entries(expected)) assert.equal(u.searchParams.get(k), v, k);
}
const QUERY_FORMS: [string, Record<string, string>][] = [
  ["", {}], ["?", {}], ["?foo=?", { foo: "?" }], ["?foo=bar", { foo: "bar" }],
  ["?foo=bar&client_reference_id=other", { foo: "bar" }],
];

const stagingCfg = {
  DEALSPRO_ENV: "staging", NEXT_PUBLIC_DEALSPRO_ENV: "staging", STRIPE_SECRET_KEY: key("test"),
  NEXT_PUBLIC_SUPABASE_URL: "https://stagingprojectref.supabase.co",
  DEALSPRO_STAGING_SUPABASE_REF: "stagingprojectref", DEALSPRO_PRODUCTION_SUPABASE_REF: "prodprojectrefxx",
  NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: TEST_LINK,
  DEALSPRO_EXPECTED_SUPABASE_REF: "stagingprojectref",
  VERCEL: "1", VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "preview",
};
const LOCAL = { NODE_ENV: "development", DEALSPRO_LOCAL_DEV: "true" };
const prodCfg = {
  ...stagingCfg, DEALSPRO_ENV: "production", NEXT_PUBLIC_DEALSPRO_ENV: "production", STRIPE_SECRET_KEY: key("live"),
  NEXT_PUBLIC_SUPABASE_URL: "https://prodprojectrefxx.supabase.co", NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: LIVE_LINK,
  DEALSPRO_EXPECTED_SUPABASE_REF: "prodprojectrefxx", VERCEL_ENV: "production", VERCEL_TARGET_ENV: "production",
};
// A config with no platform identity at all (to be given an identity per case).
const VERCEL_KEYS = ["VERCEL", "VERCEL_ENV", "VERCEL_TARGET_ENV"];
const bare = (cfg: Record<string, string>) => Object.fromEntries(Object.entries(cfg).filter(([k]) => !VERCEL_KEYS.includes(k)));
const refused = (env: Record<string, string | undefined>, msg: string) =>
  assert.throws(() => assertStartupSafety(env), (e: unknown) => e instanceof GuardRefusal, msg);

test("[#237 RD-01] staging: enabled Claim only for a test_ link, one independent attribution; live link is Opening soon", () => {
  for (const [q, want] of QUERY_FORMS) assertAttributed(render("staging", TEST_LINK + q), TEST_LINK, want);
  assertAttributed(render("staging", TEST_LINK + "#frag"), TEST_LINK, {});
  assert.ok(opensSoon(render("staging", LIVE_LINK)));
  assert.ok(opensSoon(render("staging", LIVE_LINK + "?foo=bar")));
});

test("[#237 RD-02] production: enabled Claim only for a live link, one independent attribution; test_ link is Opening soon", () => {
  for (const [q, want] of QUERY_FORMS) assertAttributed(render("production", LIVE_LINK + q), LIVE_LINK, want);
  assert.ok(opensSoon(render("production", TEST_LINK)));
  assert.ok(opensSoon(render("production", TEST_LINK + "?foo=?")));
});

test("[#237 RD-03] unapproved destinations are Opening soon in both environments", () => {
  const bad = [
    "https://example.com/test_abc", "https://checkout.stripe.com/test_abc", "https://evil.buy.stripe.com/test_abc",
    "https://buy.stripe.com.evil.com/test_abc", "https://notbuy.stripe.com/abc", "http://buy.stripe.com/test_abc",
    "https://user:pw@buy.stripe.com/test_abc", "https://user@buy.stripe.com/abc", "https://buy.stripe.com/",
    "https://buy.stripe.com", "https://buy.stripe.com/a/b", "https://buy.stripe.com/abc/", "https://buy.stripe.com/test_",
    "https://buy.stripe.com:8443/abc", "https://buy.stripe.com\\@evil.com/abc", "https://buy.stripe.com/a b", "",
    // raw multi-segment and literal / percent-encoded dot segments (WHATWG would normalize some to one segment)
    "https://buy.stripe.com/extra/../test_abc", "https://buy.stripe.com/extra/../abc", "https://buy.stripe.com/./test_abc",
    "https://buy.stripe.com/../test_abc", "https://buy.stripe.com/%2e/test_abc", "https://buy.stripe.com/%2E%2E/test_abc",
    "https://buy.stripe.com/x/%2e%2e/test_abc", "https://buy.stripe.com/x/.%2e/test_abc", "https://buy.stripe.com/x/%2e./test_abc",
    "https://buy.stripe.com/x/%2E./test_abc", "https://buy.stripe.com/x/.%2E/abc", "https://buy.stripe.com//test_abc",
    "https://buy.stripe.com/x\\..\\test_abc", "https://buy.stripe.com/test_abc/..", "https://buy.stripe.com/test%5Fabc",
    "https://buy.stripe.com/extra/../test_abc?foo=bar",
  ];
  for (const env of ["staging", "production"]) for (const u of bad) assert.ok(opensSoon(render(env, u)), `${env} ${u}`);
});

test("[#237 RD-04] missing URL, missing/invalid marker, or unbound host disables checkout", () => {
  assert.ok(opensSoon(render("staging", undefined)));
  assert.ok(opensSoon(render("production", undefined)));
  for (const marker of [undefined, "", "Staging", "prod", "development", "production "]) {
    assert.ok(opensSoon(render(marker, TEST_LINK, HOST.staging)), `marker ${marker}`);
    assert.ok(opensSoon(render(marker, LIVE_LINK, HOST.production)), `marker ${marker}`);
  }
  // browser host binding: production marker on a staging host (and vice versa) or an unknown/absent host
  assert.ok(opensSoon(render("production", LIVE_LINK, HOST.staging)));
  assert.ok(opensSoon(render("staging", TEST_LINK, HOST.production)));
  assert.ok(opensSoon(render("staging", TEST_LINK, "evil.example.com")));
  assert.ok(opensSoon(renderToStaticMarkup(createElement(Release, { now: NOW, mobile: false, url: TEST_LINK, env: "staging" }))));
});

test("[#237 RD-05] startup refuses payment/marker/identity mismatches, missing/suppressed/partial hosted identity, local-flag abuse and non-permitted combinations; permitted and explicit local start; messages never echo values", () => {
  // payment mode vs environment
  refused({ ...stagingCfg, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: LIVE_LINK }, "live link in staging");
  refused({ ...prodCfg, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: TEST_LINK }, "test link in production");
  refused({ ...stagingCfg, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "https://checkout.stripe.com/test_abc" }, "invalid link");
  // marker vs environment
  refused({ ...stagingCfg, NEXT_PUBLIC_DEALSPRO_ENV: "production" }, "marker mismatch");
  refused({ ...prodCfg, NEXT_PUBLIC_DEALSPRO_ENV: "staging" }, "marker mismatch");
  // deployment identity mismatch, both directions
  refused({ ...prodCfg, VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "preview" }, "production config on preview deployment");
  refused({ ...prodCfg, VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "staging" }, "production config on staging custom env");
  refused({ ...prodCfg, VERCEL_ENV: "development", VERCEL_TARGET_ENV: "development" }, "production config on vercel dev");
  refused({ ...stagingCfg, VERCEL_ENV: "production", VERCEL_TARGET_ENV: "production" }, "staging config on production deployment");
  // hosted with missing / suppressed / empty / partial identity never enters local — even with the local boundary set
  const hostedIds = ["VERCEL", "VERCEL_ENV", "VERCEL_TARGET_ENV"];
  for (const k of hostedIds) {
    refused(Object.fromEntries(Object.entries(stagingCfg).filter(([n]) => n !== k)), `missing ${k}`);
    refused({ ...stagingCfg, [k]: "" }, `empty ${k}`);
    refused({ ...LOCAL, ...Object.fromEntries(Object.entries(stagingCfg).filter(([n]) => n !== k)) }, `missing ${k} with local boundary`);
  }
  for (const sig of ["VERCEL", "VERCEL_ENV", "VERCEL_TARGET_ENV", "VERCEL_URL", "VERCEL_PROJECT_ID", "VERCEL_PROJECT_NAME", "VERCEL_GIT_COMMIT_SHA", "VERCEL_GIT_REPO_SLUG"]) {
    refused({ ...bare(stagingCfg), ...LOCAL, [sig]: sig === "VERCEL" ? "1" : "x" }, `local boundary with only ${sig}`);
    refused({ ...bare(stagingCfg), [sig]: sig === "VERCEL" ? "1" : "x" }, `${sig} alone`);
  }
  refused({ ...bare(stagingCfg), VERCEL: "1" }, "VERCEL=1 alone");
  refused({ ...stagingCfg, VERCEL: "true" }, "VERCEL not exactly 1");
  refused({ ...stagingCfg, DEALSPRO_LOCAL_DEV: "true" }, "local flag on hosted");
  refused({ ...stagingCfg, ...LOCAL }, "local boundary on hosted");
  // no Vercel identity and no explicit local boundary: hosted/unknown => refuse
  for (const nodeEnv of ["production", "test", undefined, "", "Development"]) {
    refused({ ...bare(stagingCfg), NODE_ENV: nodeEnv }, `NODE_ENV=${nodeEnv} without local flag`);
    refused({ ...bare(stagingCfg), NODE_ENV: nodeEnv, DEALSPRO_LOCAL_DEV: "true" }, `NODE_ENV=${nodeEnv} with local flag`);
  }
  refused({ ...bare(stagingCfg), NODE_ENV: "development" }, "development without the local flag");
  for (const flag of ["1", "TRUE", "yes", "", "false"]) refused({ ...bare(stagingCfg), NODE_ENV: "development", DEALSPRO_LOCAL_DEV: flag }, `flag ${flag}`);
  // every non-permitted (VERCEL_ENV, VERCEL_TARGET_ENV) combination
  const PERMITTED = new Set(["production/production", "preview/preview", "preview/staging", "development/development"]);
  const vals = ["production", "preview", "development", "staging", "qa", "Production", ""];
  for (const ve of vals) for (const vt of vals) {
    if (PERMITTED.has(`${ve}/${vt}`)) continue;
    refused({ ...stagingCfg, VERCEL_ENV: ve, VERCEL_TARGET_ENV: vt }, `staging cfg ${ve}/${vt}`);
    refused({ ...prodCfg, VERCEL_ENV: ve, VERCEL_TARGET_ENV: vt }, `prod cfg ${ve}/${vt}`);
  }
  // permitted combinations and explicit local development start
  assert.equal(assertStartupSafety(stagingCfg).environment, "staging");
  assert.equal(assertStartupSafety({ ...stagingCfg, VERCEL_TARGET_ENV: "staging" }).environment, "staging");
  assert.equal(assertStartupSafety({ ...stagingCfg, VERCEL_ENV: "development", VERCEL_TARGET_ENV: "development" }).environment, "staging");
  assert.equal(assertStartupSafety(prodCfg).environment, "production");
  assert.equal(assertStartupSafety({ ...bare(stagingCfg), ...LOCAL }).environment, "staging", "explicit local staging");
  assert.equal(assertStartupSafety({ ...bare(stagingCfg), ...LOCAL, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" }).environment, "staging");
  assert.equal(assertStartupSafety({ ...bare(stagingCfg), ...LOCAL, VERCEL: "", VERCEL_ENV: "" }).environment, "staging", "empty signals are not signals");
  // unset payment URL / unset marker still starts
  const { NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: _p, ...noLink } = stagingCfg;
  assert.equal(assertStartupSafety(noLink).environment, "staging");
  const { NEXT_PUBLIC_DEALSPRO_ENV: _m, ...noMarker } = noLink;
  assert.equal(assertStartupSafety(noMarker).environment, "staging");
  // refusal messages name the variable and reason, never the malformed value
  const secretish = ["sk", "live", "MALFORMED" + "SECRET123"].join("_");
  const messageOf = (env: Record<string, string | undefined>) => {
    try { assertStartupSafety(env); } catch (e) { assert.ok(e instanceof GuardRefusal); return (e as Error).message; }
    assert.fail("expected a refusal");
  };
  for (const name of ["DEALSPRO_ENV", "NEXT_PUBLIC_DEALSPRO_ENV", "VERCEL", "VERCEL_ENV", "VERCEL_TARGET_ENV", "STRIPE_SECRET_KEY", "NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL", "DEALSPRO_LOCAL_DEV"]) {
    const m = messageOf({ ...stagingCfg, [name]: secretish });
    assert.ok(!m.includes(secretish), `${name} value echoed: ${m}`);
  }
  assert.match(messageOf({ ...stagingCfg, DEALSPRO_ENV: secretish }), /DEALSPRO_ENV/);
  assert.match(messageOf({ ...stagingCfg, VERCEL_ENV: secretish }), /VERCEL_ENV/);
});

test("[#237 RD-06] supabase exact-match matrix incl. swapped mapping, expected ref, and no echoed values", () => {
  const S = "stagingprojectref", P = "prodprojectrefxx";
  const base = { DEALSPRO_STAGING_SUPABASE_REF: S, DEALSPRO_PRODUCTION_SUPABASE_REF: P };
  const run = (e: string, url: string, over: Record<string, string | undefined> = {}) =>
    assertSupabaseSeparation({
      DEALSPRO_ENV: e, NEXT_PUBLIC_SUPABASE_URL: url, ...base,
      DEALSPRO_EXPECTED_SUPABASE_REF: e === "staging" ? S : P, ...over,
    });
  assert.equal(run("staging", `https://${S}.supabase.co`), S);
  assert.equal(run("production", `https://${P}.supabase.co`), P);
  const no = (f: () => unknown, m: string) => assert.throws(f, (e: unknown) => e instanceof GuardRefusal, m);
  no(() => run("staging", `https://${P}.supabase.co`), "staging->production");
  no(() => run("production", `https://${S}.supabase.co`), "production->staging");
  no(() => run("staging", "https://thirdprojectab.supabase.co"), "staging->unknown");
  no(() => run("production", "https://thirdprojectab.supabase.co"), "production->unknown");
  no(() => run("production", "http://localhost:54321"), "production->localhost");
  no(() => run("production", "http://127.0.0.1:54321"), "production->loopback");
  no(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_STAGING_SUPABASE_REF: undefined }), "missing own ref");
  no(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_PRODUCTION_SUPABASE_REF: undefined }), "missing opposite ref");
  no(() => run("production", `https://${P}.supabase.co`, { DEALSPRO_PRODUCTION_SUPABASE_REF: undefined }), "missing own ref (prod)");
  no(() => run("production", `https://${P}.supabase.co`, { DEALSPRO_STAGING_SUPABASE_REF: undefined }), "missing opposite ref (prod)");
  no(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_PRODUCTION_SUPABASE_REF: S }), "refs not distinct");
  no(() => run("staging", `https://${S}.supabase.co.evil.com`), "lookalike");
  // swapped mapping: staging ref var = real production ref, production ref var = real staging ref, URL = real production DB
  const swapped = { DEALSPRO_STAGING_SUPABASE_REF: P, DEALSPRO_PRODUCTION_SUPABASE_REF: S };
  no(() => run("staging", `https://${P}.supabase.co`, swapped), "swapped mapping with the correct expected staging ref");
  no(() => run("production", `https://${S}.supabase.co`, { ...swapped, DEALSPRO_EXPECTED_SUPABASE_REF: P }), "swapped mapping in production");
  // expected ref: required when hosted, must equal own ref var and the URL ref
  no(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: undefined }), "hosted missing expected ref");
  no(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: "" }), "hosted empty expected ref");
  no(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: P }), "expected ref mismatch");
  no(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: "BAD ref" }), "malformed expected ref");
  no(() => run("production", `https://${P}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: S }), "expected ref mismatch (prod)");
  // local: only under the explicit local boundary; expected ref optional but must match when set
  const L = { NODE_ENV: "development", DEALSPRO_LOCAL_DEV: "true", DEALSPRO_EXPECTED_SUPABASE_REF: undefined };
  assert.equal(run("staging", "http://localhost:54321", L), "local:localhost");
  assert.equal(run("staging", "http://127.0.0.1:54321", L), "local:127.0.0.1");
  assert.equal(run("staging", `https://${S}.supabase.co`, L), S);
  no(() => run("staging", "http://localhost:54321", { ...L, DEALSPRO_EXPECTED_SUPABASE_REF: P }), "local with wrong expected ref");
  no(() => run("staging", "http://localhost:54321"), "loopback without the local boundary");
  no(() => run("staging", "http://localhost:54321", { ...L, DEALSPRO_STAGING_SUPABASE_REF: undefined }), "local needs both refs");
  no(() => run("staging", "http://localhost:54321", { ...L, VERCEL: "1" }), "local boundary with a Vercel signal");
  // refusals never echo configured values
  const secretish = ["sk", "live", "MALFORMED" + "SECRET123"].join("_");
  for (const over of [
    { DEALSPRO_STAGING_SUPABASE_REF: secretish }, { DEALSPRO_PRODUCTION_SUPABASE_REF: secretish },
    { DEALSPRO_EXPECTED_SUPABASE_REF: secretish }, { NEXT_PUBLIC_SUPABASE_URL: `https://${secretish}.supabase.co` },
    { NEXT_PUBLIC_SUPABASE_URL: `https://${secretish}.example.com` }, { NEXT_PUBLIC_SUPABASE_URL: secretish },
  ]) {
    try { run("staging", `https://${S}.supabase.co`, over); assert.fail("expected refusal"); }
    catch (e) {
      assert.ok(e instanceof GuardRefusal);
      assert.ok(!(e as Error).message.includes(secretish), `echoed value: ${(e as Error).message}`);
    }
  }
});

test("[#237 RD-07] /api/version is secret-free, never throws, and reports null/invalid on any safety failure", async () => {
  const saved = { ...process.env };
  const reset = () => { for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]; Object.assign(process.env, saved); };
  const CLEAR = [...Object.keys(stagingCfg), ...Object.keys(LOCAL), "DEALSPRO_ALLOW_SMS", "VERCEL_URL", "VERCEL_GIT_COMMIT_SHA"];
  const SHA = "a".repeat(40);
  const secretish = ["sk", "live", "MALFORMED" + "SECRET123"].join("_");
  const report = async (cfg: Record<string, string | undefined>) => {
    for (const k of CLEAR) delete process.env[k];
    for (const [k, v] of Object.entries({ ...cfg, VERCEL_GIT_COMMIT_SHA: SHA })) if (v !== undefined) process.env[k] = v;
    const body = await GET().json();
    assert.deepEqual(Object.keys(body).sort(), ["commit", "environment", "messaging", "paymentMode", "supabaseRef"]);
    const text = JSON.stringify(body);
    for (const leak of [key("test"), key("live"), "buy.stripe.com", "supabase.co", "http", secretish]) assert.ok(!text.includes(leak), leak);
    return body;
  };
  const unsafe = (b: { environment: unknown; supabaseRef: unknown; paymentMode: unknown }, why: string) => {
    assert.ok(b.environment === null || b.supabaseRef === null || b.paymentMode === "invalid", `${why}: ${JSON.stringify(b)}`);
  };
  try {
    assert.deepEqual(await report(stagingCfg), { commit: SHA, environment: "staging", supabaseRef: "stagingprojectref", paymentMode: "test", messaging: "off" });
    assert.deepEqual(await report(prodCfg), { commit: SHA, environment: "production", supabaseRef: "prodprojectrefxx", paymentMode: "live", messaging: "off" });
    // deployment mismatch, both directions
    const m1 = await report({ ...stagingCfg, VERCEL_ENV: "production", VERCEL_TARGET_ENV: "production" });
    assert.equal(m1.environment, null); assert.equal(m1.supabaseRef, null); assert.equal(m1.paymentMode, "invalid");
    const m2 = await report({ ...prodCfg, VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "preview" });
    assert.equal(m2.environment, null); assert.equal(m2.supabaseRef, null); assert.equal(m2.paymentMode, "invalid");
    // missing hosted identity
    const m3 = await report({ ...stagingCfg, VERCEL_ENV: undefined, VERCEL_TARGET_ENV: undefined });
    assert.equal(m3.environment, null); assert.equal(m3.supabaseRef, null); assert.equal(m3.paymentMode, "invalid");
    unsafe(await report({ ...stagingCfg, VERCEL: undefined }), "partial hosted identity");
    unsafe(await report(bare(stagingCfg)), "no identity and no local boundary");
    // public marker mismatch
    unsafe(await report({ ...stagingCfg, NEXT_PUBLIC_DEALSPRO_ENV: "production" }), "marker mismatch");
    assert.equal((await report({ ...stagingCfg, NEXT_PUBLIC_DEALSPRO_ENV: "production" })).environment, null);
    // Stripe key mode mismatch, both directions
    assert.equal((await report({ ...stagingCfg, STRIPE_SECRET_KEY: key("live") })).paymentMode, "invalid");
    assert.equal((await report({ ...prodCfg, STRIPE_SECRET_KEY: key("test") })).paymentMode, "invalid");
    // swapped / expected-ref mismatch
    const sw = await report({ ...stagingCfg, NEXT_PUBLIC_SUPABASE_URL: "https://prodprojectrefxx.supabase.co", DEALSPRO_STAGING_SUPABASE_REF: "prodprojectrefxx", DEALSPRO_PRODUCTION_SUPABASE_REF: "stagingprojectref" });
    assert.equal(sw.supabaseRef, null);
    assert.equal((await report({ ...stagingCfg, DEALSPRO_EXPECTED_SUPABASE_REF: "prodprojectrefxx" })).supabaseRef, null);
    assert.equal((await report({ ...stagingCfg, DEALSPRO_EXPECTED_SUPABASE_REF: undefined })).supabaseRef, null);
    // malformed / hostile values: never throws, never echoes
    const bad = await report({ ...stagingCfg, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "https://evil.example/" + secretish, NEXT_PUBLIC_SUPABASE_URL: "https://thirdprojectab.supabase.co", DEALSPRO_ENV: undefined });
    assert.equal(bad.environment, null); assert.equal(bad.supabaseRef, null); assert.equal(bad.paymentMode, "invalid"); assert.equal(bad.messaging, "off");
    for (const name of ["DEALSPRO_ENV", "VERCEL_ENV", "STRIPE_SECRET_KEY", "NEXT_PUBLIC_SUPABASE_URL", "DEALSPRO_EXPECTED_SUPABASE_REF", "NEXT_PUBLIC_DEALSPRO_ENV"])
      unsafe(await report({ ...stagingCfg, [name]: secretish }), name);
  } finally { reset(); }
});

test("[#237 RD-08] smoke always validates the full schema and safety; only comparisons are optional", async () => {
  const SHA = "a".repeat(40);
  const GOOD = { commit: SHA, environment: "production", supabaseRef: "prodprojectrefxx", paymentMode: "live", messaging: "off" };
  const smoke = (body: unknown, extra: { expectedEnvironment?: string; expectedSupabaseRef?: string } = {}) =>
    runSmoke({
      baseUrl: "https://s.example", expectedCommit: SHA, ...extra,
      fetch: async (u) => ({ status: 200, ok: true, json: async () => (new URL(u).pathname === "/api/version" ? body : {}) }),
    });
  const { paymentMode: _pm, ...noMode } = GOOD;
  const { supabaseRef: _sr, ...noRef } = GOOD;
  const { messaging: _ms, ...noMsg } = GOOD;
  const red: [string, unknown, object?][] = [
    ["commit-only body", { commit: SHA }],
    ["missing paymentMode", noMode], ["missing supabaseRef", noRef], ["missing messaging", noMsg],
    ["production messaging live", { ...GOOD, messaging: "live" }],
    ["staging paymentMode live", { ...GOOD, environment: "staging", supabaseRef: "stagingprojectref" }],
    ["production paymentMode test", { ...GOOD, paymentMode: "test" }],
    ["invalid paymentMode", { ...GOOD, paymentMode: "invalid" }], ["null paymentMode", { ...GOOD, paymentMode: null }],
    ["null environment", { ...GOOD, environment: null }], ["bad environment", { ...GOOD, environment: "prod" }],
    ["null supabaseRef", { ...GOOD, supabaseRef: null }],
    ["environment mismatch", GOOD, { expectedEnvironment: "staging" }],
    ["db ref mismatch", GOOD, { expectedEnvironment: "production", expectedSupabaseRef: "stagingprojectref" }],
    ["null body", null],
    // database identity format / legality, with NO expectations supplied
    ...["local:localhost", "local:127.0.0.1", "unknown", " prodprojectrefxx", "prodprojectrefxx ", "prodprojectrefxx\n", "https://prodprojectrefxx.supabase.co",
      "PRODPROJECTREFXX", "short", "has-dash", "local:other", ""].map((r): [string, unknown] => [`production supabaseRef ${JSON.stringify(r)}`, { ...GOOD, supabaseRef: r }]),
    ...["local:other", "local:0.0.0.0", "local:LOCALHOST", "local:", "local:localhost ", "unknown", " stagingprojectref", "https://stagingprojectref.supabase.co", "STAGINGPROJECTREF", "x"]
      .map((r): [string, unknown] => [`staging supabaseRef ${JSON.stringify(r)}`, { ...GOOD, environment: "staging", paymentMode: "test", supabaseRef: r }]),
    ["non-string supabaseRef", { ...GOOD, supabaseRef: 123 }],
  ];
  for (const [name, body, extra] of red) assert.equal((await smoke(body, extra)).ok, false, name);
  assert.equal((await smoke(GOOD)).ok, true);
  assert.equal((await smoke(GOOD, { expectedEnvironment: "production", expectedSupabaseRef: "prodprojectrefxx" })).ok, true);
  assert.equal((await smoke({ ...GOOD, paymentMode: "none" })).ok, true);
  for (const local of ["local:localhost", "local:127.0.0.1"])
    assert.equal((await smoke({ ...GOOD, environment: "staging", paymentMode: "none", supabaseRef: local })).ok, true, local);
  const stg = { ...GOOD, environment: "staging", supabaseRef: "stagingprojectref", paymentMode: "test" };
  assert.equal((await smoke(stg, { expectedEnvironment: "staging" })).ok, true);
  const cli = readFileSync("scripts/smoke.ts", "utf8");
  assert.match(cli, /EXPECTED_ENVIRONMENT/);
  assert.match(cli, /EXPECTED_SUPABASE_REF/);
});

test("[#237 RD-09] promote workflow verifies www and studio as production after promote; ordering and trigger preserved", () => {
  const p = readFileSync(".github/workflows/promote-production.yml", "utf8");
  const promote = p.indexOf("vercel promote");
  const verify = p.indexOf("Verify production serves main HEAD");
  assert.ok(promote > 0 && verify > promote);
  const verifyBlock = p.slice(verify, p.indexOf("Alert - production not verified"));
  assert.match(verifyBlock, /EXPECTED_ENVIRONMENT: production/);
  assert.match(verifyBlock, /https:\/\/www\.hellodrop\.ai/);
  assert.match(verifyBlock, /https:\/\/studio\.hellodrop\.ai/);
  assert.match(verifyBlock, /scripts\/smoke\.ts/);
  assert.ok(p.indexOf("Founder-only check") < p.indexOf("actions/checkout"));
  assert.ok(p.indexOf("Resolve the staging deployment") < p.indexOf("Smoke gate"));
  assert.ok(p.indexOf("Smoke gate") < promote);
  assert.doesNotMatch(p, /continue-on-error/);
  const on = p.split(/^jobs:/m)[0];
  assert.match(on, /workflow_dispatch:/);
  for (const t of ["push:", "schedule:", "deployment_status:", "pull_request", "workflow_run:"]) assert.ok(!on.includes(t), t);
  const smokeYml = readFileSync(".github/workflows/staging-smoke.yml", "utf8");
  assert.match(smokeYml, /EXPECTED_ENVIRONMENT: staging/);
  // independently maintained GitHub variables feed EXPECTED_SUPABASE_REF; missing/empty is red, never skipped
  assert.match(smokeYml, /EXPECTED_SUPABASE_REF: \$\{\{ vars\.EXPECTED_STAGING_SUPABASE_REF \}\}/);
  assert.match(smokeYml, /REQUIRE_EXPECTED_REF: "1"/);
  const gate = p.slice(p.indexOf("Smoke gate"), promote);
  assert.match(gate, /EXPECTED_ENVIRONMENT: staging/);
  assert.match(gate, /EXPECTED_SUPABASE_REF: \$\{\{ vars\.EXPECTED_STAGING_SUPABASE_REF \}\}/);
  assert.match(gate, /REQUIRE_EXPECTED_REF: "1"/);
  assert.match(verifyBlock, /EXPECTED_SUPABASE_REF: \$\{\{ vars\.EXPECTED_PRODUCTION_SUPABASE_REF \}\}/);
  assert.match(verifyBlock, /REQUIRE_EXPECTED_REF: "1"/);
  // the CLI turns a missing/empty expected ref red, and the smoke script actually does so
  const r = spawnSync(process.execPath, ["--import", "tsx", "scripts/smoke.ts"], {
    env: { ...process.env, STAGING_URL: "http://127.0.0.1:9", EXPECTED_COMMIT: "a".repeat(40), REQUIRE_EXPECTED_REF: "1", EXPECTED_SUPABASE_REF: "" }, encoding: "utf8",
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /EXPECTED_SUPABASE_REF is missing or empty/);
});

test("[#237 RD-10] DEPLOY.md states current truth, config matrix, identity mapping, rollback, kill switch and the Drop-window rule", () => {
  const d = readFileSync("docs/DEPLOY.md", "utf8");
  for (const s of [
    "hellodrop-studio", "www.hellodrop.ai", "studio.hellodrop.ai", "staging.hellodrop.ai",
    "NEXT_PUBLIC_DEALSPRO_ENV", "NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL", "VERCEL_ENV", "VERCEL_TARGET_ENV",
    "Deployment identity", "Rollback", "Payment-link kill switch", "EXPECTED_ENVIRONMENT", "six secrets",
    "No production promotion during a live Drop window.",
    "DEALSPRO_LOCAL_DEV", "DEALSPRO_EXPECTED_SUPABASE_REF", "EXPECTED_STAGING_SUPABASE_REF", "EXPECTED_PRODUCTION_SUPABASE_REF",
    "Automatically expose System Environment Variables", "swapped", "Explicit local boundary",
    "| `production` | `production` | production |", "| `preview` | `preview` | staging |",
    "| `preview` | `staging` | staging |", "| `development` | `development` | staging |",
    "not checkout-ready", "paymentMode=none",
  ]) assert.ok(d.includes(s), `DEPLOY.md missing: ${s}`);
});

test("[#237 RD-11] startup-refusal SAFE fixture carries both Supabase refs and keeps/adds refusal checks", () => {
  const s = readFileSync("scripts/verify-startup-refusal.mjs", "utf8");
  const safe = s.slice(s.indexOf("const SAFE"), s.indexOf("};", s.indexOf("const SAFE")));
  assert.match(safe, /NEXT_PUBLIC_SUPABASE_URL: "https:\/\/stagingprojectref\.supabase\.co"/);
  assert.match(safe, /DEALSPRO_STAGING_SUPABASE_REF: "stagingprojectref"/);
  const prod = safe.match(/DEALSPRO_PRODUCTION_SUPABASE_REF: "([^"]+)"/);
  assert.ok(prod && prod[1] !== "stagingprojectref");
  assert.match(safe, /DEALSPRO_EXPECTED_SUPABASE_REF: "stagingprojectref"/);
  assert.match(safe, /VERCEL: "1"/);
  assert.match(safe, /VERCEL_ENV: "preview"/);
  assert.match(safe, /VERCEL_TARGET_ENV: "preview"/);
  for (const name of ["live Stripe key in staging", "missing DEALSPRO_ENV", "missing opposite Supabase ref", "missing own-environment Supabase ref", "missing hosted identity", "swapped Supabase ref mapping", "missing expected ref", "a correct staging configuration"]) {
    assert.ok(s.includes(`["${name}"`), name);
  }
});

test("[#237 RD-12] CI history secret scan is scoped to HEAD ancestry; safeguards retained; no new allowlist", () => {
  const ci = readFileSync(".github/workflows/ci.yml", "utf8");
  const hist = ci.slice(ci.indexOf("- name: Scan git history"), ci.indexOf("- name: Scan working tree"));
  assert.match(hist, /gitleaks" git \./);
  assert.match(hist, /--log-opts="HEAD"/);
  assert.match(hist, /--redact/);
  assert.match(hist, /--exit-code 1/);
  assert.match(ci, /fetch-depth: 0/);
  assert.match(ci, /scripts\/verify-secret-scan\.mjs/);
  const tree = ci.slice(ci.indexOf("- name: Scan working tree"));
  assert.match(tree, /gitleaks" dir \./);
  assert.match(tree, /--redact/);
  assert.match(tree, /--exit-code 1/);
});
