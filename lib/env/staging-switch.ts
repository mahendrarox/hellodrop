import type { EnvLike } from "./guards";

/** Explicit project setting; branch names never authorize a staging feature. */
export function stagingEnabled(env: EnvLike) {
  return env.HELLODROP_STAGING === "1" && env.HELLODROP_ENV === "staging" &&
    (env.DEALSPRO_ENV === undefined || env.DEALSPRO_ENV === "staging") &&
    env.VERCEL_ENV !== "production";
}
