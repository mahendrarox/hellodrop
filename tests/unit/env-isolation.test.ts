/**
 * Issue #237 (supersedes #233/#235) - environment isolation repair (spec §76, UC-797-UC-800).
 * One tagged test per criterion; each asserts a matrix of instances.
 * Synthetic keys are assembled at runtime so no key-shaped literal is
 * committed (the secret scan must stay un-weakened).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import "./css-stub.ts";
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
const opensSoon = (html: string) => /<button class="hd-action hd-soon" disabled="">Opening soon<\/button>/.test(html) && !/hd-action"[^>]*href=/.test(html);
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
  NODE_ENV: "development", DEALSPRO_ENV: "staging", NEXT_PUBLIC_DEALSPRO_ENV: "staging", STRIPE_SECRET_KEY: key("test"),
  NEXT_PUBLIC_SUPABASE_URL: "https://stagingprojectref.supabase.co",
  DEALSPRO_STAGING_SUPABASE_REF: "stagingprojectref", DEALSPRO_PRODUCTION_SUPABASE_REF: "prodprojectrefxx",
  NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: TEST_LINK,
};
const prodCfg = {
  ...stagingCfg, DEALSPRO_ENV: "production", NEXT_PUBLIC_DEALSPRO_ENV: "production", STRIPE_SECRET_KEY: key("live"),
  NEXT_PUBLIC_SUPABASE_URL: "https://prodprojectrefxx.supabase.co", NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: LIVE_LINK,
};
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
    "https://buy.stripe.com/extra/../test_abc", "https://buy.stripe.com/extra/../abc", "https://buy.stripe.com/./abc",
    "https://buy.stripe.com/../abc", "https://buy.stripe.com/.", "https://buy.stripe.com/..", "https://buy.stripe.com/%2e/abc",
    "https://buy.stripe.com/%2e%2e/abc", "https://buy.stripe.com/.%2e/abc", "https://buy.stripe.com/%2e./abc",
    "https://buy.stripe.com/%2E%2E/test_abc", "https://buy.stripe.com/%2E/abc", "https://buy.stripe.com/a/%2e%2e/test_abc",
    "https://buy.stripe.com/test_%61bc", "https://buy.stripe.com/a%2fb", "https://buy.stripe.com\\abc",
    "https://buy.stripe.com/x/..%2ftest_abc", "https://buy.stripe.com//test_abc", "https://buy.stripe.com/abc/..",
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

test("[#237 RD-05] startup refuses mismatches, unproven/partial hosted identity and non-permitted combinations; permitted + local start; no value echoed", () => {
  // payment mode vs environment
  refused({ ...stagingCfg, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: LIVE_LINK }, "live link in staging");
  refused({ ...prodCfg, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: TEST_LINK }, "test link in production");
  refused({ ...stagingCfg, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "https://checkout.stripe.com/test_abc" }, "invalid link");
  // marker vs environment
  refused({ ...stagingCfg, NEXT_PUBLIC_DEALSPRO_ENV: "production" }, "marker mismatch");
  refused({ ...prodCfg, NEXT_PUBLIC_DEALSPRO_ENV: "staging" }, "marker mismatch");
  // hosted identities (a built app is NODE_ENV=production)
  const hosted = (venv: string, target: string) => ({ NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: venv, VERCEL_TARGET_ENV: target });
  const preview = hosted("preview", "preview");
  const production = hosted("production", "production");
  // deployment mismatch, both directions
  refused({ ...prodCfg, ...preview }, "production config on preview deployment");
  refused({ ...stagingCfg, ...production }, "staging config on production deployment");
  // every non-permitted combination
  for (const [v, t] of [
    ["preview", "development"], ["development", "preview"], ["development", "staging"], ["production", "preview"],
    ["production", "staging"], ["preview", "staging"], ["preview", "production"], ["production", "development"],
    ["development", "production"], ["weird", "weird"], ["preview", "qa"], ["Preview", "Preview"], ["preview ", "preview "],
  ]) {
    refused({ ...stagingCfg, ...hosted(v, t) }, `staging cfg ${v}/${t}`);
    refused({ ...prodCfg, ...hosted(v, t) }, `prod cfg ${v}/${t}`);
  }
  // missing / suppressed / empty / partial hosted identity never enters local
  const sig = { VERCEL: "1", VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "preview" };
  for (const [name, over] of Object.entries({
    "VERCEL alone": { VERCEL: "1" }, "VERCEL_ENV alone": { VERCEL_ENV: "preview" },
    "VERCEL_TARGET_ENV alone": { VERCEL_TARGET_ENV: "preview" }, "VERCEL_URL alone": { VERCEL_URL: "x.vercel.app" },
    "VERCEL_PROJECT_ID alone": { VERCEL_PROJECT_ID: "prj_x" }, "VERCEL_PROJECT_NAME alone": { VERCEL_PROJECT_NAME: "p" },
    "VERCEL_GIT alone": { VERCEL_GIT_COMMIT_SHA: "abc" }, "VERCEL_GIT_COMMIT_REF alone": { VERCEL_GIT_COMMIT_REF: "main" },
    "missing VERCEL_TARGET_ENV": { ...sig, VERCEL_TARGET_ENV: undefined }, "missing VERCEL_ENV": { ...sig, VERCEL_ENV: undefined },
    "empty VERCEL_ENV": { ...sig, VERCEL_ENV: "" }, "empty VERCEL_TARGET_ENV": { ...sig, VERCEL_TARGET_ENV: "" },
    "VERCEL not 1": { ...sig, VERCEL: "true" }, "VERCEL empty": { ...sig, VERCEL: "" },
  } as Record<string, Record<string, string | undefined>>)) {
    refused({ ...stagingCfg, ...over }, `${name} (NODE_ENV=development)`);
    refused({ ...stagingCfg, NODE_ENV: "production", ...over }, `${name} (NODE_ENV=production)`);
  }
  // NODE_ENV=development with any Vercel signal is hosted, never local
  refused({ ...stagingCfg, VERCEL_URL: "x.vercel.app" }, "development + signal");
  // no identity and no explicit local boundary
  for (const n of ["production", "test", "", undefined, "Development", "development "]) {
    refused({ ...stagingCfg, NODE_ENV: n }, `NODE_ENV=${n} without Vercel identity`);
  }
  refused({ ...stagingCfg, NODE_ENV: "production", DEALSPRO_LOCAL_DEV: "true" }, "no local-dev flag exists");
  // legitimate
  assert.equal(assertStartupSafety({ ...stagingCfg, ...preview }).environment, "staging");
  assert.equal(assertStartupSafety({ ...stagingCfg, ...hosted("development", "development") }).environment, "staging");
  refused({ ...prodCfg, ...hosted("development", "development") }, "production config on vercel dev");
  assert.equal(assertStartupSafety({ ...prodCfg, ...production }).environment, "production");
  assert.equal(assertStartupSafety(stagingCfg).environment, "staging", "explicit local staging");
  assert.equal(assertStartupSafety({ ...stagingCfg, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" }).environment, "staging");
  assert.equal(assertStartupSafety({ ...stagingCfg, VERCEL: "", VERCEL_ENV: "" }).environment, "staging", "empty signals are not signals");
  // local is not a blessing: other guards still apply to a production config
  refused({ ...prodCfg, NODE_ENV: "development", NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321" }, "local + production app config + local db");
  refused({ ...prodCfg, NODE_ENV: "development", STRIPE_SECRET_KEY: key("test") }, "local production config still guarded");
  // unset payment URL / unset marker still starts
  const { NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: _p, ...noLink } = stagingCfg;
  assert.equal(assertStartupSafety(noLink).environment, "staging");
  const { NEXT_PUBLIC_DEALSPRO_ENV: _m, ...noMarker } = noLink;
  assert.equal(assertStartupSafety(noMarker).environment, "staging");
  // refusal messages name the variable and reason, never a malformed value
  const secret = "credential_" + ["sk", "live", "malformed"].join("_");
  const msgOf = (env: Record<string, string | undefined>) => {
    try { assertStartupSafety(env); } catch (e) { assert.ok(e instanceof GuardRefusal); return (e as Error).message; }
    assert.fail("expected refusal");
  };
  for (const over of [
    { DEALSPRO_ENV: secret }, { NEXT_PUBLIC_DEALSPRO_ENV: secret }, { VERCEL_ENV: secret, VERCEL: "1", VERCEL_TARGET_ENV: secret, NODE_ENV: "production" },
    { VERCEL: secret, VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "preview" }, { NODE_ENV: secret },
    { NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "https://buy.stripe.com/" + secret + "/x" }, { STRIPE_SECRET_KEY: secret },
    { NEXT_PUBLIC_SUPABASE_URL: "https://" + secret + ".supabase.co" }, { NEXT_PUBLIC_SUPABASE_URL: "https://" + secret + ".example.com" },
    { DEALSPRO_STAGING_SUPABASE_REF: secret }, { DEALSPRO_PRODUCTION_SUPABASE_REF: secret },
    { DEALSPRO_EXPECTED_SUPABASE_REF: secret },
  ]) {
    const m = msgOf({ ...stagingCfg, ...over });
    assert.ok(!m.includes(secret) && !m.toLowerCase().includes(secret.toLowerCase()), `echoed: ${m}`);
    assert.match(m, /REFUSED/);
  }
  assert.match(msgOf({ ...stagingCfg, DEALSPRO_STAGING_SUPABASE_REF: secret }), /DEALSPRO_STAGING_SUPABASE_REF/);
});

test("[#237 RD-06] supabase exact-match matrix", () => {
  const S = "stagingprojectref", P = "prodprojectrefxx";
  const base = { DEALSPRO_STAGING_SUPABASE_REF: S, DEALSPRO_PRODUCTION_SUPABASE_REF: P };
  const run = (e: string, url: string, over: Record<string, string | undefined> = {}) =>
    assertSupabaseSeparation({ DEALSPRO_ENV: e, NEXT_PUBLIC_SUPABASE_URL: url, ...base, ...over });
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
  // swapped mapping: staging var = real production ref, production var = real staging ref, URL = real production DB
  const swapped = { DEALSPRO_STAGING_SUPABASE_REF: P, DEALSPRO_PRODUCTION_SUPABASE_REF: S };
  assert.equal(run("staging", `https://${P}.supabase.co`, swapped), P, "without an expected ref the in-app mapping alone is self-consistent");
  no(() => run("staging", `https://${P}.supabase.co`, { ...swapped, DEALSPRO_EXPECTED_SUPABASE_REF: S }), "swapped, expected staging ref");
  no(() => run("production", `https://${S}.supabase.co`, { ...swapped, DEALSPRO_EXPECTED_SUPABASE_REF: P }), "swapped (prod), expected production ref");
  // expected ref: optional if absent, enforced if set
  assert.equal(run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: S }), S);
  assert.equal(run("production", `https://${P}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: P }), P);
  assert.equal(assertStartupSafety({ ...stagingCfg, NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "preview" }).environment, "staging", "hosted without expected ref still starts");
  no(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: P }), "expected = other env's ref");
  no(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: "thirdprojectab" }), "expected unknown");
  no(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: "" }), "expected empty");
  no(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: "Bad Ref" }), "expected malformed");
  no(() => run("staging", "http://localhost:54321", { DEALSPRO_EXPECTED_SUPABASE_REF: P }), "local with wrong expected");
  assert.equal(run("staging", "http://localhost:54321", { DEALSPRO_EXPECTED_SUPABASE_REF: S }), "local:localhost");
  assert.equal(run("staging", "http://localhost:54321"), "local:localhost");
  no(() => run("staging", "http://localhost:54321", { DEALSPRO_STAGING_SUPABASE_REF: undefined }), "local needs both refs");
});

test("[#237 RD-07] /api/version is secret-free and reports bad config instead of throwing", async () => {
  const saved = { ...process.env };
  const reset = () => { for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]; Object.assign(process.env, saved); };
  try {
    for (const k of Object.keys(process.env)) if (k.startsWith("VERCEL")) delete process.env[k];
    for (const k of ["DEALSPRO_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL", "DEALSPRO_ALLOW_SMS", "DEALSPRO_EXPECTED_SUPABASE_REF"]) delete process.env[k];
    Object.assign(process.env, stagingCfg, { NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "preview", VERCEL_GIT_COMMIT_SHA: "a".repeat(40) });
    const good = await GET().json();
    assert.deepEqual(Object.keys(good).sort(), ["commit", "environment", "messaging", "paymentMode", "supabaseRef"]);
    assert.deepEqual(good, { commit: "a".repeat(40), environment: "staging", supabaseRef: "stagingprojectref", paymentMode: "test", messaging: "off" });
    const text = JSON.stringify(good);
    for (const secret of [key("test"), "buy.stripe.com", "supabase.co", "http"]) assert.ok(!text.includes(secret), secret);
    process.env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL = "https://evil.example/abc";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://thirdprojectab.supabase.co";
    delete process.env.DEALSPRO_ENV;
    const bad = await GET().json();
    assert.equal(bad.environment, null);
    assert.equal(bad.supabaseRef, null);
    assert.equal(bad.paymentMode, "invalid");
    assert.equal(bad.messaging, "off");
    assert.ok(!JSON.stringify(bad).includes("evil.example"));
    // unsafe-but-configured states never read as healthy; never throw; never echo values
    const secret = "credential_" + ["sk", "live", "malformed"].join("_");
    const hosted = (v: string, t: string) => ({ NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: v, VERCEL_TARGET_ENV: t });
    const unsafe: [string, Record<string, string | undefined>, "environment" | "supabaseRef" | "paymentMode"][] = [
      ["production config on preview deployment", { ...prodCfg, ...hosted("preview", "preview") }, "environment"],
      ["staging config on production deployment", { ...stagingCfg, ...hosted("production", "production") }, "environment"],
      ["missing hosted identity", { ...stagingCfg, NODE_ENV: "production" }, "environment"],
      ["partial hosted identity", { ...stagingCfg, VERCEL: "1" }, "environment"],
      ["marker mismatch", { ...stagingCfg, NEXT_PUBLIC_DEALSPRO_ENV: "production" }, "environment"],
      ["stripe live key in staging", { ...stagingCfg, STRIPE_SECRET_KEY: key("live") }, "paymentMode"],
      ["stripe test key in production", { ...prodCfg, ...hosted("production", "production"), STRIPE_SECRET_KEY: key("test") }, "paymentMode"],
      ["swapped refs, expected ref set", { ...stagingCfg, DEALSPRO_STAGING_SUPABASE_REF: "prodprojectrefxx", DEALSPRO_PRODUCTION_SUPABASE_REF: "stagingprojectref", NEXT_PUBLIC_SUPABASE_URL: "https://prodprojectrefxx.supabase.co", DEALSPRO_EXPECTED_SUPABASE_REF: "stagingprojectref" }, "supabaseRef"],
      ["expected ref mismatch", { ...stagingCfg, DEALSPRO_EXPECTED_SUPABASE_REF: "prodprojectrefxx" }, "supabaseRef"],
      ["malformed values", { ...stagingCfg, STRIPE_SECRET_KEY: secret, DEALSPRO_EXPECTED_SUPABASE_REF: secret, VERCEL_ENV: secret }, "environment"],
    ];
    for (const [name, cfg, field] of unsafe) {
      for (const k of Object.keys(process.env)) if (k.startsWith("VERCEL") || k.startsWith("DEALSPRO") || k === "NODE_ENV") delete process.env[k];
      Object.assign(process.env, cfg);
      const res = await GET().json();
      assert.ok(res[field] === null || res[field] === "invalid", `${name}: ${field} is ${res[field]}`);
      assert.ok(!JSON.stringify(res).includes(secret) && !JSON.stringify(res).includes("supabase.co"), name);
    }
    // a healthy hosted deployment still reports healthy values
    for (const k of Object.keys(process.env)) if (k.startsWith("VERCEL") || k.startsWith("DEALSPRO")) delete process.env[k];
    Object.assign(process.env, stagingCfg, hosted("preview", "preview"));
    assert.equal((await GET().json()).environment, "staging");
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
  const STG = { ...GOOD, environment: "staging", supabaseRef: "stagingprojectref", paymentMode: "test" };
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
    ["production local:localhost", { ...GOOD, supabaseRef: "local:localhost" }],
    ["production local:127.0.0.1", { ...GOOD, supabaseRef: "local:127.0.0.1" }],
    ["production unknown ref", { ...GOOD, supabaseRef: "unknown" }],
    ["production whitespace ref", { ...GOOD, supabaseRef: " prodprojectrefxx " }],
    ["production whitespace-only ref", { ...GOOD, supabaseRef: "   " }],
    ["production arbitrary URL ref", { ...GOOD, supabaseRef: "https://prodprojectrefxx.supabase.co" }],
    ["production uppercase ref", { ...GOOD, supabaseRef: "PRODPROJECTREFXX" }],
    ["production empty ref", { ...GOOD, supabaseRef: "" }],
    ["production short ref", { ...GOOD, supabaseRef: "abc" }],
    ["staging other local form", { ...STG, supabaseRef: "local:evil" }],
    ["staging local:0.0.0.0", { ...STG, supabaseRef: "local:0.0.0.0" }],
    ["staging whitespace local", { ...STG, supabaseRef: "local:localhost " }],
    ["staging uppercase", { ...STG, supabaseRef: "STAGINGPROJECTREF" }],
    ["staging arbitrary URL", { ...STG, supabaseRef: "http://localhost:54321" }],
    ["local identity with unknown environment", { ...STG, environment: null, supabaseRef: "local:localhost" }],
  ];
  for (const [name, body, extra] of red) assert.equal((await smoke(body, extra)).ok, false, name);
  assert.equal((await smoke(GOOD)).ok, true);
  assert.equal((await smoke(GOOD, { expectedEnvironment: "production", expectedSupabaseRef: "prodprojectrefxx" })).ok, true);
  assert.equal((await smoke({ ...GOOD, paymentMode: "none" })).ok, true);
  const stg = { ...GOOD, environment: "staging", supabaseRef: "stagingprojectref", paymentMode: "test" };
  assert.equal((await smoke(stg, { expectedEnvironment: "staging" })).ok, true);
  assert.equal((await smoke({ ...STG, supabaseRef: "local:localhost" })).ok, true, "staging explicit local identifier");
  assert.equal((await smoke({ ...STG, supabaseRef: "local:127.0.0.1" })).ok, true, "staging explicit loopback identifier");
  const cli = readFileSync("scripts/smoke.ts", "utf8");
  assert.match(cli, /REQUIRE_EXPECTED_SUPABASE_REF/);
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
  const stg = readFileSync(".github/workflows/staging-smoke.yml", "utf8");
  assert.match(stg, /EXPECTED_ENVIRONMENT: staging/);
  // expected DB refs come from independently maintained GitHub variables; a missing one is red, never skipped
  assert.match(stg, /EXPECTED_SUPABASE_REF: \$\{\{ vars\.EXPECTED_STAGING_SUPABASE_REF \}\}/);
  assert.match(stg, /REQUIRE_EXPECTED_SUPABASE_REF: "true"/);
  const gate = p.slice(p.indexOf("Smoke gate"), promote);
  assert.match(gate, /EXPECTED_SUPABASE_REF: \$\{\{ vars\.EXPECTED_STAGING_SUPABASE_REF \}\}/);
  assert.match(gate, /REQUIRE_EXPECTED_SUPABASE_REF: "true"/);
  assert.match(verifyBlock, /EXPECTED_SUPABASE_REF: \$\{\{ vars\.EXPECTED_PRODUCTION_SUPABASE_REF \}\}/);
  assert.match(verifyBlock, /REQUIRE_EXPECTED_SUPABASE_REF: "true"/);
  assert.ok(!/EXPECTED_SUPABASE_REF: *[a-z0-9]{8,}\s/.test(p + stg), "no literal ref in workflows");
});

test("[#237 RD-10] DEPLOY.md states current truth, config matrix, identity mapping, rollback, kill switch and the Drop-window rule", () => {
  const d = readFileSync("docs/DEPLOY.md", "utf8");
  for (const s of [
    "hellodrop-studio", "www.hellodrop.ai", "studio.hellodrop.ai", "staging.hellodrop.ai",
    "NEXT_PUBLIC_DEALSPRO_ENV", "NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL", "VERCEL_ENV", "VERCEL_TARGET_ENV",
    "Deployment identity", "Rollback", "Payment-link kill switch", "EXPECTED_ENVIRONMENT", "six secrets",
    "No production promotion during a live Drop window.",
    "DEALSPRO_EXPECTED_SUPABASE_REF", "EXPECTED_STAGING_SUPABASE_REF", "EXPECTED_PRODUCTION_SUPABASE_REF",
    "Automatically expose System Environment Variables", "NODE_ENV", "Explicit local boundary",
    "swapped", "not checkout-ready", "paymentMode=none",
  ]) assert.ok(d.includes(s), `DEPLOY.md missing: ${s}`);
  // the permitted-combination table matches the code exactly (three rows, nothing broader)
  for (const row of ["| `production` / `production` |", "| `preview` / `preview` |", "| `development` / `development` |"]) assert.ok(d.includes(row), row);
  assert.ok(!d.includes("| `preview` / `staging`"), "no custom-environment combination documented");
  assert.ok(!d.includes("DEALSPRO_LOCAL_DEV"), "no local-dev flag");
});

test("[#237 RD-11] startup-refusal SAFE fixture carries both Supabase refs and keeps/adds refusal checks", () => {
  const s = readFileSync("scripts/verify-startup-refusal.mjs", "utf8");
  const safe = s.slice(s.indexOf("const SAFE"), s.indexOf("};", s.indexOf("const SAFE")));
  assert.match(safe, /NEXT_PUBLIC_SUPABASE_URL: "https:\/\/stagingprojectref\.supabase\.co"/);
  assert.match(safe, /DEALSPRO_STAGING_SUPABASE_REF: "stagingprojectref"/);
  const prod = safe.match(/DEALSPRO_PRODUCTION_SUPABASE_REF: "([^"]+)"/);
  assert.ok(prod && prod[1] !== "stagingprojectref");
  assert.match(safe, /VERCEL: "1"/);
  assert.match(safe, /VERCEL_ENV: "preview"/);
  assert.match(safe, /VERCEL_TARGET_ENV: "preview"/);
  assert.match(safe, /NEXT_PUBLIC_DEALSPRO_ENV: "staging"/);
  assert.match(s, /DEALSPRO_EXPECTED_SUPABASE_REF/);
  for (const name of ["missing hosted identity", "swapped Supabase ref mapping", "live Stripe key in staging", "missing DEALSPRO_ENV", "missing opposite Supabase ref", "missing own-environment Supabase ref", "a correct staging configuration"]) {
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
