import { normalizePhone, optOut, saveSignup, validateSignup, REFUSAL_PHONE } from "../../../lib/alerts/alerts";

export const dynamic = "force-dynamic";
const json = (body: unknown, status: number) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const body = async (req: Request): Promise<Record<string, unknown>> => {
  try { const b = await req.json(); return b && typeof b === "object" ? (b as Record<string, unknown>) : {}; } catch { return {}; }
};

/** Sign up for Drop Alerts. Nothing is stored unless phone, consent and area are all valid. No SMS is sent. */
export async function POST(req: Request) {
  const v = validateSignup(await body(req));
  if ("error" in v) return json({ ok: false, error: v.error }, 400);
  saveSignup(v.phone, v.area);
  return json({ ok: true }, 200);
}

/** Opt out: removes the stored number. */
export async function DELETE(req: Request) {
  const phone = normalizePhone((await body(req)).phone);
  if (!phone) return json({ ok: false, error: REFUSAL_PHONE }, 400);
  optOut(phone);
  return json({ ok: true }, 200);
}
