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
const LOCAL = { NODE_ENV: "development" };
const HOSTED = { NODE_ENV: "production", VERCEL: "1" };
const SECRETISH = ["sk", "live", "malformed"].join("_");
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
    "https://buy.stripe.com:8443/abc",
    "https://buy.stripe.com/extra/../test_abc", "https://buy.stripe.com/extra/../abc", "https://buy.stripe.com/./test_abc",
    "https://buy.stripe.com/../abc", "https://buy.stripe.com/%2e%2e/abc", "https://buy.stripe.com/%2E%2E/test_abc",
    "https://buy.stripe.com/.%2e/abc", "https://buy.stripe.com/%2e./abc", "https://buy.stripe.com/%2e/abc",
    "https://buy.stripe.com/a%2fb", "https://buy.stripe.com/a\\b", "https://buy.stripe.com//abc", "https://buy.stripe.com/abc/.", "https://buy.stripe.com\\@evil.com/abc", "https://buy.stripe.com/a b", "",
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
  const local = (c: Record<string, string | undefined>) => ({ ...c, ...LOCAL });
  const hosted = (c: Record<string, string | undefined>, venv?: string, target?: string, node = "production") => ({
    ...c, NODE_ENV: node, VERCEL: "1", ...(venv !== undefined && { VERCEL_ENV: venv }), ...(target !== undefined && { VERCEL_TARGET_ENV: target }),
  });
  // payment mode vs environment
  refused(local({ ...stagingCfg, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: LIVE_LINK }), "live link in staging");
  refused(local({ ...prodCfg, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: TEST_LINK }), "test link in production");
  refused(local({ ...stagingCfg, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "https://checkout.stripe.com/test_abc" }), "invalid link");
  // marker vs environment
  refused(local({ ...stagingCfg, NEXT_PUBLIC_DEALSPRO_ENV: "production" }), "marker mismatch");
  refused(local({ ...prodCfg, NEXT_PUBLIC_DEALSPRO_ENV: "staging" }), "marker mismatch");
  // deployment identity mismatch, both directions
  refused(hosted(prodCfg, "preview", "preview"), "production config on preview deployment");
  refused(hosted(prodCfg, "development", "development"), "production config on vercel dev");
  refused(hosted(stagingCfg, "production", "production"), "staging config on production deployment");
  // missing / suppressed / partial hosted identity never enters local
  refused(hosted(stagingCfg), "VERCEL=1 alone");
  refused(hosted(stagingCfg, "preview"), "no target env");
  refused(hosted(stagingCfg, undefined, "preview"), "no VERCEL_ENV");
  refused(hosted(stagingCfg, "", ""), "empty identity");
  refused(hosted(stagingCfg, "preview", undefined, "development"), "NODE_ENV=development + VERCEL=1 + incomplete is still hosted");
  for (const sig of ["VERCEL_ENV", "VERCEL_TARGET_ENV", "VERCEL_URL", "VERCEL_REGION", "VERCEL_DEPLOYMENT_ID", "VERCEL_PROJECT_ID", "VERCEL_PROJECT_NAME", "VERCEL_GIT_COMMIT_SHA", "NOW_REGION"]) {
    refused({ ...stagingCfg, NODE_ENV: "development", [sig]: "x" }, `NODE_ENV=development with ${sig}`);
    refused({ ...stagingCfg, NODE_ENV: "production", [sig]: "x" }, `${sig} alone`);
  }
  refused({ ...stagingCfg, NODE_ENV: "development", VERCEL: "1" }, "development + VERCEL=1 only");
  refused({ ...stagingCfg, VERCEL: "true", VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "preview" }, "VERCEL not exactly 1");
  // NODE_ENV without an explicit local boundary
  for (const node of ["production", "test", "", undefined]) refused({ ...stagingCfg, NODE_ENV: node }, `NODE_ENV=${node} no identity`);
  refused({ ...stagingCfg, NODE_ENV: "Development" }, "case variant is not local");
  // every non-permitted combination
  const vals = ["production", "preview", "development", "staging", "qa"];
  const permitted = new Set(["production/production", "preview/preview", "development/development"]);
  for (const v of vals) for (const t of vals) {
    if (permitted.has(`${v}/${t}`)) continue;
    refused(hosted(stagingCfg, v, t), `${v}/${t}`);
    refused(hosted(prodCfg, v, t), `${v}/${t} prod`);
  }
  // permitted combinations and local development start
  assert.equal(assertStartupSafety(hosted(stagingCfg, "preview", "preview")).environment, "staging");
  assert.equal(assertStartupSafety(hosted(stagingCfg, "development", "development")).environment, "staging");
  assert.equal(assertStartupSafety(hosted(prodCfg, "production", "production")).environment, "production");
  assert.equal(assertStartupSafety(local(stagingCfg)).environment, "staging", "explicit local staging");
  assert.equal(assertStartupSafety(local({ ...stagingCfg, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" })).environment, "staging");
  // unset payment URL / unset marker still starts
  const { NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: _p, ...noLink } = stagingCfg;
  assert.equal(assertStartupSafety(local(noLink)).environment, "staging");
  const { NEXT_PUBLIC_DEALSPRO_ENV: _m, ...noMarker } = noLink;
  assert.equal(assertStartupSafety(local(noMarker)).environment, "staging");
  // refusal messages name the variable and reason, never the malformed value
  const malformed: Record<string, string | undefined>[] = [
    local({ ...stagingCfg, DEALSPRO_ENV: SECRETISH }),
    local({ ...stagingCfg, DEALSPRO_STAGING_SUPABASE_REF: SECRETISH }),
    local({ ...stagingCfg, DEALSPRO_EXPECTED_SUPABASE_REF: SECRETISH }),
    local({ ...stagingCfg, NEXT_PUBLIC_SUPABASE_URL: `https://${SECRETISH}.example.com` }),
    local({ ...stagingCfg, NEXT_PUBLIC_SUPABASE_URL: `https://${SECRETISH}.supabase.co` }),
    local({ ...stagingCfg, NEXT_PUBLIC_DEALSPRO_ENV: SECRETISH }),
    hosted(stagingCfg, SECRETISH, SECRETISH), hosted(stagingCfg, "preview", SECRETISH),
    local({ ...stagingCfg, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: `https://buy.stripe.com/${SECRETISH}/x` }),
  ];
  for (const m of malformed) {
    try { assertStartupSafety(m); assert.fail("expected refusal"); } catch (e) {
      assert.ok(e instanceof GuardRefusal);
      assert.ok(!e.message.includes(SECRETISH), e.message);
      assert.ok(/[A-Z_]{4,}|deployment|environment|Supabase/.test(e.message), "names the subject");
    }
  }
  assert.ok(!readFileSync("lib/env/guards.ts", "utf8").includes("JSON.stringify"), "no value-echoing stringify in guards");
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
  // swapped mapping: vars swapped, URL = actual production DB, correct expected ref
  const swapped = { DEALSPRO_STAGING_SUPABASE_REF: P, DEALSPRO_PRODUCTION_SUPABASE_REF: S };
  no(() => run("staging", `https://${P}.supabase.co`, { ...swapped, DEALSPRO_EXPECTED_SUPABASE_REF: S }), "swapped mapping (staging)");
  no(() => run("production", `https://${S}.supabase.co`, { ...swapped, DEALSPRO_EXPECTED_SUPABASE_REF: P }), "swapped mapping (production)");
  const swappedEnv = { ...stagingCfg, ...swapped, ...LOCAL, NEXT_PUBLIC_SUPABASE_URL: `https://${P}.supabase.co`, DEALSPRO_EXPECTED_SUPABASE_REF: S };
  refused(swappedEnv, "swapped mapping refused at startup");
  // expected ref: optional if absent, must match if set
  assert.equal(run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: S }), S);
  assert.equal(run("production", `https://${P}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: P }), P);
  assert.equal(assertStartupSafety({ ...stagingCfg, ...HOSTED, VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "preview" }).environment, "staging", "hosted missing expected ref starts");
  no(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: P }), "expected mismatch");
  no(() => run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: "Bad Ref" }), "expected malformed");
  no(() => run("staging", "http://localhost:54321", { DEALSPRO_EXPECTED_SUPABASE_REF: P }), "local expected mismatch");
  // refusals never echo values
  for (const f of [
    () => run("staging", `https://${SECRETISH}.supabase.co`), () => run("staging", `https://${SECRETISH}.example.com`),
    () => run("staging", `https://${S}.supabase.co`, { DEALSPRO_STAGING_SUPABASE_REF: SECRETISH }),
    () => run("staging", `https://${S}.supabase.co`, { DEALSPRO_EXPECTED_SUPABASE_REF: SECRETISH }),
    () => run("staging", `https://${P}.supabase.co`),
  ]) assert.throws(f, (e: unknown) => e instanceof GuardRefusal && !e.message.includes(SECRETISH) && !e.message.includes(P));
  assert.equal(run("staging", "http://localhost:54321"), "local:localhost");
  no(() => run("staging", "http://localhost:54321", { DEALSPRO_STAGING_SUPABASE_REF: undefined }), "local needs both refs");
});

test("[#237 RD-07] /api/version is secret-free, never throws, and never reports unsafe config as healthy", async () => {
  const saved = { ...process.env };
  const reset = () => { for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]; Object.assign(process.env, saved); };
  const setup = (cfg: Record<string, string | undefined>) => {
    for (const k of Object.keys(process.env)) if (/^(VERCEL|NOW_REGION|DEALSPRO|NEXT_PUBLIC_|STRIPE)/.test(k)) delete process.env[k];
    for (const [k, v] of Object.entries(cfg)) if (v !== undefined) (process.env as Record<string, string>)[k] = v;
  };
  const SHA = "a".repeat(40);
  const preview = { NODE_ENV: "production", VERCEL: "1", VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "preview", VERCEL_GIT_COMMIT_SHA: SHA };
  const production = { ...preview, VERCEL_ENV: "production", VERCEL_TARGET_ENV: "production" };
  try {
    setup({ ...stagingCfg, ...preview });
    const good = await GET().json();
    assert.deepEqual(Object.keys(good).sort(), ["commit", "environment", "messaging", "paymentMode", "supabaseRef"]);
    assert.deepEqual(good, { commit: SHA, environment: "staging", supabaseRef: "stagingprojectref", paymentMode: "test", messaging: "off" });
    const text = JSON.stringify(good);
    for (const secret of [key("test"), "buy.stripe.com", "supabase.co", "http"]) assert.ok(!text.includes(secret), secret);
    // unsafe configs: never throws, never green-compatible, never echoes
    const unsafe: [string, Record<string, string | undefined>, (b: any) => boolean][] = [
      ["staging config on production deployment", { ...stagingCfg, ...production }, (b) => b.environment === null && b.supabaseRef === null && b.paymentMode === "invalid"],
      ["production config on preview deployment", { ...prodCfg, ...preview }, (b) => b.environment === null && b.supabaseRef === null && b.paymentMode === "invalid"],
      ["missing hosted identity", { ...stagingCfg, NODE_ENV: "production", VERCEL: "1" }, (b) => b.environment === null && b.supabaseRef === null && b.paymentMode === "invalid"],
      ["no local boundary", { ...stagingCfg, NODE_ENV: "production" }, (b) => b.environment === null && b.supabaseRef === null],
      ["public marker mismatch", { ...stagingCfg, ...preview, NEXT_PUBLIC_DEALSPRO_ENV: "production" }, (b) => b.environment === null && b.supabaseRef === null],
      ["stripe key mode mismatch", { ...stagingCfg, ...preview, STRIPE_SECRET_KEY: key("live") }, (b) => b.paymentMode === "invalid"],
      ["swapped refs", { ...stagingCfg, ...preview, DEALSPRO_STAGING_SUPABASE_REF: "prodprojectrefxx", DEALSPRO_PRODUCTION_SUPABASE_REF: "stagingprojectref", NEXT_PUBLIC_SUPABASE_URL: "https://prodprojectrefxx.supabase.co", DEALSPRO_EXPECTED_SUPABASE_REF: "stagingprojectref" }, (b) => b.supabaseRef === null],
      ["expected ref mismatch", { ...stagingCfg, ...preview, DEALSPRO_EXPECTED_SUPABASE_REF: "prodprojectrefxx" }, (b) => b.supabaseRef === null],
      ["malformed everything", { DEALSPRO_ENV: SECRETISH, NEXT_PUBLIC_SUPABASE_URL: `https://${SECRETISH}.example.com`, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: `https://evil.example/${SECRETISH}`, ...preview },
        (b) => b.environment === null && b.supabaseRef === null && b.paymentMode === "invalid" && b.messaging === "off"],
    ];
    for (const [name, cfg, ok] of unsafe) {
      setup(cfg);
      const body = await GET().json();
      assert.ok(ok(body), `${name}: ${JSON.stringify(body)}`);
      const t = JSON.stringify(body);
      for (const leak of [SECRETISH, "evil.example", "supabase.co", key("live")]) assert.ok(!t.includes(leak), `${name} leaked`);
    }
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
    ["production local:localhost", { ...GOOD, supabaseRef: "local:localhost" }],
    ["production local:127.0.0.1", { ...GOOD, supabaseRef: "local:127.0.0.1" }],
    ["production unknown", { ...GOOD, supabaseRef: "unknown" }],
    ["production whitespace", { ...GOOD, supabaseRef: " prodprojectrefxx " }],
    ["production arbitrary URL", { ...GOOD, supabaseRef: "https://prodprojectrefxx.supabase.co" }],
    ["production uppercase", { ...GOOD, supabaseRef: "PRODPROJECTREFXX" }],
    ["production empty", { ...GOOD, supabaseRef: "" }],
    ["staging local:other", { ...GOOD, environment: "staging", paymentMode: "test", supabaseRef: "local:evil.com" }],
    ["staging local:*", { ...GOOD, environment: "staging", paymentMode: "test", supabaseRef: "local:" }],
    ["staging whitespace local", { ...GOOD, environment: "staging", paymentMode: "test", supabaseRef: " local:localhost" }],
    ["staging unknown", { ...GOOD, environment: "staging", paymentMode: "test", supabaseRef: "unknown" }],
  ];
  for (const [name, body, extra] of red) assert.equal((await smoke(body, extra)).ok, false, name);
  assert.equal((await smoke(GOOD)).ok, true);
  assert.equal((await smoke(GOOD, { expectedEnvironment: "production", expectedSupabaseRef: "prodprojectrefxx" })).ok, true);
  assert.equal((await smoke({ ...GOOD, paymentMode: "none" })).ok, true);
  const stg = { ...GOOD, environment: "staging", supabaseRef: "stagingprojectref", paymentMode: "test" };
  assert.equal((await smoke(stg, { expectedEnvironment: "staging" })).ok, true);
  for (const id of ["local:localhost", "local:127.0.0.1"])
    assert.equal((await smoke({ ...stg, supabaseRef: id }, { expectedEnvironment: "staging" })).ok, true, id);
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
  const st = readFileSync(".github/workflows/staging-smoke.yml", "utf8");
  assert.match(st, /EXPECTED_ENVIRONMENT: staging/);
  assert.match(st, /EXPECTED_SUPABASE_REF: \$\{\{ vars\.EXPECTED_STAGING_SUPABASE_REF \}\}/);
  assert.match(st, /-n "\$EXPECTED_SUPABASE_REF"/);
  assert.match(p, /EXPECTED_SUPABASE_REF: \$\{\{ vars\.EXPECTED_STAGING_SUPABASE_REF \}\}/);
  assert.match(verifyBlock, /EXPECTED_SUPABASE_REF: \$\{\{ vars\.EXPECTED_PRODUCTION_SUPABASE_REF \}\}/);
  assert.match(verifyBlock, /-n "\$EXPECTED_SUPABASE_REF"/);
  assert.match(p.slice(p.indexOf("Smoke gate"), promote), /-n "\$EXPECTED_SUPABASE_REF"/);
});

test("[#237 RD-10] DEPLOY.md states current truth, config matrix, identity mapping, rollback, kill switch and the Drop-window rule", () => {
  const d = readFileSync("docs/DEPLOY.md", "utf8");
  // permitted identity table matches code exactly
  for (const row of ["`production` / `production`", "`preview` / `preview`", "`development` / `development`"]) assert.ok(d.includes(row), row);
  assert.ok(!d.includes("| `preview` / `staging`"), "no custom-environment row");
  for (const s of [
    "hellodrop-studio", "www.hellodrop.ai", "studio.hellodrop.ai", "staging.hellodrop.ai",
    "NEXT_PUBLIC_DEALSPRO_ENV", "NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL", "VERCEL_ENV", "VERCEL_TARGET_ENV",
    "Deployment identity", "Rollback", "Payment-link kill switch", "EXPECTED_ENVIRONMENT", "six secrets",
    "No production promotion during a live Drop window.",
    "DEALSPRO_EXPECTED_SUPABASE_REF", "EXPECTED_STAGING_SUPABASE_REF", "EXPECTED_PRODUCTION_SUPABASE_REF",
    "Explicit local boundary", "Automatically expose System Environment Variables", "NOT checkout-ready",
    "cannot detect it",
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
  for (const name of ["live Stripe key in staging", "missing DEALSPRO_ENV", "missing opposite Supabase ref", "missing own-environment Supabase ref", "missing hosted Vercel identity", "swapped Supabase ref mapping", "a correct staging configuration"]) {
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
