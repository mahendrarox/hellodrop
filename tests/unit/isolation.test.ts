import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
const { renderToStaticMarkup } = require("react-dom/server") as { renderToStaticMarkup: (element: import("react").ReactElement) => string };
import { Release } from "../../app/release";
import { checkoutMarker } from "../../lib/env/payment-link";
import { assertStartupSafety, assertSupabaseSeparation, GuardRefusal } from "../../lib/env/guards";
import { GET } from "../../app/api/version/route";
import { runSmoke } from "../../lib/release/smoke";

const base = "https://buy.stripe.com/";
const sandbox = base + "test_fixture123";
const live = base + "fixture123";
const render = (marker?: string, url?: string) =>
  renderToStaticMarkup(createElement(Release, { marker, url, now: 1, mobile: true }));
function closed(marker?: string, url?: string) {
  const html = render(marker, url);
  assert.equal(html.match(/disabled="">Opening soon/g)?.length, 2);
  assert.doesNotMatch(html, /<a\b/);
}
function enabled(marker: string, url: string) {
  const html = render(marker, url + "?utm_source=demo");
  assert.equal(html.split('href="' + url + '?utm_source=demo&amp;client_reference_id=hellodrop-site"').length, 3);
}

test("[#208 RD-01] staging card and sticky action permit test only", () => {
  enabled("staging", sandbox);
  closed("staging", live);
  closed(checkoutMarker("production", "staging.hellodrop.ai"), live);
  closed(checkoutMarker("production", "preview.vercel.app"), live);
});
test("[#208 RD-02] production card and sticky action permit live only", () => {
  assert.equal(checkoutMarker("production", "www.hellodrop.ai"), "production");
  enabled("production", live);
  closed("production", sandbox);
  closed(checkoutMarker("staging", "www.hellodrop.ai"), sandbox);
});
test("[#208 RD-03] reject unapproved hosts, credentials and malformed paths", () => {
  for (const marker of ["production", "staging"]) {
    const id = marker === "production" ? "fixture" : "test_fixture";
    for (const origin of ["https://example.invalid", "https://checkout.stripe.com",
      "https://sub.buy.stripe.com", "https://buy.stripe.com.invalid", "http://buy.stripe.com",
      "https://user@buy.stripe.com", "https://buy.stripe.com:443"])
      closed(marker, origin + "/" + id);
    for (const path of ["", "test_", "a/../"+id, id+"/x", id+"#x", id+"?client_reference_id=other"])
      closed(marker, base + path);
  }
});
test("[#208 RD-04] missing or inexact public config disables checkout", () => {
  closed("production");
  closed("staging");
  for (const marker of [undefined, "", "Production", "preview", "staging "])
    for (const url of [live, sandbox]) closed(marker, url);
});

const config = (target: "staging" | "production") => ({
  DEALSPRO_ENV: target, NEXT_PUBLIC_DEALSPRO_ENV: target,
  STRIPE_SECRET_KEY: "sk_" + (target === "staging" ? "test" : "live") + "_fixture",
  NEXT_PUBLIC_SUPABASE_URL: "https://" + target + "project.supabase.co",
  DEALSPRO_STAGING_SUPABASE_REF: "stagingproject",
  DEALSPRO_PRODUCTION_SUPABASE_REF: "productionproject",
});
test("[#208 RD-05] server refuses mismatched and invalid checkout configuration", () => {
  for (const target of ["staging","production"] as const) {
    const env = config(target);
    const good = target === "staging" ? sandbox : live;
    assert.doesNotThrow(() => assertStartupSafety(env));
    assert.doesNotThrow(() => assertStartupSafety({...env, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: good}));
    for (const bad of [good === live ? sandbox : live, "https://example.invalid/abc"])
      assert.throws(() => assertStartupSafety({...env, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: bad}), GuardRefusal);
    assert.throws(() => assertStartupSafety({...env, NEXT_PUBLIC_DEALSPRO_ENV: target === "staging" ? "production" : "staging"}), GuardRefusal);
    assert.throws(() => assertStartupSafety({...env, NEXT_PUBLIC_DEALSPRO_ENV: undefined, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: good}), GuardRefusal);
  }
});
test("[#208 RD-06] exact own database, both pins required, local staging only", () => {
  for (const target of ["staging","production"] as const) {
    const env = config(target);
    assert.equal(assertSupabaseSeparation(env), target+"project");
    const other = config(target === "staging" ? "production" : "staging");
    for (const url of [other.NEXT_PUBLIC_SUPABASE_URL,"https://unknownproject.supabase.co",env.NEXT_PUBLIC_SUPABASE_URL+".invalid"])
      assert.throws(() => assertSupabaseSeparation({...env, NEXT_PUBLIC_SUPABASE_URL: url}), GuardRefusal);
    const local = {...env, NEXT_PUBLIC_SUPABASE_URL:"http://localhost:54321"};
    if (target === "production") assert.throws(() => assertSupabaseSeparation(local), GuardRefusal);
    else assert.equal(assertSupabaseSeparation(local),"local:localhost");
    for (const input of [env,local]) for (const field of ["DEALSPRO_STAGING_SUPABASE_REF","DEALSPRO_PRODUCTION_SUPABASE_REF"])
      for (const value of [undefined,"bad",target+"project"])
        if (value !== input[field as keyof typeof input])
          assert.throws(() => assertSupabaseSeparation({...input,[field]:value}),GuardRefusal);
  }
});

const commit = "a".repeat(40);
const status = {commit, environment:"staging", supabaseRef:"stagingproject", paymentMode:"test", messaging:"off"};
test("[#208 RD-07] version only reports sanitized diagnostics, even on bad config", async () => {
  const stub = {...config("staging"), VERCEL_GIT_COMMIT_SHA:commit, NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL:sandbox};
  const old = Object.fromEntries(Object.keys(stub).map(k => [k, process.env[k]]));
  try {
    Object.assign(process.env, stub);
    assert.deepEqual(await GET().json(),status);
    process.env.NEXT_PUBLIC_SUPABASE_URL = "invalid";
    process.env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL = live;
    assert.deepEqual(await GET().json(),{...status,supabaseRef:null,paymentMode:"invalid"});
    process.env.DEALSPRO_ENV = "invalid";
    assert.deepEqual(await GET().json(),{...status,environment:null,supabaseRef:null,paymentMode:"invalid"});
  } finally {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
});
test("[#208 RD-08] smoke checks target, database, checkout and messaging", async () => {
  for (const target of ["staging","production"]) {
    const good = {...status,environment:target,supabaseRef:target+"project",paymentMode:target==="production"?"live":"test"};
    const check = async (change:object) => (await runSmoke({baseUrl:"https://example.invalid",expectedCommit:commit,
      expectedEnvironment:target,expectedSupabaseRef:good.supabaseRef,
      fetch:async()=>({ok:true,status:200,json:async()=>({...good,...change})})})).ok;
    assert.equal(await check({}),true);
    assert.equal(await check({paymentMode:"off"}),true);
    for (const change of [{environment:"wrong"},{paymentMode:"invalid"},{paymentMode:target==="production"?"test":"live"},{supabaseRef:"unknownproject"}])
      assert.equal(await check(change),false);
    if (target==="production") assert.equal(await check({messaging:"live"}),false);
  }
});
