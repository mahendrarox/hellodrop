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

import { checkPaymentLink, requiredPaymentMode } from "./payment-link";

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

/* ── Supabase project separation ──────────────────────────────────── */

/** A Supabase project ref: the first label of <ref>.supabase.co. */
const PROJECT_REF_RE = /^[a-z0-9]{8,}$/;

/** Which variable names a project ref for the given environment. */
function refVar(target: DealsProEnv): string {
  return target === "staging" ? "DEALSPRO_STAGING_SUPABASE_REF" : "DEALSPRO_PRODUCTION_SUPABASE_REF";
}

function readRef(env: EnvLike, name: string): string {
  const v = env[name];
  if (!v) throw new GuardRefusal("supabase", `${name} is not set — separation cannot be proven, so it is not assumed`);
  if (!PROJECT_REF_RE.test(v)) {
    throw new GuardRefusal("supabase", `${name}=${JSON.stringify(v)} is not a valid Supabase project ref`);
  }
  return v;
}

/**
 * EXACT match (spec §76, UC-798): both environments' refs are required,
 * valid and distinct, and the database URL must name THIS environment's own
 * project. Anything else — the other project, an unknown third project, a
 * missing ref — is refused; nothing defaults permissive.
 *
 * Loopback is allowed in staging only, and only with both refs present and
 * distinct. Production never accepts a loopback or unidentifiable host.
 */
export function assertSupabaseSeparation(env: EnvLike = process.env): string {
  const target = resolveEnv(env);
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new GuardRefusal("supabase", "NEXT_PUBLIC_SUPABASE_URL is not set");

  const own = readRef(env, refVar(target));
  const other = readRef(env, refVar(target === "staging" ? "production" : "staging"));
  if (own === other) {
    throw new GuardRefusal("supabase", "staging and production project refs are identical");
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
    if (target === "staging" && (host === "127.0.0.1" || host === "localhost")) return `local:${host}`;
    throw new GuardRefusal("supabase", `${target} cannot use host ${host}: not a Supabase project of its own`);
  }
  if (!PROJECT_REF_RE.test(ref)) {
    throw new GuardRefusal("supabase", `${ref} is not a valid Supabase project ref`);
  }
  if (ref !== own) {
    throw new GuardRefusal(
      "supabase",
      `${target} points at project ${ref}, which is not its own project (${own})`,
    );
  }
  return ref;
}

/* ── Payment link / environment marker ────────────────────────────── */

/**
 * A configured payment link must be an approved Stripe link whose mode
 * matches DEALSPRO_ENV (staging=test, production=live), and a configured
 * NEXT_PUBLIC_DEALSPRO_ENV marker must equal DEALSPRO_ENV. An UNSET link is
 * allowed: the site then shows "Opening soon".
 */
export function assertPaymentConfig(env: EnvLike = process.env): void {
  const target = resolveEnv(env);
  const marker = env.NEXT_PUBLIC_DEALSPRO_ENV;
  if (marker !== undefined && marker !== target) {
    throw new GuardRefusal("payment-link", "NEXT_PUBLIC_DEALSPRO_ENV does not match DEALSPRO_ENV");
  }
  const url = env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL;
  if (url === undefined || url === "") return;
  const c = checkPaymentLink(url);
  if (!c.valid) {
    throw new GuardRefusal("payment-link", "NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL is not an approved Stripe payment link");
  }
  if (c.mode !== requiredPaymentMode(target)) {
    throw new GuardRefusal("payment-link", `a ${c.mode}-mode payment link is configured in ${target}`);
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
  assertStripeKeyMode(env);
  const supabaseRef = assertSupabaseSeparation(env);
  assertPaymentConfig(env);
  return { environment, supabaseRef, smsLive: smsIsLive(env) };
}
