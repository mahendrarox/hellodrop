/** Which commit is deployed. Vercel injects VERCEL_GIT_COMMIT_SHA at build. */
export const dynamic = "force-dynamic";

export function GET() {
  const commit = process.env.VERCEL_GIT_COMMIT_SHA ?? null;
  return Response.json({ commit }, { headers: { "cache-control": "no-store" } });
}
