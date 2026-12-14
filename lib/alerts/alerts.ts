import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const AREAS = ["Prosper", "Frisco"] as const;
export const PHONE_REFUSAL = "Enter a valid 10-digit US mobile number.";
export const CONSENT_REFUSAL = "Please check the box to agree to receive Drop alert texts.";
export const AREA_REFUSAL = "Choose Prosper or Frisco.";
export const CONSENT_TEXT =
  "I agree to receive text alerts about new HelloDrop Drops in my area. Msg & data rates may apply. Reply STOP to opt out.";

export type AlertInput = { area?: unknown; phone?: unknown; consent?: unknown };
export type Validated = { ok: true; area: (typeof AREAS)[number]; phone: string } | { ok: false; error: string };

/** Normalise to E.164 US, or null if not a valid 10-digit US number. */
export function normalizePhone(raw: string): string | null {
  const d = raw.replace(/[\s().-]/g, "");
  const m = /^(?:\+?1)?(\d{10})$/.exec(d);
  if (!m) return null;
  const n = m[1];
  if (n[0] === "0" || n[0] === "1" || n[3] === "0" || n[3] === "1") return null;
  return `+1${n}`;
}

export function validateAlert(i: AlertInput): Validated {
  if (typeof i.area !== "string" || !(AREAS as readonly string[]).includes(i.area)) return { ok: false, error: AREA_REFUSAL };
  const phone = typeof i.phone === "string" ? normalizePhone(i.phone) : null;
  if (!phone) return { ok: false, error: PHONE_REFUSAL };
  if (i.consent !== true) return { ok: false, error: CONSENT_REFUSAL };
  return { ok: true, area: i.area as (typeof AREAS)[number], phone };
}

/**
 * No database exists yet, so signups are appended to a local file
 * (ALERTS_FILE, default: the OS temp dir). On serverless hosting this is NOT durable.
 */
const file = () => process.env.ALERTS_FILE || join(tmpdir(), "hellodrop-alerts.jsonl");

export function saveAlert(area: string, phone: string): void {
  const f = file();
  if (!existsSync(dirname(f))) mkdirSync(dirname(f), { recursive: true });
  appendFileSync(f, JSON.stringify({ area, phone, consentAt: new Date().toISOString() }) + "\n");
}

export function countAlerts(): number {
  const f = file();
  return existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean).length : 0;
}
