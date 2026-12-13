import {
  assertDeploymentIdentity, assertPublicEnvMarker, assertStripeKeyMode, assertSupabaseSeparation,
  resolveEnv, smsIsLive, type EnvLike,
} from "./guards";
import { parsePaymentLink, requiredModeFor } from "./payment-link";

/** Secret-free deployment diagnostics. Never throws; never echoes keys, URLs or values. */
export type Diagnostics = {
  commit: string | null;
  environment: "staging" | "production" | null;
  supabaseRef: string | null;
  paymentMode: "test" | "live" | "none" | "invalid";
  messaging: "live" | "off";
};

const ok = (fn: () => unknown): boolean => {
  try { fn(); return true; } catch { return false; }
};

/**
 * Reuses the startup guards: a configuration the guards would refuse is never
 * reported as healthy. Unsafe identity/marker/key-mode yields environment null;
 * an unsafe or swapped database mapping yields supabaseRef null; a payment
 * link that is invalid or in the wrong mode for the environment is "invalid".
 */
export function diagnostics(env: EnvLike = process.env): Diagnostics {
  let environment: Diagnostics["environment"] = null;
  try { environment = resolveEnv(env); } catch { /* reported as null */ }
  if (environment && !(ok(() => assertDeploymentIdentity(env)) && ok(() => assertPublicEnvMarker(env)) && ok(() => assertStripeKeyMode(env)))) {
    environment = null;
  }
  let supabaseRef: string | null = null;
  try { supabaseRef = assertSupabaseSeparation(env); } catch { /* reported as null */ }
  const url = env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL;
  let paymentMode: Diagnostics["paymentMode"] = "none";
  if (url !== undefined && url !== "") {
    const parsed = parsePaymentLink(url);
    paymentMode = parsed?.mode ?? "invalid";
    let app: "staging" | "production" | null = null;
    try { app = resolveEnv(env); } catch { /* unknown */ }
    if (parsed && app && parsed.mode !== requiredModeFor(app)) paymentMode = "invalid";
  }
  let messaging: Diagnostics["messaging"] = "off";
  try { messaging = smsIsLive(env) ? "live" : "off"; } catch { /* off */ }
  return { commit: env.VERCEL_GIT_COMMIT_SHA ?? null, environment, supabaseRef, paymentMode, messaging };
}
