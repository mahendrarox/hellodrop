import { countDropList, joinDropList, leaveDropList, validateJoin, validateLeave } from "../../../lib/alerts/droplist";

export const dynamic = "force-dynamic";

async function body(req: Request): Promise<Record<string, unknown>> {
  try { return ((await req.json()) ?? {}) as Record<string, unknown>; } catch { return {}; }
}
const fail = () => Response.json({ ok: false, error: "We couldn't save that. Please try again." }, { status: 500 });

/** POST: join. Refusals persist nothing. Duplicate is idempotent. */
export async function POST(req: Request) {
  if (process.env.NODE_ENV === "production") return new Response(null, { status: 404 });
  const v = validateJoin(await body(req));
  if (!v.ok) return Response.json({ ok: false, error: v.error }, { status: 400 });
  try { joinDropList(v.phone); } catch { return fail(); }
  return Response.json({ ok: true });
}

/** DELETE: opt out (removes the signup). */
export async function DELETE(req: Request) {
  if (process.env.NODE_ENV === "production") return new Response(null, { status: 404 });
  const v = validateLeave(await body(req));
  if (!v.ok) return Response.json({ ok: false, error: v.error }, { status: 400 });
  try { leaveDropList(v.phone); } catch { return fail(); }
  return Response.json({ ok: true });
}

/** GET: signup count only (never phone numbers). */
export async function GET() {
  if (process.env.NODE_ENV === "production") return new Response(null, { status: 404 });
  return Response.json({ count: countDropList() });
}
