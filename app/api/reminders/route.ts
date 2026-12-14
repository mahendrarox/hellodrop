import { countReminders, removeReminder, saveReminder, validateOptOut, validateReminder } from "../../../lib/alerts/reminders";

export const dynamic = "force-dynamic";

async function body(req: Request): Promise<Record<string, unknown>> {
  try { return ((await req.json()) ?? {}) as Record<string, unknown>; } catch { return {}; }
}
const fail = () => Response.json({ ok: false, error: "We couldn't save that. Please try again." }, { status: 500 });

/** POST: save reminder interest. Refusals persist nothing. Duplicate is idempotent. */
export async function POST(req: Request) {
  const v = validateReminder(await body(req));
  if (!v.ok) return Response.json({ ok: false, error: v.error }, { status: 400 });
  try { saveReminder(v.phone); } catch { return fail(); }
  return Response.json({ ok: true });
}

/** DELETE: opt out (removes the reminder). */
export async function DELETE(req: Request) {
  const v = validateOptOut(await body(req));
  if (!v.ok) return Response.json({ ok: false, error: v.error }, { status: 400 });
  try { removeReminder(v.phone); } catch { return fail(); }
  return Response.json({ ok: true });
}

/** GET: reminder count only (never phone numbers). */
export async function GET() {
  return Response.json({ count: countReminders() });
}
