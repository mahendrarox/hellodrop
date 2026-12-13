import { assertSupabaseSeparation, resolveEnv, smsIsLive } from "../../../lib/env/guards";
import { paymentModeOf } from "../../../lib/env/payment-link";

/**
 * Secret-free diagnostics: which commit, which environment, which database
 * project, which payment mode, whether messaging is live. It never throws
 * on bad config (that reports null / "invalid" / "off") and never echoes
 * a key or URL. Vercel injects VERCEL_GIT_COMMIT_SHA at build.
 */
export const dynamic = "force-dynamic";

function safe<T>(fn: () => T): T | null {
  try { return fn(); } catch { return null; }
}

export function GET() {
  const env = process.env;
  const body = {
    commit: env.VERCEL_GIT_COMMIT_SHA ?? null,
    environment: safe(() => resolveEnv(env)),
    supabaseRef: safe(() => assertSupabaseSeparation(env)),
    paymentMode: paymentModeOf(env.NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL),
    messaging: safe(() => smsIsLive(env)) ? "live" : "off",
  };
  return Response.json(body, { headers: { "cache-control": "no-store" } });
}
