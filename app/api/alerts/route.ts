import { countAlerts, saveAlert, validateAlert } from "../../../lib/alerts/alerts";

export const dynamic = "force-dynamic";

/** POST: validate, then persist. Refusals persist nothing. GET: signup count only (never phone numbers). */
export async function POST(req: Request) {
  let body: unknown;
  try { body = await req.json(); } catch { body = {}; }
  const v = validateAlert((body ?? {}) as Record<string, unknown>);
  if (!v.ok) return Response.json({ ok: false, error: v.error }, { status: 400 });
  try { saveAlert(v.area, v.phone); } catch { return Response.json({ ok: false, error: "We couldn't save your signup. Please try again." }, { status: 500 }); }
  return Response.json({ ok: true, area: v.area });
}

export async function GET() {
  return Response.json({ count: countAlerts() });
}
