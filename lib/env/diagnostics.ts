import { assertSupabaseSeparation, resolveEnv, smsIsLive, type EnvLike } from "./guards";
import { parsePaymentLink } from "./payment-link";

/** Secret-free deployment diagnostics. Never throws; never echoes keys or URLs. */
export type Diagnostics = {
  commit: string | null;
  environment: "staging" | "production" | null;
  supabaseRef: string | null;
  paymentMode: "test" | "live" | "none" | "invalid";
  messaging: "live" | "off";
};

export function diagnostics(env: EnvLike = process.env): Diagnostics {
  let environment: Diagnostics["environment"] = null;
  try { environment = resolveEnv(env); } catch { /* reported as null */ }
  let supabaseRef: string | null = null;
  try { supabaseRef = assertSupabaseSeparation(env); } catch { /* reported as null */ }
  const url = env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL;
  const paymentMode: Diagnostics["paymentMode"] =
    url === undefined || url === "" ? "none" : (parsePaymentLink(url)?.mode ?? "invalid");
  let messaging: Diagnostics["messaging"] = "off";
  try { messaging = smsIsLive(env) ? "live" : "off"; } catch { /* off */ }
  return { commit: env.VERCEL_GIT_COMMIT_SHA ?? null, environment, supabaseRef, paymentMode, messaging };
}
