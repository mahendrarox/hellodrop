import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { CONSENT_REFUSAL, PHONE_REFUSAL, normalizePhone } from "./alerts";
import { REMINDER_SCOPE } from "./reminders-shared";

export { REMINDER_SCOPE };
export const REMINDER_SCOPE_REFUSAL = "That reminder isn't available.";

type Entry = { scope: string; phone: string; consentAt: string };
export type Checked = { ok: true; phone: string } | { ok: false; error: string };

export function validateReminder(i: Record<string, unknown>): Checked {
  if (i.scope !== REMINDER_SCOPE) return { ok: false, error: REMINDER_SCOPE_REFUSAL };
  const phone = typeof i.phone === "string" ? normalizePhone(i.phone) : null;
  if (!phone) return { ok: false, error: PHONE_REFUSAL };
  if (i.consent !== true) return { ok: false, error: CONSENT_REFUSAL };
  return { ok: true, phone };
}

export function validateOptOut(i: Record<string, unknown>): Checked {
  if (i.scope !== REMINDER_SCOPE) return { ok: false, error: REMINDER_SCOPE_REFUSAL };
  const phone = typeof i.phone === "string" ? normalizePhone(i.phone) : null;
  return phone ? { ok: true, phone } : { ok: false, error: PHONE_REFUSAL };
}

/** No database yet: a local JSON file (REMINDERS_FILE, default OS temp dir). NOT durable on serverless hosting. */
const file = () => process.env.REMINDERS_FILE || join(tmpdir(), "hellodrop-reminders.json");

function read(): Entry[] {
  const f = file();
  if (!existsSync(f)) return [];
  try { const v = JSON.parse(readFileSync(f, "utf8")); return Array.isArray(v) ? v : []; } catch { return []; }
}
function write(list: Entry[]) {
  const f = file();
  if (!existsSync(dirname(f))) mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify(list));
}

/** Idempotent: a second reminder for the same phone changes nothing. */
export function saveReminder(phone: string): void {
  const list = read();
  if (list.some((e) => e.scope === REMINDER_SCOPE && e.phone === phone)) return;
  list.push({ scope: REMINDER_SCOPE, phone, consentAt: new Date().toISOString() });
  write(list);
}
export function removeReminder(phone: string): void {
  const list = read();
  const next = list.filter((e) => !(e.scope === REMINDER_SCOPE && e.phone === phone));
  if (next.length !== list.length) write(next);
}
export function countReminders(): number {
  return read().filter((e) => e.scope === REMINDER_SCOPE).length;
}
