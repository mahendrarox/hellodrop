import { legacyClaimHref } from "../../../lib/release/legacy-claim";
import { endedAt, TIME_HEADER } from "../../../lib/release/drop1";
import { serverNow } from "../../../lib/time/server-clock";

export const dynamic = "force-dynamic";

export function GET(): Response {
  const now = serverNow();
  return Response.json(
    { href: endedAt(now) ? null : legacyClaimHref(process.env) },
    { headers: { "Cache-Control": "no-store, max-age=0", [TIME_HEADER]: String(now) } },
  );
}
