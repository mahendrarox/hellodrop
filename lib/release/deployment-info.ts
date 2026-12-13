/**
 * Secret-free deployment description for /api/version (spec §76, UC-799).
 * Never throws: bad configuration is reported as null / "invalid" / "off",
 * and no key, URL or token value is ever included.
 */
import { assertSupabaseSeparation, resolveEnv, smsIsLive, type EnvLike } from "../env/guards.ts";
import { checkPaymentLink } from "../env/payment-link.ts";

export type DeploymentInfo = {
  commit: string | null;
  environment: "staging" | "production" | null;
  supabaseRef: string | null;
  paymentMode: "test" | "live" | "off" | "invalid";
  messaging: "live" | "off";
};

export function describeDeployment(env: EnvLike): DeploymentInfo {
  let environment: DeploymentInfo["environment"] = null;
  try { environment = resolveEnv(env); } catch { /* reported as null */ }

  let supabaseRef: string | null = null;
  try {
    const ref = assertSupabaseSeparation(env);
    supabaseRef = ref.startsWith("local:") ? null : ref;
  } catch { /* reported as null */ }

  const url = env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL;
  let paymentMode: DeploymentInfo["paymentMode"] = "off";
  if (url !== undefined && url !== "") {
    const c = checkPaymentLink(url);
    paymentMode = c.valid ? c.mode : "invalid";
  }

  let messaging: DeploymentInfo["messaging"] = "off";
  try { messaging = smsIsLive(env) ? "live" : "off"; } catch { /* off */ }

  return { commit: env.VERCEL_GIT_COMMIT_SHA ?? null, environment, supabaseRef, paymentMode, messaging };
}
