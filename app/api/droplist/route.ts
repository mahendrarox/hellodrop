import { CONSENT_NOTICE, KINDS, PHONE_NOTICE, join_, normalizePhone, optOut, scopeFor, type Kind } from "../../../lib/droplist/store";

export const dynamic = "force-dynamic";
const CONSENT_TEXT: Record<Kind, string> = {
  droplist: "I agree to receive text messages about this restaurant's future Drops. Msg & data rates may apply. Reply STOP to opt out.",
  reminder: "I agree to receive one text reminder about this Drop. Msg & data rates may apply. Reply STOP to opt out.",
  alerts: "I agree to receive text alerts about new Drops in my area. Msg & data rates may apply. Reply STOP to opt out.",
};
const reply = (status: number, body: object) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** POST { action: "join" | "optout", kind, phone, consent?, area? }. Never sends SMS. */
export async function POST(req: Request) {
  let b: any;
  try { b = await req.json(); } catch { return reply(400, { ok: false, error: "Invalid request." }); }
  if (!b || typeof b !== "object" || !KINDS.includes(b.kind) || (b.action !== "join" && b.action !== "optout"))
    return reply(400, { ok: false, error: "Invalid request." });
  const phone = normalizePhone(b.phone);
  if (!phone) return reply(400, { ok: false, error: PHONE_NOTICE });
  try {
    if (b.action === "optout") {
      await optOut(b.kind, phone);
      return reply(200, { ok: true, state: "optedOut" });
    }
    if (b.consent !== true) return reply(400, { ok: false, error: CONSENT_NOTICE });
    const scope = scopeFor(b.kind, b.area);
    if (!scope) return reply(400, { ok: false, error: "Choose an area." });
    await join_({ kind: b.kind, phone, scope, consentText: CONSENT_TEXT[b.kind as Kind] });
    return reply(200, { ok: true, state: "confirmed", scope });
  } catch {
    return reply(500, { ok: false, error: "We couldn't save that. Please try again." });
  }
}
