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
    raw === undefined || raw === ""
      ? 'DEALSPRO_ENV is not set; it must be exactly "staging" or "production"'
      : 'DEALSPRO_ENV is not exactly "staging" or "production"',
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

/** The ONLY local database identities the guard can report (staging only). */
export const LOCAL_SUPABASE_IDENTITIES = ["local:localhost", "local:127.0.0.1"] as const;

/** Independent, per-Vercel-environment expected database ref (set by founder/M2). */
export const EXPECTED_REF_VAR = "DEALSPRO_EXPECTED_SUPABASE_REF";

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

  // The expected ref is bound OUTSIDE the staging/production mapping being
  // validated, so a consistently swapped mapping cannot vouch for itself.
  // Required everywhere except the explicit local boundary.
  const local = isExplicitLocal(env);
  const expected = env[EXPECTED_REF_VAR];
  if (expected === undefined || expected === "") {
    if (!local) {
      throw new GuardRefusal("supabase", `${EXPECTED_REF_VAR} is not set — required outside explicit local development`);
    }
  } else {
    if (!PROJECT_REF_RE.test(expected)) {
      throw new GuardRefusal("supabase", `${EXPECTED_REF_VAR} is not a valid Supabase project ref`);
    }
    if (expected !== refs[target]) {
      throw new GuardRefusal("supabase", `${EXPECTED_REF_VAR} does not match ${refVar(target)}`);
    }
  }

  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    throw new GuardRefusal("supabase", "NEXT_PUBLIC_SUPABASE_URL is not a URL");
  }

  const labels = host.split(".");
  const ref =
    labels.length >= 3 && labels.slice(1).join(".") === "supabase.co" ? labels[0] : null;

  if (!ref) {
    if (host === "127.0.0.1" || host === "localhost") {
      if (target === "production") {
        throw new GuardRefusal("supabase", "production may not use a local database");
      }
      if (!local) {
        throw new GuardRefusal("supabase", "a local database is only allowed under explicit local development");
      }
      return `local:${host}`;
    }
    throw new GuardRefusal("supabase", "NEXT_PUBLIC_SUPABASE_URL does not name a Supabase project");
  }
  if (!PROJECT_REF_RE.test(ref)) {
    throw new GuardRefusal("supabase", "NEXT_PUBLIC_SUPABASE_URL names an invalid Supabase project ref");
  }
  if (ref !== refs[target]) {
    throw new GuardRefusal(
      "supabase",
      `NEXT_PUBLIC_SUPABASE_URL does not point at ${target}'s project (${refVar(target)})`,
    );
  }
  return ref;
}

/* ── Deployment identity ──────────────────────────────────────────── */

/**
 * The application environment (DEALSPRO_ENV) is configuration, and
 * configuration can be wrong — or copied wholesale from another
 * environment. The platform's own identity is the independent witness.
 *
 * ABSENCE OF EVIDENCE IS NEVER PROOF OF LOCAL DEVELOPMENT. Local is an
 * explicit, affirmative boundary: NODE_ENV is exactly "development" AND
 * DEALSPRO_LOCAL_DEV is exactly "true" AND no Vercel signal is present.
 * Any non-empty Vercel signal means hosted, and a hosted deployment must
 * establish its identity completely or startup refuses.
 *
 * Permitted (VERCEL_ENV, VERCEL_TARGET_ENV) combinations ONLY (VERCEL must
 * be exactly "1"); docs/DEPLOY.md carries the same table:
 *   (production,  production)  -> production
 *   (preview,     preview)     -> staging
 *   (preview,     staging)     -> staging (custom environment)
 *   (development, development) -> staging (never production)
 * Every other combination, and any missing value, is refused.
 */
const PERMITTED_IDENTITIES: Record<string, DealsProEnv> = {
  "production/production": "production",
  "preview/preview": "staging",
  "preview/staging": "staging",
  "development/development": "staging",
};

const VERCEL_PREFIXED = /^VERCEL(_|$)/;
const OTHER_PLATFORM_SIGNALS = ["NOW_REGION"] as const;

/** True when any Vercel-platform variable is present and non-empty. */
export function hasVercelSignal(env: EnvLike): boolean {
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined || v === "") continue;
    if (VERCEL_PREFIXED.test(k) || (OTHER_PLATFORM_SIGNALS as readonly string[]).includes(k)) return true;
  }
  return false;
}

/** The explicit local-development boundary. Never inferred from absence. */
export function isExplicitLocal(env: EnvLike): boolean {
  return env.NODE_ENV === "development" && env.DEALSPRO_LOCAL_DEV === "true" && !hasVercelSignal(env);
}

export type DeploymentIdentity = { kind: "local" } | { kind: "vercel"; allows: DealsProEnv };

export function resolveDeploymentIdentity(env: EnvLike = process.env): DeploymentIdentity {
  if (hasVercelSignal(env)) {
    if (env.DEALSPRO_LOCAL_DEV !== undefined && env.DEALSPRO_LOCAL_DEV !== "") {
      throw new GuardRefusal("deployment", "DEALSPRO_LOCAL_DEV is not permitted on a hosted deployment");
    }
    if (env.VERCEL !== "1") {
      throw new GuardRefusal("deployment", "Vercel signals are present but VERCEL is not exactly \"1\"; hosted identity is incomplete");
    }
    const venv = env.VERCEL_ENV;
    const target = env.VERCEL_TARGET_ENV;
    if (!venv) throw new GuardRefusal("deployment", "VERCEL_ENV is missing on a hosted deployment; identity cannot be proven");
    if (!target) throw new GuardRefusal("deployment", "VERCEL_TARGET_ENV is missing on a hosted deployment; identity cannot be proven");
    const allows = Object.prototype.hasOwnProperty.call(PERMITTED_IDENTITIES, `${venv}/${target}`)
      ? PERMITTED_IDENTITIES[`${venv}/${target}`]
      : undefined;
    if (!allows) {
      throw new GuardRefusal("deployment", "VERCEL_ENV and VERCEL_TARGET_ENV are not a permitted combination");
    }
    return { kind: "vercel", allows };
  }
  if (isExplicitLocal(env)) return { kind: "local" };
  throw new GuardRefusal(
    "deployment",
    "no deployment identity: not a Vercel deployment and not explicit local development (NODE_ENV=development with DEALSPRO_LOCAL_DEV=true); refusing",
  );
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
