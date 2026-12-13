import {
  assertDeploymentIdentity, assertPaymentLink, assertPublicEnvMarker, assertStripeKeyMode,
  assertSupabaseSeparation, resolveEnv, smsIsLive, type EnvLike,
} from "./guards";
import { parsePaymentLink } from "./payment-link";

/** Secret-free deployment diagnostics. Never throws; never echoes keys, URLs or config values. */
export type Diagnostics = {
  commit: string | null;
  environment: "staging" | "production" | null;
  supabaseRef: string | null;
  paymentMode: "test" | "live" | "none" | "invalid";
  messaging: "live" | "off";
};

const passes = (check: () => unknown): boolean => {
  try { check(); return true; } catch { return false; }
};

/**
 * Reuses the startup guards: a configuration the server would refuse to boot
 * with is never reported as healthy. Unsafe => null / "invalid", so smoke is red.
 */
export function diagnostics(env: EnvLike = process.env): Diagnostics {
  let environment: Diagnostics["environment"] = null;
  try { environment = resolveEnv(env); } catch { /* reported as null */ }
  if (environment && !(passes(() => assertDeploymentIdentity(env)) && passes(() => assertPublicEnvMarker(env)))) {
    environment = null;
  }
  const identityOk = environment !== null;
  let supabaseRef: string | null = null;
  if (identityOk) { try { supabaseRef = assertSupabaseSeparation(env); } catch { /* reported as null */ } }

  const url = env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL;
  let paymentMode: Diagnostics["paymentMode"] = "invalid";
  if (identityOk && passes(() => assertStripeKeyMode(env)) && passes(() => assertPaymentLink(env))) {
    paymentMode = url === undefined || url === "" ? "none" : (parsePaymentLink(url)?.mode ?? "invalid");
  }
  let messaging: Diagnostics["messaging"] = "off";
  try { messaging = smsIsLive(env) ? "live" : "off"; } catch { /* off */ }
  return { commit: env.VERCEL_GIT_COMMIT_SHA ?? null, environment, supabaseRef, paymentMode, messaging };
}
