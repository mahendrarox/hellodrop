/**
 * Fix 3 — the guards must actually run at server startup.
 *
 * Tests `register()` itself, the function Next.js calls, rather than
 * re-testing assertStartupSafety in isolation: the defect was that
 * nothing invoked it, so a test that skipped the wiring would have
 * passed while the server booted unguarded.
 */
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "../../instrumentation.ts";
import { assertStartupSafety, assertStripeKeyMode, GuardRefusal } from "../../lib/env/guards.ts";
import { legacyClaimHref } from "../../lib/release/legacy-claim.ts";

const SAFE = {
  DEALSPRO_ENV: "staging",
  STRIPE_SECRET_KEY: "sk_test_abc",
  NEXT_PUBLIC_SUPABASE_URL: "https://stagingprojectref.supabase.co",
  DEALSPRO_PRODUCTION_SUPABASE_REF: "prodprojectrefxx",
};

const saved = { ...process.env };
function setEnv(vars: Record<string, string | undefined>) {
  delete process.env.LIVE_PAYMENTS;
  for (const k of Object.keys(SAFE)) delete process.env[k];
  for (const prefix of ["DEALSPRO_", "HELLODROP_"]) {
    for (const suffix of ["ENV", "ALLOW_SMS", "STAGING_SUPABASE_REF", "PRODUCTION_SUPABASE_REF"]) delete process.env[prefix + suffix];
  }
  for (const [k, v] of Object.entries(vars)) if (v !== undefined) process.env[k] = v;
}
afterEach(() => {
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
});

describe("startup wiring", () => {
  test("[#290 RD-03] canonical HelloDrop configuration boots through register", () => {
    setEnv({HELLODROP_ENV:"staging", HELLODROP_PRODUCTION_SUPABASE_REF:"prodprojectrefxx", STRIPE_SECRET_KEY:"sk_test_abc", NEXT_PUBLIC_SUPABASE_URL:"https://stagingprojectref.supabase.co"});
    assert.doesNotThrow(() => register());
  });
  test("[#290 RD-03] conflicting alias stops actual startup", () => {
    setEnv({...SAFE, HELLODROP_ENV:"production"});
    assert.throws(() => register(), GuardRefusal);
  });
  test("a safe staging configuration boots", () => {
    setEnv(SAFE);
    assert.doesNotThrow(() => register());
  });

  test("a LIVE Stripe key in staging stops the boot", () => {
    setEnv({ ...SAFE, STRIPE_SECRET_KEY: "sk_live_abc" });
    assert.throws(() => register(), (e: unknown) => e instanceof GuardRefusal);
  });

  test("a missing environment stops the boot", () => {
    setEnv({ ...SAFE, DEALSPRO_ENV: undefined });
    assert.throws(() => register(), (e: unknown) => e instanceof GuardRefusal);
  });

  test("a missing opposite Supabase ref stops the boot", () => {
    setEnv({ ...SAFE, DEALSPRO_PRODUCTION_SUPABASE_REF: undefined });
    assert.throws(() => register(), (e: unknown) => e instanceof GuardRefusal);
  });

  test("[#327 RD-01] O-13 T-70 staging without Stripe boots with payments off or unset and exposes no checkout", () => {
    for (const mode of ["off", undefined]) {
      setEnv({ ...SAFE, STRIPE_SECRET_KEY: undefined, LIVE_PAYMENTS: mode,
        NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "https://pay.example.invalid/test" });
      assert.doesNotThrow(() => register());
      assert.equal(legacyClaimHref(process.env), null);
      assert.throws(() => assertStripeKeyMode(process.env), /\[stripe\]/);
    }
  });

  test("[#327 RD-02] O-13 T-70 payment modes still require a test secret in staging", () => {
    for (const mode of ["owner_only", "on"]) {
      setEnv({ ...SAFE, STRIPE_SECRET_KEY: undefined, LIVE_PAYMENTS: mode });
      assert.throws(() => register(), /\[stripe\]/);
      setEnv({ ...SAFE, LIVE_PAYMENTS: mode });
      assert.doesNotThrow(() => register());
    }
    for (const key of ["sk_live_rejected", "pk_test_rejected", ""]) {
      setEnv({ ...SAFE, STRIPE_SECRET_KEY: key, LIVE_PAYMENTS: "off" });
      assert.throws(() => register(), /\[stripe\]/);
    }
    setEnv({ ...SAFE, STRIPE_SECRET_KEY: undefined, LIVE_PAYMENTS: "OFF" });
    assert.throws(() => register(), /\[stripe\]/);
  });

  test("[#327 RD-02] O-13 T-70 production still requires a live-mode key even with payments off", () => {
    for (const mode of [undefined, "off", "owner_only", "on"]) {
      for (const key of [undefined, SAFE.STRIPE_SECRET_KEY]) {
        setEnv({ HELLODROP_ENV: "production", LIVE_PAYMENTS: mode, STRIPE_SECRET_KEY: key,
          HELLODROP_STAGING_SUPABASE_REF: "stagingprojectref", NEXT_PUBLIC_SUPABASE_URL: "https://prodprojectrefxx.supabase.co" });
        assert.throws(() => register(), /\[stripe\]/);
      }
    }
  });

  test("[#327 RD-03] O-13 T-70 staging without Stripe still validates environment and Supabase, SMS defaults off", () => {
    const env = { HELLODROP_ENV: "staging", HELLODROP_PRODUCTION_SUPABASE_REF: "prodprojectrefxx",
      NEXT_PUBLIC_SUPABASE_URL: SAFE.NEXT_PUBLIC_SUPABASE_URL };
    assert.deepEqual(assertStartupSafety(env), { environment: "staging", supabaseRef: "stagingprojectref", smsLive: false });
    assert.throws(() => assertStartupSafety({ ...env, DEALSPRO_ENV: "production" }), /\[env\]/);
    assert.throws(() => assertStartupSafety({ ...env, HELLODROP_ENV: undefined }), /\[env\]/);
    assert.throws(() => assertStartupSafety({ ...env, HELLODROP_PRODUCTION_SUPABASE_REF: undefined }), /\[supabase\]/);
    assert.throws(() => assertStartupSafety({ ...env, NEXT_PUBLIC_SUPABASE_URL: "https://prodprojectrefxx.supabase.co" }), /\[supabase\]/);
  });

  // Structural: the wiring must stay wired. If someone removes the call,
  // every behavioural test above would still pass against a direct
  // import, so assert the file actually invokes the guard.
  test("instrumentation.ts invokes assertStartupSafety", () => {
    const src = readFileSync(new URL("../../instrumentation.ts", import.meta.url), "utf8");
    assert.match(src, /assertStartupSafety\(process\.env\)/);
    assert.match(src, /export function register\(/);
  });

  test("the startup log leaks no secret", () => {
    const src = readFileSync(new URL("../../instrumentation.ts", import.meta.url), "utf8");
    assert.doesNotMatch(src, /STRIPE_SECRET_KEY|SUPABASE_URL|AUTH_TOKEN/);
  });
});

test("[#361 RD-01] N-13 O-13 keyless preview never authorizes a test clock or payment", () => {
  const staging = {
    HELLODROP_ENV: "staging", HELLODROP_PRODUCTION_SUPABASE_REF: "prodprojectrefxx",
    NEXT_PUBLIC_SUPABASE_URL: SAFE.NEXT_PUBLIC_SUPABASE_URL,
    LIVE_PAYMENTS: "off", NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL: "https://pay.example.invalid/sample",
  };
  setEnv(staging);
  assert.doesNotThrow(() => register());
  assert.equal(legacyClaimHref(process.env), null);
  for (const mode of ["owner_only", "on", "OFF", ""]) {
    setEnv({ ...staging, LIVE_PAYMENTS: mode });
    assert.throws(() => register(), /\[stripe\] REFUSED/);
  }
  setEnv({ ...staging, HELLODROP_E2E_CLOCK: "managed-loopback", HELLODROP_E2E_NOW: "2026-12-13T15:00:00.000Z" });
  assert.throws(() => register(), /Unsafe or invalid E2E clock/);
});
