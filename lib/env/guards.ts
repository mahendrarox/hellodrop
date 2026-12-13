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

import { parsePaymentLink } from "./payment-link";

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
    `DEALSPRO_ENV must be exactly "staging" or "production"; got ${JSON.stringify(raw)}`,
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

/* ── Deployment identity ──────────────────────────────────────────── */

export type DeploymentIdentity =
  | { kind: "local" }
  | { kind: "vercel"; environment: DealsProEnv };

/**
 * Map a Vercel-provided environment name to the application environment.
 * Topology (docs/DEPLOY.md): production deployments of BOTH projects
 * (hellodrop = www.hellodrop.ai, hellodrop-studio = studio.hellodrop.ai)
 * are production; preview deployments — which include
 * staging.hellodrop.ai, the preview that follows main — and development
 * are staging. Any other name (an unmapped custom environment) is unknown.
 */
function classifyVercelName(name: string | undefined): DealsProEnv | null {
  if (name === "production") return "production";
  if (name === "preview" || name === "development" || name === "staging") return "staging";
  return null;
}

/**
 * Independently establish where this process is running, from variables
 * Vercel injects (not from application config). Local means NO Vercel
 * variable at all; any VERCEL_* variable makes it a Vercel deployment,
 * which then must carry a recognised, self-consistent identity. Unknown
 * or contradictory identity is refused.
 */
export function resolveDeploymentIdentity(env: EnvLike = process.env): DeploymentIdentity {
  const onVercel = Object.keys(env).some((k) => /^VERCEL(_|$)/.test(k) && env[k] !== undefined);
  if (!onVercel) return { kind: "local" };

  const fromEnv = env.VERCEL_ENV === "staging" ? null : classifyVercelName(env.VERCEL_ENV);
  if (!fromEnv) {
    throw new GuardRefusal(
      "deployment",
      `Vercel deployment identity is unknown: VERCEL_ENV=${JSON.stringify(env.VERCEL_ENV)}`,
    );
  }
  const target = env.VERCEL_TARGET_ENV;
  if (target !== undefined) {
    const fromTarget = classifyVercelName(target);
    if (fromTarget !== fromEnv) {
      throw new GuardRefusal(
        "deployment",
        `VERCEL_TARGET_ENV=${JSON.stringify(target)} does not match VERCEL_ENV=${JSON.stringify(env.VERCEL_ENV)} — identity cannot be distinguished`,
      );
    }
  }
  return { kind: "vercel", environment: fromEnv };
}

/**
 * The application environment must equal the deployment's own identity.
 * Production config refuses on a preview/staging deployment; staging
 * config refuses on a production deployment. Local (no Vercel identity)
 * may run staging only — production config never runs off Vercel.
 */
export function assertDeploymentIdentity(env: EnvLike = process.env): DeploymentIdentity {
  const app = resolveEnv(env);
  const id = resolveDeploymentIdentity(env);
  if (id.kind === "local") {
    if (app !== "staging") {
      throw new GuardRefusal("deployment", "production configuration cannot run without a production Vercel deployment identity");
    }
    return id;
  }
  if (id.environment !== app) {
    throw new GuardRefusal(
      "deployment",
      `application environment ${app} does not match the ${id.environment} deployment it is running on`,
    );
  }
  return id;
}

/* ── Browser-visible environment marker and payment link ──────────── */

export function assertPublicMarker(env: EnvLike = process.env): void {
  const app = resolveEnv(env);
  const marker = env.NEXT_PUBLIC_DEALSPRO_ENV;
  if (marker !== undefined && marker !== app) {
    throw new GuardRefusal(
      "marker",
      `NEXT_PUBLIC_DEALSPRO_ENV=${JSON.stringify(marker)} does not equal DEALSPRO_ENV=${app}`,
    );
  }
}

/** An unset payment URL is allowed (Opening soon); a set one must be valid and mode-matched. */
export function assertPaymentLink(env: EnvLike = process.env): void {
  const app = resolveEnv(env);
  const url = env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL;
  if (url === undefined || url === "") return;
  const link = parsePaymentLink(url);
  if (!link) {
    throw new GuardRefusal("payment-link", "NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL is not an approved buy.stripe.com link");
  }
  const want = app === "production" ? "live" : "test";
  if (link.mode !== want) {
    throw new GuardRefusal("payment-link", `a ${link.mode}-mode payment link is configured in ${app}; ${want} mode is required`);
  }
}

/* ── Supabase project separation ──────────────────────────────────── */

/** A Supabase project ref: the first label of <ref>.supabase.co. */
const PROJECT_REF_RE = /^[a-z0-9]{8,}$/;

const REF_VARS = {
  staging: "DEALSPRO_STAGING_SUPABASE_REF",
  production: "DEALSPRO_PRODUCTION_SUPABASE_REF",
} as const;

function readRef(env: EnvLike, name: string): string {
  const v = env[name];
  if (!v) throw new GuardRefusal("supabase", `${name} is not set — separation cannot be proven, so it is not assumed`);
  if (!PROJECT_REF_RE.test(v)) {
    throw new GuardRefusal("supabase", `${name}=${JSON.stringify(v)} is not a valid Supabase project ref`);
  }
  return v;
}

/**
 * Exact-match database identity. FAIL-CLOSED: both refs are required,
 * valid and distinct, and the configured URL must name THIS environment's
 * own ref — not merely "not the other one". An unknown third project is
 * refused. A production target must be a real <ref>.supabase.co host
 * (never localhost); staging may use loopback only once both refs are
 * present and distinct.
 */
export function assertSupabaseSeparation(env: EnvLike = process.env): string {
  const target = resolveEnv(env);
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new GuardRefusal("supabase", "NEXT_PUBLIC_SUPABASE_URL is not set");

  const stagingRef = readRef(env, REF_VARS.staging);
  const productionRef = readRef(env, REF_VARS.production);
  if (stagingRef === productionRef) {
    throw new GuardRefusal("supabase", "the staging and production Supabase refs are identical");
  }
  const ownRef = target === "staging" ? stagingRef : productionRef;

  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    throw new GuardRefusal("supabase", `NEXT_PUBLIC_SUPABASE_URL is not a URL: ${url}`);
  }

  const labels = host.split(".");
  const ref =
    labels.length === 3 && labels.slice(1).join(".") === "supabase.co" ? labels[0] : null;

  if (!ref) {
    if (target === "staging" && (host === "127.0.0.1" || host === "localhost")) return `local:${host}`;
    throw new GuardRefusal("supabase", `cannot identify a ${target} Supabase project from host ${host}`);
  }
  if (!PROJECT_REF_RE.test(ref)) {
    throw new GuardRefusal("supabase", `${ref} is not a valid Supabase project ref`);
  }
  if (ref !== ownRef) {
    throw new GuardRefusal(
      "supabase",
      `${target} points at project ${ref}, which is not this environment's project (${REF_VARS[target]})`,
    );
  }
  return ref;
}

/* ── Startup ──────────────────────────────────────────────────────── */

/** Run every guard that can be checked without I/O. Throws on the first refusal. */
export function assertStartupSafety(env: EnvLike = process.env): {
  environment: DealsProEnv;
  supabaseRef: string;
  smsLive: boolean;
  deployment: DeploymentIdentity;
} {
  const environment = resolveEnv(env);
  const deployment = assertDeploymentIdentity(env);
  assertPublicMarker(env);
  assertStripeKeyMode(env);
  assertPaymentLink(env);
  const supabaseRef = assertSupabaseSeparation(env);
  return { environment, supabaseRef, smsLive: smsIsLive(env), deployment };
}
