import {
  assertDeploymentIdentity, assertPaymentLink, assertPublicEnvMarker, assertStripeKeyMode,
  assertSupabaseSeparation, resolveEnv, smsIsLive, type EnvLike,
} from "./guards";
import { parsePaymentLink } from "./payment-link";

/** Secret-free deployment diagnostics. Never throws; never echoes keys or URLs. */
export type Diagnostics = {
  commit: string | null;
  environment: "staging" | "production" | null;
  supabaseRef: string | null;
  paymentMode: "test" | "live" | "none" | "invalid";
  messaging: "live" | "off";
};

const ok = (f: () => unknown): boolean => {
  try { f(); return true; } catch { return false; }
};

/**
 * Reuses the startup guards: a configuration the server would refuse to boot
 * with is never reported as a healthy-looking value. Unsafe -> null/invalid,
 * so smoke goes red. Failure reasons are deliberately not reported.
 */
export function diagnostics(env: EnvLike = process.env): Diagnostics {
  let environment: Diagnostics["environment"] = null;
  try { environment = resolveEnv(env); } catch { /* reported as null */ }

  const resolved = environment !== null;
  // Deployment identity, public marker and Stripe key mode must all hold.
  const identityOk = resolved && ok(() => assertDeploymentIdentity(env)) && ok(() => assertPublicEnvMarker(env));
  const stripeOk = resolved && ok(() => assertStripeKeyMode(env));
  if (!identityOk || !stripeOk) environment = null;

  let supabaseRef: string | null = null;
  if (identityOk) { try { supabaseRef = assertSupabaseSeparation(env); } catch { /* reported as null */ } }

  const url = env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL;
  let paymentMode: Diagnostics["paymentMode"] =
    url === undefined || url === "" ? "none" : (parsePaymentLink(url)?.mode ?? "invalid");
  if (resolved && paymentMode !== "none" && !ok(() => assertPaymentLink(env))) paymentMode = "invalid";
  if (resolved && !stripeOk) paymentMode = "invalid";

  const messaging: Diagnostics["messaging"] = environment !== null && smsIsLive(env) ? "live" : "off";
  return { commit: env.VERCEL_GIT_COMMIT_SHA ?? null, environment, supabaseRef, paymentMode, messaging };
}
