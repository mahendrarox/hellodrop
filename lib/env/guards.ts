/**
 * Day-one safety guards. Fail-closed by construction.
 *
 * Every guard here refuses unless the safe condition is AFFIRMATIVELY
 * proven. Missing configuration never enables a payment. Under O-13,
 * staging may omit Stripe only while checkout is off.
 *
 * Traceability:
 *   staging/production separation  — spec §4, hard rule 12
 *   Stripe key mode               — hard rule 12, "no real money moves"
 *   SMS confined to staging        — hard rule 9 / §4 ("SMS mocked in staging")
 *   consent defaults to false      — hard rule 9 (opt-in, unchecked by default)
 *   nothing auto-publishes         — hard rule 1 (two human gates)
 */

import { readLaunchSettings } from "./launch-settings";

export type DealsProEnv = "staging" | "production";

/**
 * A plain environment-shaped record. Deliberately NOT NodeJS.ProcessEnv:
 * these guards only read string values, and depending on the fuller type
 * would force every caller — tests included — to fabricate unrelated
 * fields such as NODE_ENV just to satisfy the compiler.
 */
export type EnvLike = Record<string, string | undefined>;

export class GuardRefusal extends Error {
  readonly guard: string;
  constructor(guard: string, message: string) {
    super(`[${guard}] REFUSED: ${message}`);
    this.name = "GuardRefusal";
    this.guard = guard;
  }
}

/** During the namespace migration, equal aliases are allowed; conflicting
 * values are never silently preferred. Empty strings are explicit values. */
const CONFIG_SUFFIXES = ["ENV", "ALLOW_SMS", "STAGING_SUPABASE_REF", "PRODUCTION_SUPABASE_REF"] as const;
type ConfigSuffix = typeof CONFIG_SUFFIXES[number];
function configValue(env: EnvLike, suffix: ConfigSuffix): string | undefined {
  const canonical = "HELLODROP_" + suffix;
  const legacy = "DEALSPRO_" + suffix;
  const next = env[canonical], old = env[legacy];
  if (next !== undefined && old !== undefined && next !== old) {
    throw new GuardRefusal("env", canonical + " conflicts with " + legacy);
  }
  return next ?? old;
}

/* ── Environment identity ─────────────────────────────────────────── */

/**
 * The environment must be stated explicitly. There is no default and no
 * inference from NODE_ENV: NODE_ENV is "production" for any built Next.js
 * app, staging included, so using it here would classify staging as
 * production and vice versa.
 */
export function resolveEnv(env: EnvLike = process.env): DealsProEnv {
  for (const suffix of CONFIG_SUFFIXES) configValue(env, suffix);
  const raw = configValue(env, "ENV");
  if (raw === "staging" || raw === "production") return raw;
  throw new GuardRefusal(
    "env",
    `HELLODROP_ENV (or legacy DEALSPRO_ENV) must be exactly "staging" or "production"; got ${JSON.stringify(raw)}`,
  );
}

/* ── Stripe key mode ──────────────────────────────────────────────── */

export function assertStripeKeyMode(env: EnvLike = process.env): DealsProEnv {
  const target = resolveEnv(env);
  const key = env.STRIPE_SECRET_KEY;
  if (!key) throw new GuardRefusal("stripe", "STRIPE_SECRET_KEY is not set");

  // Temporary Stripe CLI sandboxes issue restricted test credentials. These
  // are accepted only by the explicit, local-database Claim staging preview.
  const isolated = env.HELLODROP_FEED_HOLD==="stripe-test" && !env.VERCEL && !env.VERCEL_ENV &&
    env.NEXT_PUBLIC_SUPABASE_URL==="http://127.0.0.1" && env.HELLODROP_ALLOW_SMS==="false";
  const isTest = key.startsWith("sk_test_") || (isolated && /^rkcs_test_[a-zA-Z0-9_]+$/.test(key));
  const isLive = key.startsWith("sk_live_");
  if (!isTest && !isLive) {
    throw new GuardRefusal("stripe", "STRIPE_SECRET_KEY has an unsupported key type");
  }
  if (target === "staging" && isLive) {
    throw new GuardRefusal("stripe", "a LIVE Stripe key is present in staging — real money could move");
  }
  if (target === "production" && isTest) {
    throw new GuardRefusal("stripe", "a TEST Stripe key is present in production — payments would not settle");
  }
  return target;
}

/* ── SMS confinement ──────────────────────────────────────────────── */

/**
 * Legacy environment-level SMS configuration check. This is NOT recipient
 * or purpose authorization. Future senders must use the purpose-specific
 * checks below. Production remains unconditionally blocked in F1a.
 */
export function assertSmsAllowed(env: EnvLike = process.env): void {
  const target = resolveEnv(env);
  if (target !== "staging") {
    throw new GuardRefusal("sms", `SMS dispatch is confined to staging; environment is ${target}`);
  }
  if (configValue(env, "ALLOW_SMS") !== "true") {
    throw new GuardRefusal("sms", 'SMS requires HELLODROP_ALLOW_SMS="true"; staging alone is not enough');
  }
}

/** Legacy startup diagnostic: true only for staging with the master flag.
 * Never use this diagnostic to authorize an individual message. */
export function smsIsLive(env: EnvLike = process.env): boolean {
  try {
    assertSmsAllowed(env);
    return true;
  } catch {
    return false;
  }
}

/* ── Purpose-specific SMS authorization (v9 M-5–23) ──────────────── */

type SmsPurpose = "transactional" | "auth" | "marketing";
const SMS_FLAGS: Record<SmsPurpose, string> = {
  transactional: "HELLODROP_ALLOW_TRANSACTIONAL_SMS",
  auth: "HELLODROP_ALLOW_AUTH_SMS",
  marketing: "HELLODROP_ALLOW_MARKETING_SMS",
};
const E164 = /^\+[1-9][0-9]{7,14}$/;

function assertSmsPurpose(purpose: SmsPurpose, recipient: string, consent: unknown, env: EnvLike): void {
  const target = resolveEnv(env);
  if (purpose === "transactional" && target === "production" && readLaunchSettings(env).livePayments === "off") {
    throw new GuardRefusal("sms", "production transactional SMS requires payments enabled");
  }
  if (purpose === "marketing" && (env.DROPLIST_ENABLED !== "on" || !normalizeConsent(consent))) {
    throw new GuardRefusal("sms", "marketing requires DropList enabled and affirmative consent");
  }
  // Preserve the original master switch and absolute production refusal.
  // No Phase 2 sender or production unlock is introduced by these checks.
  assertSmsAllowed(env);
  if (env[SMS_FLAGS[purpose]] !== "true") {
    throw new GuardRefusal("sms", "message purpose is not explicitly enabled");
  }
  const list = env.HELLODROP_SMS_ALLOWLIST?.split(",").map((n) => n.trim()) ?? [];
  if (!E164.test(recipient) || list.length === 0 || list.some((n) => !E164.test(n)) || !list.includes(recipient)) {
    throw new GuardRefusal("sms", "staging recipient is not on a valid test-number allowlist");
  }
}

/** Guard checks only. This module contains no SMS sender. */
export function assertTransactionalSmsAllowed(recipient: string, env: EnvLike = process.env): void {
  assertSmsPurpose("transactional", recipient, undefined, env);
}

export function assertAuthSmsAllowed(recipient: string, env: EnvLike = process.env): void {
  assertSmsPurpose("auth", recipient, undefined, env);
}

export function assertMarketingSmsAllowed(recipient: string, consent: unknown, env: EnvLike = process.env): void {
  assertSmsPurpose("marketing", recipient, consent, env);
}

/* ── Consent ──────────────────────────────────────────────────────── */

/**
 * Marketing consent is false unless the customer affirmatively opted in.
 * Only boolean true counts: "true", 1 and "yes" are all refused, because
 * a truthy string is how an accidental opt-in gets recorded.
 */
export function normalizeConsent(value: unknown): boolean {
  return value === true;
}

export const DEFAULT_CONSENT = false;

/* ── Publishing ───────────────────────────────────────────────────── */

export type PublishAuthorization = {
  restaurantConfirmedOfferVersionId: string | null;
  operatorAuthorizedBy: string | null;
};

/**
 * Two human gates, both required, neither inferable. No argument to this
 * function can mean "publish automatically" — that is the point.
 */
export function assertPublishAuthorized(auth: PublishAuthorization): void {
  if (!auth.restaurantConfirmedOfferVersionId) {
    throw new GuardRefusal("publish", "the restaurant has not confirmed this exact offer version");
  }
  if (!auth.operatorAuthorizedBy) {
    throw new GuardRefusal("publish", "no operator authorized this publish; auto-publish does not exist");
  }
}

/* ── Supabase project separation ──────────────────────────────────── */

/** A Supabase project ref: the first label of <ref>.supabase.co. */
const PROJECT_REF_RE = /^[a-z0-9]{8,}$/;

/** Which variable names the opposite environment's project ref. */
function oppositeRefVar(target: DealsProEnv): ConfigSuffix {
  return target === "staging"
    ? "PRODUCTION_SUPABASE_REF"
    : "STAGING_SUPABASE_REF";
}

/**
 * Staging and production must be DIFFERENT Supabase projects, and both
 * must be known.
 *
 * FAIL-CLOSED. An earlier version compared the two refs only when the
 * opposite one happened to be configured:
 *
 *     if (other && other === ref) throw ...
 *
 * which meant a missing opposite ref SKIPPED the check and accepted
 * whatever the current environment pointed at — so staging could point
 * straight at production and pass, purely because nobody had set the
 * production ref. Absence of the comparison is not evidence of
 * separation. Both refs are now required, validated, and compared.
 *
 * Loopback targets are identified as local but are NOT exempt: the
 * opposite ref must still be configured, so a half-configured
 * environment is refused wherever it points.
 */
export function assertSupabaseSeparation(env: EnvLike = process.env): string {
  const target = resolveEnv(env);
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new GuardRefusal("supabase", "NEXT_PUBLIC_SUPABASE_URL is not set");

  // The opposite environment's project must be named, whatever this one
  // turns out to be. Checked before parsing, so a missing ref is refused
  // even for a loopback target.
  const opposite = oppositeRefVar(target);
  const otherVar = "HELLODROP_" + opposite;
  const other = configValue(env, opposite);
  if (!other) {
    throw new GuardRefusal(
      "supabase",
      `${otherVar} is not set — separation cannot be proven, so it is not assumed`,
    );
  }
  if (!PROJECT_REF_RE.test(other)) {
    throw new GuardRefusal(
      "supabase",
      `${otherVar} is not a valid Supabase project ref`,
    );
  }

  // A third project is different from the opposite project, but is still wrong.
  const own = target === "staging" ? "STAGING_SUPABASE_REF" : "PRODUCTION_SUPABASE_REF";
  const expected = configValue(env, own);
  const hosted = env.VERCEL === "1" || !!env.VERCEL_ENV;
  if ((hosted || expected !== undefined) && (!expected || !PROJECT_REF_RE.test(expected))) {
    throw new GuardRefusal("supabase", "HELLODROP_" + own + " must identify the deployment project");
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new GuardRefusal("supabase", "NEXT_PUBLIC_SUPABASE_URL is not a URL");
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== "/") {
    throw new GuardRefusal("supabase", "Supabase URL must be a project origin");
  }
  if (!hosted && expected === undefined && (host === "127.0.0.1" || host === "localhost")
      && (parsed.protocol === "http:" || parsed.protocol === "https:")) {
    return `local:${host}`;
  }
  if (parsed.protocol !== "https:" || parsed.port) {
    throw new GuardRefusal("supabase", "Hosted Supabase requires a standard HTTPS project origin");
  }

  const labels = host.split(".");
  const ref =
    labels.length >= 3 && labels.slice(1).join(".") === "supabase.co" ? labels[0] : null;

  if (!ref) {
    throw new GuardRefusal("supabase", "Unrecognized Supabase project host");
  }
  if (!PROJECT_REF_RE.test(ref)) {
    throw new GuardRefusal("supabase", "Invalid Supabase URL project ref");
  }
  if (other === ref) {
    throw new GuardRefusal(
      "supabase",
      `${target} points at project ${ref}, which is also the other environment's project`,
    );
  }
  if (expected !== undefined && expected !== ref) {
    throw new GuardRefusal("supabase", "Supabase URL does not match HELLODROP_" + own);
  }
  return ref;
}

/* ── Startup ──────────────────────────────────────────────────────── */

/** Run every guard that can be checked without I/O. Throws on the first refusal. */
export function assertStartupSafety(env: EnvLike = process.env): {
  environment: DealsProEnv;
  supabaseRef: string;
  smsLive: boolean;
} {
  const environment = resolveEnv(env);
  // O-13 / T-70: only an omitted secret is optional. Always validate a
  // supplied key, and don't let a misspelled launch mode waive validation.
  if (env.HELLODROP_LOCAL_REHEARSAL === "1" &&
      (env.VERCEL || env.VERCEL_ENV || env.VERCEL_URL || env.VERCEL_PROJECT_ID))
    throw new GuardRefusal("env", "Local rehearsal is forbidden on Vercel");
  const stagingWithoutStripe = environment === "staging"
    && env.STRIPE_SECRET_KEY === undefined
    && (env.LIVE_PAYMENTS ?? "off") === "off";
  if (!stagingWithoutStripe) assertStripeKeyMode(env);
  const supabaseRef = assertSupabaseSeparation(env);
  return { environment, supabaseRef, smsLive: smsIsLive(env) };
}
