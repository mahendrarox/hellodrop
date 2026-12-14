import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const AREAS = ["Prosper", "Frisco"] as const;
export const REFUSAL_PHONE = "Refused: enter a valid 10-digit US mobile number.";
export const REFUSAL_CONSENT = "Refused: check the box to agree to receive Drop Alerts texts.";
export const REFUSAL_AREA = "Refused: choose Prosper or Frisco.";

/** Persistence: a JSON-lines file (no database yet). ALERTS_FILE overrides; default is the OS temp dir, which is NOT durable on serverless hosts. */
export const alertsFile = () => process.env.ALERTS_FILE || join(tmpdir(), "hellodrop-alerts.jsonl");

export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let d = raw.replace(/[\s().-]/g, "");
  if (!/^\+?\d+$/.test(d)) return null;
  d = d.replace(/^\+/, "");
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? d : null;
}

type Rec = { phone: string; area: string; consentAt: string };
const read = (): Rec[] => {
  const f = alertsFile();
  if (!existsSync(f)) return [];
  return readFileSync(f, "utf8").split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l) as Rec]; } catch { return []; } });
};

export function validateSignup(b: Record<string, unknown>): { error: string } | { phone: string; area: string } {
  const phone = normalizePhone(b.phone);
  if (!phone) return { error: REFUSAL_PHONE };
  if (b.consent !== true) return { error: REFUSAL_CONSENT };
  if (typeof b.area !== "string" || !(AREAS as readonly string[]).includes(b.area)) return { error: REFUSAL_AREA };
  return { phone, area: b.area };
}

function write(recs: Rec[]): void {
  const f = alertsFile(), tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, recs.map((r) => JSON.stringify(r) + "\n").join(""));
  renameSync(tmp, f); // atomic replace: a concurrent reader never sees a half-written file
}

export function saveSignup(phone: string, area: string): void {
  const rest = read().filter((r) => r.phone !== phone);
  write([...rest, { phone, area, consentAt: new Date().toISOString() }]);
}

export function optOut(phone: string): boolean {
  const all = read();
  if (!all.some((r) => r.phone === phone)) return false;
  write(all.filter((r) => r.phone !== phone));
  return true;
}
