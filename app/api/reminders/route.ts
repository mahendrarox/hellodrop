import { countReminders, saveReminder, validateReminder } from "../../../lib/alerts/reminders";

export const dynamic = "force-dynamic";

/** POST: validate, then persist. Refusals persist nothing. Duplicate is idempotent. */
export async function POST(req: Request) {
  let body: unknown;
  try { body = await req.json(); } catch { body = {}; }
  const v = validateReminder((body ?? {}) as Record<string, unknown>);
  if (!v.ok) return Response.json({ ok: false, error: v.error }, { status: 400 });
  try {
    if (saveReminder(v.phone) === "expired")
      return Response.json({ ok: false, error: "This Drop has ended." }, { status: 410 });
  } catch { return Response.json({ ok: false, error: "We couldn't save that. Please try again." }, { status: 500 }); }
  return Response.json({ ok: true });
}

/** GET: reminder count only (never phone numbers). */
export async function GET() {
  return Response.json({ count: countReminders() });
}
