import { assertStartupSafety } from "../env/guards";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// Only server entry points import this module. No request data participates.
export function serverNow(env: Record<string, string | undefined> = process.env): number {
  const raw = env.HELLODROP_E2E_NOW;
  const marker = env.HELLODROP_E2E_CLOCK;
  if (Object.keys(env).some(k => /^NEXT_PUBLIC_.*E2E_(CLOCK|NOW)$/.test(k)))
    throw new Error("Public clock override refused");
  if (raw === undefined && marker === undefined) return Date.now();
  const dir = dirname(env.REMINDERS_FILE ?? "");
  const ms = Date.parse(raw ?? "");
  if (marker !== "managed-loopback" || !Number.isFinite(ms) ||
      new Date(ms).toISOString() !== raw || !/^\d{4}-/.test(raw) ||
      env.VERCEL !== undefined || env.VERCEL_ENV !== undefined || env.VERCEL_URL !== undefined ||
      env.E2E_BASE_URL !== undefined || env.LIVE_PAYMENTS !== "off" ||
      env.STRIPE_SECRET_KEY !== "sk_test_e2e_placeholder" ||
      env.NEXT_PUBLIC_SUPABASE_URL !== "https://stagingprojectref.supabase.co" ||
      Object.entries(env).some(([k,v]) => /_ALLOW_.*SMS$/.test(k) && v === "true") ||
      dirname(dir) !== tmpdir() || !/^hellodrop-e2e-[a-zA-Z0-9]{6}$/.test(dir.slice(tmpdir().length+1)) ||
      env.REMINDERS_FILE !== join(dir,"reminders.json") ||
      env.ALERTS_FILE !== join(dir,"alerts.jsonl") || env.DROPLIST_FILE !== join(dir,"droplist.json") ||
      assertStartupSafety(env).environment !== "staging")
    throw new Error("Unsafe or invalid E2E clock");
  return ms;
}
