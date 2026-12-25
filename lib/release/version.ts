import { resolveEnv, type EnvLike } from "../env/guards";

export function isFullCommit(value: unknown): value is string {
  return typeof value === "string" && value.length === 40 && /^[0-9a-f]{40}$/.test(value);
}

export function buildIdentity(env: EnvLike) {
  let environment: "staging" | "production" | null = null;
  try {
    environment = resolveEnv(env);
  } catch {
    // A local server may be ready before a deployment identity exists.
  }
  const sha = env.VERCEL_GIT_COMMIT_SHA;
  return { environment, commit: isFullCommit(sha) ? sha : null };
}

const stagingHosts = [
  "staging.hellodrop.ai",
  "staging-site.hellodrop.ai",
  "staging-studio.hellodrop.ai",
] as const;

/** Read-only preflight. Never assign a status or alias from this check. */
export async function verifyStagingVersions(expected: string, request: typeof fetch = fetch) {
  if (!isFullCommit(expected)) throw new Error("Expected a full deployment commit");
  const failures: string[] = [];
  for (const host of stagingHosts) {
    try {
      const response = await request("https://" + host + "/api/version", {
        redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000),
      });
      if (response.status !== 200 || response.redirected) throw new Error();
      const identity = await response.json();
      if (identity?.environment !== "staging" || identity.commit !== expected ||
          Object.keys(identity).length !== 2) throw new Error();
    } catch {
      failures.push(host);
    }
  }
  if (failures.length) throw new Error("Staging identity check failed for " + failures.join(", "));
}
