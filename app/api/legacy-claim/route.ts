import { legacyClaimHref } from "../../../lib/release/legacy-claim";

// Public pages remain static; no payment destination is baked into them.
// Read the private launch settings at request time. Never cache an enabled link.
export const dynamic = "force-dynamic";

export function GET(): Response {
  return Response.json(
    { href: legacyClaimHref(process.env) },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
