/**
 * Issue #237 - environment isolation repair (spec §76, UC-797-UC-800).
 * One tagged test per criterion; each asserts a matrix of instances.
 * Synthetic keys are assembled at runtime so no key-shaped literal is
 * committed (the secret scan must stay un-weakened).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
    // raw multi-segment and dot-segment paths that WHATWG normalization would collapse to a valid link
    "https://buy.stripe.com/extra/../test_abc", "https://buy.stripe.com/extra/../abc", "https://buy.stripe.com/./test_abc",
    "https://buy.stripe.com/../abc", "https://buy.stripe.com/%2e%2e/test_abc", "https://buy.stripe.com/%2E%2E/abc",
    "https://buy.stripe.com/.%2e/abc", "https://buy.stripe.com/%2e./abc", "https://buy.stripe.com/%2e/test_abc",
    "https://buy.stripe.com/abc/..", "https://buy.stripe.com/abc/.", "https://buy.stripe.com//abc",
    "https://buy.stripe.com/a%2Fb", "https://buy.stripe.com/test_abc/../test_abc", "https://buy.stripe.com/extra/..%2ftest_abc",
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

test("[#237 RD-05] startup refuses payment/marker/deployment mismatches in both directions; legitimate configs start", () => {
  // payment mode vs environment
  refused({ ...stagingCfg, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: LIVE_LINK }, "live link in staging");
  refused({ ...prodCfg, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: TEST_LINK }, "test link in production");
  refused({ ...stagingCfg, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "https://checkout.stripe.com/test_abc" }, "invalid link");
  // marker vs environment
  refused({ ...stagingCfg, NEXT_PUBLIC_DEALSPRO_ENV: "production" }, "marker mismatch");
  refused({ ...prodCfg, NEXT_PUBLIC_DEALSPRO_ENV: "staging" }, "marker mismatch");
  // deployment identity: complete production set on preview/staging deployments, and the reverse
  const preview = { VERCEL: "1", VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "preview" };
  const production = { VERCEL: "1", VERCEL_ENV: "production", VERCEL_TARGET_ENV: "production" };
  const vdev = { VERCEL: "1", VERCEL_ENV: "development", VERCEL_TARGET_ENV: "development" };
  const local = { NODE_ENV: "development" };
  refused({ ...prodCfg, ...preview }, "production config on preview deployment");
  refused({ ...prodCfg, ...vdev }, "production config on vercel dev");
  refused({ ...stagingCfg, ...production }, "staging config on production deployment");
  // P0-01: missing / suppressed / empty / partial identity on a hosted deployment never enters local
  refused({ ...stagingCfg, NODE_ENV: "production" }, "NODE_ENV=production, no identity");
  refused({ ...prodCfg, NODE_ENV: "production" }, "production config, NODE_ENV=production, no identity");
  refused({ ...stagingCfg, NODE_ENV: "test" }, "NODE_ENV=test, no identity");
  refused({ ...stagingCfg }, "NODE_ENV unset, no identity");
  refused({ ...stagingCfg, NODE_ENV: "" }, "NODE_ENV empty, no identity");
  refused({ ...stagingCfg, NODE_ENV: "Development" }, "NODE_ENV not exactly development");
  for (const sig of ["VERCEL", "VERCEL_ENV", "VERCEL_TARGET_ENV", "VERCEL_URL", "VERCEL_REGION", "VERCEL_DEPLOYMENT_ID",
    "VERCEL_PROJECT_ID", "VERCEL_PROJECT_NAME", "VERCEL_GIT_COMMIT_SHA", "VERCEL_GIT_COMMIT_REF", "NOW_REGION"]) {
    refused({ ...stagingCfg, NODE_ENV: "development", [sig]: sig === "VERCEL" ? "1" : "x" }, `NODE_ENV=development with ${sig} alone is hosted`);
    refused({ ...stagingCfg, NODE_ENV: "production", [sig]: sig === "VERCEL" ? "1" : "x" }, `${sig} alone`);
  }
  refused({ ...prodCfg, NODE_ENV: "development", ...preview }, "development NODE_ENV never makes a preview deployment local");
  refused({ ...stagingCfg, NODE_ENV: "production", VERCEL: "1" }, "VERCEL=1 alone");
  refused({ ...stagingCfg, NODE_ENV: "production", ...preview, VERCEL: "" }, "VERCEL suppressed");
  refused({ ...stagingCfg, NODE_ENV: "production", ...preview, VERCEL: "true" }, "VERCEL not exactly 1");
  refused({ ...stagingCfg, NODE_ENV: "production", ...preview, VERCEL_ENV: "" }, "VERCEL_ENV empty");
  refused({ ...stagingCfg, NODE_ENV: "production", ...preview, VERCEL_ENV: undefined }, "VERCEL_ENV missing");
  refused({ ...stagingCfg, NODE_ENV: "production", ...preview, VERCEL_TARGET_ENV: "" }, "VERCEL_TARGET_ENV empty");
  refused({ ...stagingCfg, NODE_ENV: "production", ...preview, VERCEL_TARGET_ENV: undefined }, "VERCEL_TARGET_ENV missing");
  refused({ ...stagingCfg, NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "weird", VERCEL_TARGET_ENV: "weird" }, "unknown identity");
  // P2-02: only (production,production), (preview,preview), (development,development) are permitted
  const envs = ["production", "preview", "development", "staging", "qa", "", undefined];
  for (const ve of envs) for (const te of envs) {
    const permitted = ve === te && (ve === "production" || ve === "preview" || ve === "development");
    const hosted = { NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: ve, VERCEL_TARGET_ENV: te };
    if (permitted) {
      const cfg = ve === "production" ? prodCfg : stagingCfg;
      assert.equal(assertStartupSafety({ ...cfg, ...hosted }).environment, ve === "production" ? "production" : "staging", `${ve}/${te}`);
      refused({ ...(ve === "production" ? stagingCfg : prodCfg), ...hosted }, `${ve}/${te} wrong app env`);
    } else {
      refused({ ...stagingCfg, ...hosted }, `${ve}/${te} staging cfg`);
      refused({ ...prodCfg, ...hosted }, `${ve}/${te} production cfg`);
    }
  }
  // P2-03: refusal messages name the variable and reason, never the malformed value
  const secretish = ["sk", "live", "malformed", "value"].join("_");
  const messageOf = (env: Record<string, string | undefined>) => {
    try { assertStartupSafety(env); } catch (e) { return (e as Error).message; }
    return assert.fail("expected a refusal");
  };
  const leaky: Record<string, string | undefined>[] = [
    { ...stagingCfg, ...local, DEALSPRO_ENV: secretish },
    { ...stagingCfg, ...local, DEALSPRO_STAGING_SUPABASE_REF: secretish },
    { ...stagingCfg, ...local, DEALSPRO_PRODUCTION_SUPABASE_REF: secretish },
    { ...stagingCfg, ...local, DEALSPRO_EXPECTED_SUPABASE_REF: secretish },
    { ...stagingCfg, ...local, NEXT_PUBLIC_SUPABASE_URL: `https://${secretish}.example.com` },
    { ...stagingCfg, ...local, NEXT_PUBLIC_SUPABASE_URL: `https://${secretish.replace(/_/g, "")}.supabase.co` },
    { ...stagingCfg, NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: secretish, VERCEL_TARGET_ENV: secretish },
    { ...stagingCfg, NODE_ENV: "production", ...preview, VERCEL_TARGET_ENV: secretish },
    { ...stagingCfg, NODE_ENV: "production", ...preview, VERCEL: secretish },
    { ...stagingCfg, ...local, NEXT_PUBLIC_DEALSPRO_ENV: secretish },
    { ...stagingCfg, ...local, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: `https://buy.stripe.com/${secretish}-x` },
    { ...stagingCfg, ...local, STRIPE_SECRET_KEY: secretish },
  ];
  for (const env of leaky) {
    const m = messageOf(env);
    assert.ok(!m.includes(secretish) && !m.includes(secretish.replace(/_/g, "")), `echoed a value: ${m}`);
    assert.match(m, /\[(env|supabase|deployment|payment-link|stripe)\] REFUSED: \S+/);
  }
  assert.match(messageOf({ ...stagingCfg, ...local, DEALSPRO_STAGING_SUPABASE_REF: secretish }), /DEALSPRO_STAGING_SUPABASE_REF/);
  // legitimate
  assert.equal(assertStartupSafety({ ...stagingCfg, ...preview }).environment, "staging");
  assert.equal(assertStartupSafety({ ...stagingCfg, NODE_ENV: "production", ...preview }).environment, "staging");
  assert.equal(assertStartupSafety({ ...stagingCfg, ...vdev }).environment, "staging");
  assert.equal(assertStartupSafety({ ...prodCfg, ...production }).environment, "production");
  assert.equal(assertStartupSafety({ ...stagingCfg, ...local }).environment, "staging", "explicit local staging, no local-dev flag");
  assert.equal(assertStartupSafety({ ...stagingCfg, ...local, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" }).environment, "staging");
  // local production app config is NOT blessed: every other guard still applies
  refused({ ...prodCfg, ...local, STRIPE_SECRET_KEY: key("test") }, "local with production config still hits the Stripe guard");
  refused({ ...prodCfg, ...local, NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321" }, "local production cannot use a local database");
  // unset payment URL / unset marker still starts
  const { NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: _p, ...noLink0 } = stagingCfg;
  const noLink = { ...noLink0, ...local };
  assert.equal(assertStartupSafety(noLink).environment, "staging");
  const { NEXT_PUBLIC_DEALSPRO_ENV: _m, ...noMarker } = noLink;
  assert.equal(assertStartupSafety(noMarker).environment, "staging");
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
  // P1-01: swapped mapping (staging ref var = real production ref, production ref var = real staging ref,
  // URL = real production DB) passes the mapping checks but is refused by the independent expected ref.
  const swapped = { DEALSPRO_STAGING_SUPABASE_REF: P, DEALSPRO_PRODUCTION_SUPABASE_REF: S };
  assert.equal(run("staging", `https://${P}.supabase.co`, swapped), P, "same-channel mapping alone cannot see the swap");
  no(() => run("staging", `https://${P}.supabase.co`, { ...swapped, DEALSPRO_EXPECTED_SUPABASE_REF: S }), "swapped mapping, correct expected ref");
  no(() => run("production", `https://${S}.supabase.co`, { ...swapped, DEALSPRO_EXPECTED_SUPABASE_REF: P }), "swapped mapping (production), correct expected ref");
  assert.equal(run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: S }), S);
  assert.equal(run("production", `https://${P}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: P }), P);
  assert.equal(run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: undefined }), S, "absent expected ref does not by itself refuse");
  no(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: P }), "expected ref mismatch");
  no(() => run("production", `https://${P}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: S }), "expected ref mismatch (prod)");
  no(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: "" }), "empty expected ref");
  no(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: "BAD ref" }), "malformed expected ref");
  no(() => run("staging", "http://localhost:54321", { DEALSPRO_EXPECTED_SUPABASE_REF: P }), "local with mismatched expected ref");
  assert.equal(run("staging", "http://localhost:54321", { DEALSPRO_EXPECTED_SUPABASE_REF: S }), "local:localhost");
  // P2-03: refusals never echo the configured values
  const leak = ["leaky", "value", "abc123"].join("");
  const msg = (f: () => unknown) => { try { f(); } catch (e) { return (e as Error).message; } return assert.fail("no refusal"); };
  for (const m of [
    msg(() => run("staging", `https://${leak}.supabase.co`)),
    msg(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_STAGING_SUPABASE_REF: leak.toUpperCase() })),
    msg(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: leak })),
    msg(() => run("staging", `https://${leak}.example.com`)),
    msg(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_PRODUCTION_SUPABASE_REF: leak.toUpperCase() })),
  ]) assert.ok(!m.toLowerCase().includes(leak) && !m.includes(S) && !m.includes(P), m);
  assert.equal(run("staging", "http://localhost:54321"), "local:localhost");
  no(() => run("staging", "http://localhost:54321", { DEALSPRO_STAGING_SUPABASE_REF: undefined }), "local needs both refs");
});

test("[#237 RD-07] /api/version is secret-free and reports bad config instead of throwing", async () => {
  const saved = { ...process.env };
  const reset = () => { for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]; Object.assign(process.env, saved); };
  try {
    for (const k of ["DEALSPRO_ENV", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL", "DEALSPRO_ALLOW_SMS"]) delete process.env[k];
    const hosted = { VERCEL: "1", VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "preview", VERCEL_GIT_COMMIT_SHA: "a".repeat(40) };
    for (const k of ["VERCEL", "VERCEL_ENV", "VERCEL_TARGET_ENV", "NEXT_PUBLIC_DEALSPRO_ENV", "DEALSPRO_EXPECTED_SUPABASE_REF"]) delete process.env[k];
    Object.assign(process.env, stagingCfg, hosted);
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

    // P1-03: configured-but-unsafe values are never reported as healthy; diagnostics never throw or echo values.
    const reset2 = () => { for (const k of ["VERCEL", "VERCEL_ENV", "VERCEL_TARGET_ENV", "NEXT_PUBLIC_DEALSPRO_ENV", "DEALSPRO_EXPECTED_SUPABASE_REF", "STRIPE_SECRET_KEY"]) delete process.env[k]; Object.assign(process.env, stagingCfg, hosted); };
    const probe = async (over: Record<string, string | undefined>) => {
      reset2();
      for (const [k, v] of Object.entries(over)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
      const body = await GET().json();
      assert.deepEqual(Object.keys(body).sort(), ["commit", "environment", "messaging", "paymentMode", "supabaseRef"]);
      const text = JSON.stringify(body);
      for (const forbidden of [key("test"), key("live"), "buy.stripe.com", "supabase.co", "malformed-value"]) assert.ok(!text.includes(forbidden), forbidden);
      return body;
    };
    reset2();
    assert.equal((await probe({})).environment, "staging");
    // deployment mismatch, both directions
    assert.equal((await probe({ VERCEL_ENV: "production", VERCEL_TARGET_ENV: "production" })).environment, null, "staging config on production deployment");
    const prodOnPreview = await probe({ ...prodCfg });
    assert.equal(prodOnPreview.environment, null, "production config on preview deployment");
    // missing / suppressed / non-permitted hosted identity
    assert.equal((await probe({ VERCEL: undefined, VERCEL_ENV: undefined, VERCEL_TARGET_ENV: undefined, NODE_ENV: "production" })).environment, null, "missing hosted identity");
    assert.equal((await probe({ VERCEL_TARGET_ENV: "development" })).environment, null, "non-permitted combination");
    assert.equal((await probe({ VERCEL: "" })).environment, null, "suppressed VERCEL");
    // marker mismatch, Stripe key mode mismatch
    assert.equal((await probe({ NEXT_PUBLIC_DEALSPRO_ENV: "production" })).environment, null, "marker mismatch");
    assert.equal((await probe({ STRIPE_SECRET_KEY: key("live") })).environment, null, "Stripe mode mismatch");
    const wrongMode = await probe({ NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: LIVE_LINK });
    assert.equal(wrongMode.paymentMode, "invalid", "live payment link in staging is never reported as live");
    // swapped / expected-ref mismatch
    const sw = { NEXT_PUBLIC_SUPABASE_URL: "https://prodprojectrefxx.supabase.co", DEALSPRO_STAGING_SUPABASE_REF: "prodprojectrefxx", DEALSPRO_PRODUCTION_SUPABASE_REF: "stagingprojectref" };
    assert.equal((await probe(sw)).supabaseRef, "prodprojectrefxx", "mapping alone cannot see the swap");
    assert.equal((await probe({ ...sw, DEALSPRO_EXPECTED_SUPABASE_REF: "stagingprojectref" })).supabaseRef, null, "swapped mapping with expected ref");
    assert.equal((await probe({ DEALSPRO_EXPECTED_SUPABASE_REF: "prodprojectrefxx" })).supabaseRef, null, "expected-ref mismatch");
    assert.equal((await probe({ DEALSPRO_EXPECTED_SUPABASE_REF: "stagingprojectref" })).supabaseRef, "stagingprojectref");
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
    // P1-02: database-identity format and legality, no expectations supplied
    ...["local:localhost", "local:127.0.0.1", "unknown", " prodprojectrefxx", "prodprojectrefxx ", "", "ProdProjectRefXx", "short",
      "https://prodprojectrefxx.supabase.co", "prodprojectrefxx.supabase.co", "has-dash-ref-xx", "local:evilhost"].map(
      (r): [string, unknown] => [`production supabaseRef ${JSON.stringify(r)}`, { ...GOOD, supabaseRef: r }]),
    ...["local:localhost:54321", "local:0.0.0.0", "local:", "local:LOCALHOST", " local:localhost", "local:localhost ", "unknown", "",
      "http://localhost:54321", "StagingProjectRef", "local:127.0.0.2"].map(
      (r): [string, unknown] => [`staging supabaseRef ${JSON.stringify(r)}`, { ...GOOD, environment: "staging", paymentMode: "test", supabaseRef: r }]),
  ];
  for (const [name, body, extra] of red) assert.equal((await smoke(body, extra)).ok, false, name);
  assert.equal((await smoke(GOOD)).ok, true);
  assert.equal((await smoke(GOOD, { expectedEnvironment: "production", expectedSupabaseRef: "prodprojectrefxx" })).ok, true);
  assert.equal((await smoke({ ...GOOD, paymentMode: "none" })).ok, true);
  const stg = { ...GOOD, environment: "staging", supabaseRef: "stagingprojectref", paymentMode: "test" };
  assert.equal((await smoke(stg, { expectedEnvironment: "staging" })).ok, true);
  for (const r of ["local:localhost", "local:127.0.0.1", "stagingprojectref"]) {
    assert.equal((await smoke({ ...stg, supabaseRef: r })).ok, true, `staging accepts ${r}`);
  }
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
  const stagingWf = readFileSync(".github/workflows/staging-smoke.yml", "utf8");
  assert.match(stagingWf, /EXPECTED_ENVIRONMENT: staging/);
  // independently maintained GitHub variables feed EXPECTED_SUPABASE_REF; a missing one is red
  assert.match(stagingWf, /EXPECTED_SUPABASE_REF: \$\{\{ vars\.EXPECTED_STAGING_SUPABASE_REF \}\}/);
  assert.match(stagingWf, /-n "\$\{EXPECTED_SUPABASE_REF:-\}" \] \|\| \{[^}]*exit 1/);
  const gate = p.slice(p.indexOf("Smoke gate"), promote);
  assert.match(gate, /EXPECTED_SUPABASE_REF: \$\{\{ vars\.EXPECTED_STAGING_SUPABASE_REF \}\}/);
  assert.match(gate, /-n "\$\{EXPECTED_SUPABASE_REF:-\}" \] \|\| \{[^}]*exit 1/);
  assert.match(verifyBlock, /EXPECTED_SUPABASE_REF: \$\{\{ vars\.EXPECTED_PRODUCTION_SUPABASE_REF \}\}/);
  assert.match(verifyBlock, /-n "\$\{EXPECTED_SUPABASE_REF:-\}" \] \|\| \{[^}]*exit 1/);
  assert.ok(verifyBlock.indexOf("-n \"${EXPECTED_SUPABASE_REF") < verifyBlock.indexOf("scripts/smoke.ts"));
});

test("[#237 RD-10] DEPLOY.md states current truth, config matrix, identity mapping, rollback, kill switch and the Drop-window rule", () => {
  const d = readFileSync("docs/DEPLOY.md", "utf8");
  for (const s of [
    "hellodrop-studio", "www.hellodrop.ai", "studio.hellodrop.ai", "staging.hellodrop.ai",
    "NEXT_PUBLIC_DEALSPRO_ENV", "NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL", "VERCEL_ENV", "VERCEL_TARGET_ENV",
    "Deployment identity", "Rollback", "Payment-link kill switch", "EXPECTED_ENVIRONMENT", "six secrets",
    "No production promotion during a live Drop window.",
    "Explicit local boundary", "NODE_ENV", "DEALSPRO_EXPECTED_SUPABASE_REF", "EXPECTED_STAGING_SUPABASE_REF",
    "EXPECTED_PRODUCTION_SUPABASE_REF", "Residual", "Automatically expose System Environment Variables",
    "not** checkout-ready",
  ]) assert.ok(d.includes(s), `DEPLOY.md missing: ${s}`);
  // the permitted identity-combination table matches the code exactly
  for (const row of ["| `production` / `production` |", "| `preview` / `preview` |", "| `development` / `development` |"]) assert.ok(d.includes(row), row);
  assert.ok(!d.includes("| `preview` / `staging`") || d.includes("no `(preview, staging)`"));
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
  assert.ok(s.includes("DEALSPRO_EXPECTED_SUPABASE_REF"), "a check that uses the expected ref");
  for (const name of ["missing hosted Vercel identity", "swapped Supabase ref mapping with the correct expected ref", "live Stripe key in staging", "missing DEALSPRO_ENV", "missing opposite Supabase ref", "missing own-environment Supabase ref", "a correct staging configuration"]) {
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
