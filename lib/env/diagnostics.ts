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

/**
 * Reuses the startup guards so a configuration that startup would refuse is
 * never reported as healthy: any failed guard yields null/"invalid" for the
 * affected field (smoke then goes red). Guard failures are swallowed, and
 * their messages never reach the output.
 */
export function diagnostics(env: EnvLike = process.env): Diagnostics {
  const ok = (f: () => unknown): boolean => { try { f(); return true; } catch { return false; } };
  let environment: Diagnostics["environment"] = null;
  try { environment = resolveEnv(env); } catch { /* reported as null */ }
  const identityOk = environment !== null && ok(() => assertDeploymentIdentity(env)) && ok(() => assertPublicEnvMarker(env));
  if (!identityOk) environment = null;
  let supabaseRef: string | null = null;
  if (identityOk) { try { supabaseRef = assertSupabaseSeparation(env); } catch { /* reported as null */ } }
  const url = env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL;
  let paymentMode: Diagnostics["paymentMode"] =
    url === undefined || url === "" ? "none" : (parsePaymentLink(url)?.mode ?? "invalid");
  // A configured payment link with no public environment marker cannot be proven for this environment: never live-ready.
  const markerMissing = url !== undefined && url !== "" && env.NEXT_PUBLIC_DEALSPRO_ENV === undefined;
  if (markerMissing || !identityOk ||!ok(() => assertStripeKeyMode(env)) || !ok(() => assertPaymentLink(env))) paymentMode = "invalid";
  let messaging: Diagnostics["messaging"] = "off";
  try { messaging = identityOk && smsIsLive(env) ? "live" : "off"; } catch { /* off */ }
  return { commit: env.VERCEL_GIT_COMMIT_SHA ?? null, environment, supabaseRef, paymentMode, messaging };
}
