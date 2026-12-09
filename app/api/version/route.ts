/** Which commit is deployed. Public by design: a commit SHA is not a secret. */
export const dynamic = "force-dynamic";

export function GET(): Response {
  const commit = process.env.VERCEL_GIT_COMMIT_SHA || "unknown";
  return Response.json({ commit }, { headers: { "cache-control": "no-store" } });
}
