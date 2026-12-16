import type { EnvLike } from "./guards";

export type LivePayments = "off" | "owner_only" | "on";

/** v9 §1 / O-10 / O-13. Read on the server, never from NEXT_PUBLIC flags.
 * Absence uses the specified defaults; an invalid pause setting blocks claims.
 * owner_only requires the future authenticated checkout and never enables the legacy link.
 */
export function readLaunchSettings(env: EnvLike): { livePayments: LivePayments; claimsPaused: boolean } {
  const live = env.LIVE_PAYMENTS;
  return {
    livePayments: live === "on" || live === "owner_only" ? live : "off",
    claimsPaused: env.CLAIMS_PAUSED !== undefined && env.CLAIMS_PAUSED !== "off",
  };
}
