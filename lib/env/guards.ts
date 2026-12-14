/**
 * Day-one safety guards. Fail-closed by construction.
 *
 * Every guard here refuses unless the safe condition is AFFIRMATIVELY
 * proven. Absence of configuration is refusal, never a default to
 * permissive. None of these may be relaxed without the spec case that
 * owns it changing first.
 *
 * Traceability:
 *   staging/production separation  — spec §4, hard rule 12
 *   Stripe key mode               — hard rule 12, "no real money moves"
 *   SMS confined to staging        — hard rule 9 / §4 ("SMS mocked in staging")
 *   consent defaults to false      — hard rule 9 (opt-in, unchecked by default)
 *   nothing auto-publishes         — hard rule 1 (two human gates)
 */

import { parsePaymentLink, requiredModeFor } from "./payment-link";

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

/* ── Environment identity ─────────────────────────────────────────── */

/**
 * The environment must be stated explicitly. There is no default and no
 * inference from NODE_ENV: NODE_ENV is "production" for any built Next.js
 * app, staging included, so using it here would classify staging as
 * production and vice versa.
 */
export function resolveEnv(env: EnvLike = process.env): DealsProEnv {
  const raw = env.DEALSPRO_ENV;
  if (raw === "staging" || raw === "production") return raw;
  throw new GuardRefusal(
    "env",
    `DEALSPRO_ENV must be exactly "staging" or "production"`,
  );
}

/* ── Stripe key mode ──────────────────────────────────────────────── */

export function assertStripeKeyMode(env: EnvLike = process.env): DealsProEnv {
  const target = resolveEnv(env);
  const key = env.STRIPE_SECRET_KEY;
  if (!key) throw new GuardRefusal("stripe", "STRIPE_SECRET_KEY is not set");

  const isTest = key.startsWith("sk_test_");
  const isLive = key.startsWith("sk_live_");
  if (!isTest && !isLive) {
    throw new GuardRefusal("stripe", "STRIPE_SECRET_KEY is neither sk_test_ nor sk_live_");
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
 * SMS may be dispatched only from staging, and only when explicitly
 * enabled. Production sending is NOT unlocked here: it is refused until
 * the case that owns production messaging is built and approved, so this
 * skeleton can never text a real customer.
 */
export function assertSmsAllowed(env: EnvLike = process.env): void {
  const target = resolveEnv(env);
  if (target !== "staging") {
    throw new GuardRefusal("sms", `SMS dispatch is confined to staging; environment is ${target}`);
  }
  if (env.DEALSPRO_ALLOW_SMS !== "true") {
    throw new GuardRefusal("sms", 'SMS requires DEALSPRO_ALLOW_SMS="true"; staging alone is not enough');
  }
}

/** True only when a real send is permitted. Callers mock otherwise. */
export function smsIsLive(env: EnvLike = process.env): boolean {
  try {
    assertSmsAllowed(env);
    return true;
  } catch {
    return false;
  }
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
export const PROJECT_REF_RE = /^[a-z0-9]{8,}$/;

/** The only local database identities the startup guard permits (staging/local only). */
export const LOCAL_DB_IDENTIFIERS = ["local:localhost", "local:127.0.0.1"] as const;

function refVar(target: DealsProEnv): string {
  return target === "staging" ? "DEALSPRO_STAGING_SUPABASE_REF" : "DEALSPRO_PRODUCTION_SUPABASE_REF";
}

/**
 * Exact-match Supabase separation. FAIL-CLOSED.
 *
 * BOTH project refs must be configured, valid and distinct. The project
 * the URL names must equal THIS environment's ref (staging -> staging
 * ref, production -> production ref); any other project — the opposite
 * one or an unknown third — is refused. Production may never use a
 * loopback URL. Staging may use loopback only with both refs proven.
 * Absence of a comparison is never evidence of separation.
 *
 * DEALSPRO_EXPECTED_SUPABASE_REF is OPTIONAL-if-set: absent, nothing is
 * refused on its account (it is same-channel config, so requiring it
 * adds little); present, it must be a valid ref equal to this
 * environment's own ref var AND to the URL's project. That binds the
 * database identity outside the staging/production mapping being
 * validated, so a consistently swapped mapping is refused. The
 * independent channel is the GitHub-variable smoke gate (docs/DEPLOY.md).
 *
 * Messages name the variable and the reason only — never a raw value.
 */
export function assertSupabaseSeparation(env: EnvLike = process.env): string {
  const target = resolveEnv(env);
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new GuardRefusal("supabase", "NEXT_PUBLIC_SUPABASE_URL is not set");

  const refs: Record<DealsProEnv, string> = { staging: "", production: "" };
  for (const e of ["staging", "production"] as const) {
    const name = refVar(e);
    const v = env[name];
    if (!v) {
      throw new GuardRefusal("supabase", `${name} is not set — separation cannot be proven, so it is not assumed`);
    }
    if (!PROJECT_REF_RE.test(v)) {
      throw new GuardRefusal("supabase", `${name} is not a valid Supabase project ref`);
    }
    refs[e] = v;
  }
  if (refs.staging === refs.production) {
    throw new GuardRefusal("supabase", "the staging and production Supabase refs are identical");
  }

  const expected = env.DEALSPRO_EXPECTED_SUPABASE_REF;
  if (expected !== undefined) {
    if (!PROJECT_REF_RE.test(expected)) {
      throw new GuardRefusal("supabase", "DEALSPRO_EXPECTED_SUPABASE_REF is not a valid Supabase project ref");
    }
    if (expected !== refs[target]) {
      throw new GuardRefusal(
        "supabase",
        `DEALSPRO_EXPECTED_SUPABASE_REF does not match ${refVar(target)}`,
      );
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new GuardRefusal("supabase", "NEXT_PUBLIC_SUPABASE_URL is not a URL");
  }
  const host = parsed.hostname.toLowerCase();

  const labels = host.split(".");
  const ref =
    labels.length === 3 && labels.slice(1).join(".") === "supabase.co" ? labels[0] : null;
  // A hosted project must be named by its canonical HTTPS origin, not by hostname alone:
  // exactly https://<ref>.supabase.co with no credentials, port, path, query or fragment.
  if (ref && !/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/i.test(url)) {
    throw new GuardRefusal("supabase", "NEXT_PUBLIC_SUPABASE_URL is not a canonical https origin (no credentials, port, path, query or fragment)");
  }

  if (!ref) {
    if (host === "127.0.0.1" || host === "localhost") {
      if (target === "production") {
        throw new GuardRefusal("supabase", "production may not use a local database");
      }
      return `local:${host}`;
    }
    throw new GuardRefusal("supabase", "NEXT_PUBLIC_SUPABASE_URL host is not a Supabase project or an approved local host");
  }
  if (!PROJECT_REF_RE.test(ref)) {
    throw new GuardRefusal("supabase", "NEXT_PUBLIC_SUPABASE_URL names an invalid Supabase project ref");
  }
  if (ref !== refs[target]) {
    throw new GuardRefusal(
      "supabase",
      `NEXT_PUBLIC_SUPABASE_URL points at a project that is not ${target}'s own (${refVar(target)})`,
    );
  }
  if (expected !== undefined && ref !== expected) {
    throw new GuardRefusal("supabase", "NEXT_PUBLIC_SUPABASE_URL does not match DEALSPRO_EXPECTED_SUPABASE_REF");
  }
  return ref;
}

/* ── Deployment identity ──────────────────────────────────────────── */

/**
 * The application environment (DEALSPRO_ENV) is configuration, and
 * configuration can be wrong — or copied wholesale from another
 * environment. The platform's own identity is the independent witness.
 *
 * Absence of evidence is NEVER proof of local development. Local is an
 * explicit, affirmative boundary:
 *
 *   local  = NODE_ENV exactly "development" AND zero Vercel signals.
 *   hosted = ANY non-empty Vercel signal. Identity must then be fully
 *            established or startup refuses.
 *   neither (e.g. NODE_ENV production/test/unset with no Vercel
 *            identity) = hosted/unknown, refused.
 *
 * `next dev` is NODE_ENV=development; every built app (staging included)
 * is NODE_ENV=production, so a built app can never be "local".
 *
 * Hosted requires VERCEL exactly "1" plus (VERCEL_ENV, VERCEL_TARGET_ENV)
 * forming one of the explicitly permitted combinations (docs/DEPLOY.md):
 *   (production,  production)  -> production
 *   (preview,     preview)     -> staging
 *   (development, development) -> staging-class (never production)
 * Every other combination, or an unknown value, is refused.
 * Local with a production app config is NOT blessed: every other guard
 * still applies (a live Stripe key, production refs, etc. are not
 * exempted by being local).
 */
const VERCEL_SIGNALS = [
  "VERCEL", "VERCEL_ENV", "VERCEL_TARGET_ENV", "VERCEL_URL", "VERCEL_PROJECT_ID", "VERCEL_PROJECT_NAME",
  "VERCEL_REGION", "VERCEL_DEPLOYMENT_ID", "NOW_REGION",
] as const;

const PERMITTED_IDENTITIES: Record<string, DealsProEnv> = {
  "production/production": "production",
  "preview/preview": "staging",
  "development/development": "staging",
};

function hasVercelSignal(env: EnvLike): boolean {
  const present = (v: string | undefined) => v !== undefined && v !== "";
  return (
    VERCEL_SIGNALS.some((k) => present(env[k])) ||
    Object.keys(env).some((k) => k.startsWith("VERCEL_GIT_") && present(env[k]))
  );
}

export type DeploymentIdentity = { kind: "local" } | { kind: "vercel"; allows: DealsProEnv };

export function resolveDeploymentIdentity(env: EnvLike = process.env): DeploymentIdentity {
  if (!hasVercelSignal(env)) {
    if (env.NODE_ENV === "development") return { kind: "local" };
    throw new GuardRefusal(
      "deployment",
      "no Vercel deployment identity and NODE_ENV is not exactly development; this is not provably local, so it is treated as an unidentified hosted deployment",
    );
  }
  if (env.VERCEL !== "1") {
    throw new GuardRefusal("deployment", "Vercel signals are present but VERCEL is not exactly 1; deployment identity is incomplete");
  }
  const venv = env.VERCEL_ENV;
  const target = env.VERCEL_TARGET_ENV;
  if (!venv) throw new GuardRefusal("deployment", "VERCEL_ENV is not set on a hosted deployment");
  if (!target) throw new GuardRefusal("deployment", "VERCEL_TARGET_ENV is not set on a hosted deployment");
  const allows = Object.hasOwn(PERMITTED_IDENTITIES, `${venv}/${target}`) ? PERMITTED_IDENTITIES[`${venv}/${target}`] : undefined;
  if (!allows) {
    throw new GuardRefusal("deployment", "VERCEL_ENV and VERCEL_TARGET_ENV are not a permitted combination");
  }
  return { kind: "vercel", allows };
}

export function assertDeploymentIdentity(env: EnvLike = process.env): DealsProEnv {
  const app = resolveEnv(env);
  const id = resolveDeploymentIdentity(env);
  if (id.kind === "local") return app;
  if (id.allows !== app) {
    throw new GuardRefusal(
      "deployment",
      `application environment is ${app} but this deployment is a ${id.allows} deployment`,
    );
  }
  return app;
}

/* ── Checkout configuration ───────────────────────────────────────── */

/** NEXT_PUBLIC_DEALSPRO_ENV, when set, must equal DEALSPRO_ENV exactly. */
export function assertPublicEnvMarker(env: EnvLike = process.env): void {
  const target = resolveEnv(env);
  const marker = env.NEXT_PUBLIC_DEALSPRO_ENV;
  if (marker === undefined) return;
  if (marker !== target) {
    throw new GuardRefusal("env", `NEXT_PUBLIC_DEALSPRO_ENV does not match DEALSPRO_ENV (${target})`);
  }
}

/** A configured payment URL must be approved and in this environment's mode. Unset is allowed (Opening soon). */
export function assertPaymentLink(env: EnvLike = process.env): void {
  const target = resolveEnv(env);
  const url = env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL;
  if (url === undefined || url === "") return;
  const parsed = parsePaymentLink(url);
  if (!parsed) throw new GuardRefusal("payment-link", "NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL is not an approved payment link");
  if (parsed.mode !== requiredModeFor(target)) {
    throw new GuardRefusal("payment-link", `a ${parsed.mode}-mode payment link is configured in ${target}`);
  }
}

/* ── Startup ──────────────────────────────────────────────────────── */

/** Run every guard that can be checked without I/O. Throws on the first refusal. */
export function assertStartupSafety(env: EnvLike = process.env): {
  environment: DealsProEnv;
  supabaseRef: string;
  smsLive: boolean;
} {
  const environment = resolveEnv(env);
  assertDeploymentIdentity(env);
  assertPublicEnvMarker(env);
  assertStripeKeyMode(env);
  const supabaseRef = assertSupabaseSeparation(env);
  assertPaymentLink(env);
  return { environment, supabaseRef, smsLive: smsIsLive(env) };
}
