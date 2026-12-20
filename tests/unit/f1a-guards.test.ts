import test from "node:test";
import assert from "node:assert/strict";
import { readLaunchSettings } from "../../lib/env/launch-settings";
import { legacyClaimHref } from "../../lib/release/legacy-claim";
import { GET } from "../../app/api/legacy-claim/route";
import {
  assertTransactionalSmsAllowed, assertAuthSmsAllowed, assertMarketingSmsAllowed,
  assertStripeKeyMode, assertPublishAuthorized, assertSmsAllowed, GuardRefusal,
} from "../../lib/env/guards";

const PAY = "https://pay.example.invalid/b/abc";
const REF = "client_reference_id=hellodrop-site";
const payment = { NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: PAY };

test("[#295 RD-01] [#301 RD-03] payment URL configured but off never produces a checkout href", () => {
  assert.equal(legacyClaimHref({ ...payment, LIVE_PAYMENTS: "off" }), null);
});

test("[#295 RD-02] [#301 RD-03] owner_only cannot disclose the legacy checkout href", () => {
  assert.equal(legacyClaimHref({ ...payment, LIVE_PAYMENTS: "owner_only" }), null);
});

test("[#295 RD-03] [#301 RD-03] explicit on validates URL and retains raw parameters with one attribution", () => {
  assert.equal(legacyClaimHref({ ...payment, LIVE_PAYMENTS: "on" }), PAY + "?" + REF);
  const raw = PAY + "?a=%2f&client_reference_id=wrong&client%5Freference%5Fid=x&b=1#frag";
  const href = legacyClaimHref({ NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: raw, LIVE_PAYMENTS: "on" });
  assert.equal(href, PAY + "?a=%2f&b=1&" + REF + "#frag");
  assert.deepEqual(new URL(href!).searchParams.getAll("client_reference_id"), ["hellodrop-site"]);
  for (const url of ["https://", "http://pay.example.invalid", "https://u:p@pay.example.invalid", "javascript:alert(1)", "https://a b", ""]) {
    assert.equal(legacyClaimHref({ NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: url, LIVE_PAYMENTS: "on" }), null, url);
  }
});

test("[#295 RD-04] [#301 RD-03] on or invalid pause blocks every live-payments mode", () => {
  for (const mode of ["off", "owner_only", "on"]) {
    for (const pause of ["on", "true", "OFF", ""]) {
      assert.equal(legacyClaimHref({ ...payment, LIVE_PAYMENTS: mode, CLAIMS_PAUSED: pause }), null);
    }
  }
  assert.equal(legacyClaimHref({ ...payment, LIVE_PAYMENTS: "on", CLAIMS_PAUSED: "off" }), PAY + "?" + REF);
});

test("[#295 RD-05] [#301 RD-03] missing or invalid launch settings fail closed", () => {
  for (const mode of [undefined, "", "ON", "true", "owner-only", " on ", "yes"]) {
    const env = { ...payment, LIVE_PAYMENTS: mode };
    assert.equal(readLaunchSettings(env).livePayments, "off");
    assert.equal(legacyClaimHref(env), null);
  }
  assert.deepEqual(readLaunchSettings({}), { livePayments: "off", claimsPaused: false });
});

test("[#295 RD-01] [#301 RD-03] server route reads environment at request time, never caches blocked or enabled hrefs", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-13T15:00:00Z"));
  const keys = ["LIVE_PAYMENTS", "CLAIMS_PAUSED", "NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL"] as const;
  const old = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  try {
    process.env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL = PAY;
    process.env.CLAIMS_PAUSED = "off";
    for (const mode of ["off", "owner_only", "on", "bad"]) {
      process.env.LIVE_PAYMENTS = mode;
      const response = GET();
      assert.equal(response.status, 200);
      assert.match(response.headers.get("cache-control") ?? "", /no-store/);
      assert.deepEqual(await response.json(), { href: mode === "on" ? PAY + "?" + REF : null });
    }
    process.env.LIVE_PAYMENTS = "on";
    process.env.CLAIMS_PAUSED = "on";
    assert.deepEqual(await GET().json(), { href: null });
  } finally {
    for (const key of keys) {
      if (old[key] === undefined) delete process.env[key];
      else process.env[key] = old[key];
    }
  }
});

const recipient = "+12025550123";
const other = "+12025550124";
const staging = {
  HELLODROP_ENV: "staging", HELLODROP_ALLOW_SMS: "true",
  HELLODROP_ALLOW_TRANSACTIONAL_SMS: "true", HELLODROP_ALLOW_AUTH_SMS: "true",
  HELLODROP_ALLOW_MARKETING_SMS: "true", HELLODROP_SMS_ALLOWLIST: recipient,
  DROPLIST_ENABLED: "on", LIVE_PAYMENTS: "off",
};
const production = { ...staging, HELLODROP_ENV: "production" };

test("[#295 RD-06] [#301 RD-03] every production purpose stays blocked even with otherwise permissive settings", () => {
  assert.throws(() => assertTransactionalSmsAllowed(recipient, production), GuardRefusal);
  assert.throws(() => assertTransactionalSmsAllowed(recipient, { ...production, LIVE_PAYMENTS: "on" }), GuardRefusal);
  assert.throws(() => assertAuthSmsAllowed(recipient, production), GuardRefusal);
  assert.throws(() => assertMarketingSmsAllowed(recipient, true, production), GuardRefusal);
  assert.throws(() => assertMarketingSmsAllowed(recipient, false, production), GuardRefusal);
  assert.throws(() => assertMarketingSmsAllowed(recipient, true, { ...production, DROPLIST_ENABLED: "off" }), GuardRefusal);
});

test("[#295 RD-06] [#301 RD-03] staging exact recipient and independent flags are required for each purpose", () => {
  const checks = [
    { run: (r: string, e: typeof staging) => assertTransactionalSmsAllowed(r, e), flag: "HELLODROP_ALLOW_TRANSACTIONAL_SMS" },
    { run: (r: string, e: typeof staging) => assertAuthSmsAllowed(r, e), flag: "HELLODROP_ALLOW_AUTH_SMS" },
    { run: (r: string, e: typeof staging) => assertMarketingSmsAllowed(r, true, e), flag: "HELLODROP_ALLOW_MARKETING_SMS" },
  ] as const;
  for (const { run, flag } of checks) {
    assert.doesNotThrow(() => run(recipient, staging));
    assert.throws(() => run(other, staging), GuardRefusal);
    assert.throws(() => run(recipient, { ...staging, [flag]: "false" }), GuardRefusal);
    assert.throws(() => run(recipient, { ...staging, HELLODROP_ALLOW_SMS: "false" }), GuardRefusal);
    assert.throws(() => run(recipient, { ...staging, HELLODROP_SMS_ALLOWLIST: "" }), GuardRefusal);
    assert.throws(() => run(recipient, { ...staging, HELLODROP_SMS_ALLOWLIST: recipient + ",*" }), GuardRefusal);
  }
  for (const consent of [false, "true", undefined, 1]) assert.throws(() => assertMarketingSmsAllowed(recipient, consent, staging), GuardRefusal);
  assert.throws(() => assertMarketingSmsAllowed(recipient, true, { ...staging, DROPLIST_ENABLED: "off" }), GuardRefusal);
});

test("[#295 RD-07] [#301 RD-03] prior Stripe, publication and master SMS safeguards remain fail-closed", () => {
  assert.throws(() => assertStripeKeyMode({ HELLODROP_ENV: "staging", STRIPE_SECRET_KEY: "sk_live_abc" }), GuardRefusal);
  assert.throws(() => assertPublishAuthorized({ restaurantConfirmedOfferVersionId: null, operatorAuthorizedBy: "owner" }), GuardRefusal);
  assert.throws(() => assertSmsAllowed(production), GuardRefusal);
  assert.throws(() => assertSmsAllowed({ ...staging, DEALSPRO_ALLOW_SMS: "false" }), GuardRefusal);
});

test("[#295 RD-01] [#301 RD-03] shared card/sticky claim control renders disabled button, never an anchor, when off", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { ClaimAction } = await import("../../app/claim-action");
  const href = legacyClaimHref({ ...payment, LIVE_PAYMENTS: "off" });
  const html = renderToStaticMarkup(createElement(ClaimAction, { href, price: "$25" }));
  assert.match(html, /<button[^>]*class="hd-action hd-soon"[^>]*disabled[^>]*>Back soon<\/button>/);
  assert.doesNotMatch(html, /<a|pay\.example\.invalid|client_reference_id/);
});
