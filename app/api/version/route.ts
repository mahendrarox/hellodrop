import { assertCheckout, assertSupabaseSeparation, resolveEnv, smsIsLive } from "../../../lib/env/guards";
import { paymentMode } from "../../../lib/env/payment-link";

export const dynamic = "force-dynamic";

export function GET() {
  const env = process.env;
  const sha = env.VERCEL_GIT_COMMIT_SHA;
  const commit = sha && /^[a-f0-9]{40}$/.test(sha) ? sha : null;
  let environment = null;
  let supabaseRef = null;
  let mode: ReturnType<typeof paymentMode> = "invalid";
  try {
    environment = resolveEnv(env);
    assertCheckout(env, environment);
    mode = paymentMode(env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL);
  } catch { /* report invalid without serializing the error */ }
  try { supabaseRef = assertSupabaseSeparation(env); } catch { /* report null */ }
  return Response.json({
    commit, environment, supabaseRef, paymentMode: mode, messaging: smsIsLive(env) ? "live" : "off",
  }, { headers: { "cache-control": "no-store" } });
}
