/** Secret-free diagnostics: commit, environment, database ref, payment mode, messaging. Never throws on bad config. */
import { diagnostics } from "../../../lib/env/diagnostics";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(diagnostics(process.env), { headers: { "cache-control": "no-store" } });
}
