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

const passes = (f: () => unknown): boolean => {
  try { f(); return true; } catch { return false; }
};

/**
 * Reuses the startup guards: any guard that would refuse startup makes the
 * affected field null/invalid, so a configured-but-unsafe value is never
 * reported as healthy (and smoke goes red).
 */
export function diagnostics(env: EnvLike = process.env): Diagnostics {
  let environment: Diagnostics["environment"] = null;
  try { environment = resolveEnv(env); } catch { /* reported as null */ }
  // Deployment identity / public marker mismatch: the environment claim is not trustworthy.
  const identityOk = passes(() => assertDeploymentIdentity(env)) && passes(() => assertPublicEnvMarker(env));
  if (!identityOk) environment = null;

  let supabaseRef: string | null = null;
  if (identityOk) { try { supabaseRef = assertSupabaseSeparation(env); } catch { /* reported as null */ } }

  const url = env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL;
  let paymentMode: Diagnostics["paymentMode"] =
    url === undefined || url === "" ? "none" : (parsePaymentLink(url)?.mode ?? "invalid");
  if (!identityOk || !passes(() => assertStripeKeyMode(env)) || !passes(() => assertPaymentLink(env))) paymentMode = "invalid";

  let messaging: Diagnostics["messaging"] = "off";
  try { messaging = smsIsLive(env) ? "live" : "off"; } catch { /* off */ }
  return { commit: env.VERCEL_GIT_COMMIT_SHA ?? null, environment, supabaseRef, paymentMode, messaging };
}
