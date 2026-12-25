import { buildIdentity } from "../../../lib/release/version";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(buildIdentity(process.env), { headers: { "cache-control": "no-store" } });
}
