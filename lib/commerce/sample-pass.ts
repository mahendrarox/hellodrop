// Shared synthetic fixture identity for the staging pass and cashier previews.
// No actual customer token or pass is exposed through these routes.
export const SAMPLE_PASS_TOKEN = "03".repeat(32);
export const SAMPLE_PASS_CODE = "A1B2C3D4E5F6";

/** Encode the active preview when it matches a configured Vercel domain
 * or the local server port. Never reflect arbitrary hosts into a QR. */
export function samplePassOrigin(host: string | null, env: Record<string, string | undefined>) {
  const deployment = env.VERCEL_URL;
  if (deployment && /^[a-z0-9-]+\.vercel\.app$/i.test(deployment)) {
    // The named staging alias in docs/DEPLOY.md must also match the cashier origin.
    if (host === "staging-site.hellodrop.ai" || host === "staging-studio.hellodrop.ai" || host === "staging.hellodrop.ai") return "https://staging-site.hellodrop.ai";
    const branch = env.VERCEL_BRANCH_URL;
    return branch && branch === host && /^[a-z0-9-]+\.vercel\.app$/i.test(branch)
      ? "https://" + branch
      : "https://" + deployment;
  }
  if (env.VERCEL) return null;
  const port = env.PORT ?? "3000";
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) return null;
  if (host === "127.0.0.1:" + port || host === "localhost:" + port) return "http://" + host;
  return null;
}
