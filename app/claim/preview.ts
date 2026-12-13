/**
 * Issue #158 - the browser preview runtime: the claim engine wired to the three doubles (fake gateway, fake OTP,
 * in-memory store persisted to localStorage). Live Stripe / Supabase / SMS wiring is GATED and replaces these three.
 * `window.__hd` exposes the doubles so a test can choose the gateway outcome; nothing here can move money or send SMS.
 */
import type { Drop } from "../../lib/drops/drop";
import type { ClaimTerms } from "../../lib/claim/core";
import { FakeGateway, FakeOtp } from "../../lib/claim/doubles";
import { ClaimService } from "../../lib/claim/service";
import { MemoryClaimStore } from "../../lib/claim/store";

export const CLAIMS_KEY = "hellodrop.claims.v1";
export const TERMS_KEY = "hellodrop.claimterms.v1";
export const SESSION_KEY = "hellodrop.claim.session.v1";
/** PROPOSED defaults for Drop #1 (UC-404 cap 3, UC-405 hold 10 min). Mahendra confirms before the Drop sells; a Drop's own terms override. */
export const PROPOSED_TERMS: ClaimTerms = { perCustomerCap: 3, holdMinutes: 10, city: "Farmers Branch", zips: ["75234", "75244"] };

export type Preview = { store: MemoryClaimStore; gateway: FakeGateway; otp: FakeOtp; service: ClaimService; autoDeliver: boolean; persist: () => void; deliver: () => Promise<void>; session: { phone: string; firstName: string } | null };

export function createPreview(): Preview {
  const now = () => Date.now();
  const store = new MemoryClaimStore(now);
  try { const raw = localStorage.getItem(CLAIMS_KEY); if (raw) store.restore(JSON.parse(raw)); } catch { /* start empty */ }
  const gateway = new FakeGateway(now), otp = new FakeOtp(now);
  const service = new ClaimService({ store, gateway, otp, now, secret: "preview-secret-not-for-production" });
  let session: Preview["session"] = null;
  try { const s = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null"); if (s) { if (s.phone && s.firstName) session = { phone: s.phone, firstName: s.firstName }; service.restoreSession(s.hashes ?? []); } } catch { /* none */ }
  const p: Preview = {
    store, gateway, otp, service, autoDeliver: true, session,
    persist() { localStorage.setItem(CLAIMS_KEY, JSON.stringify(store.snapshot())); sessionStorage.setItem(SESSION_KEY, JSON.stringify({ ...(p.session ?? {}), hashes: service.sessionHashes() })); },
    async deliver() { for (const e of gateway.drain()) await service.handleGatewayEvent(e); p.persist(); },
  };
  (window as unknown as { __hd: Preview }).__hd = p;
  return p;
}

export function loadClaimTerms(dropId: string): ClaimTerms {
  try { const all = JSON.parse(localStorage.getItem(TERMS_KEY) || "{}") as Record<string, ClaimTerms>; return all[dropId] ?? PROPOSED_TERMS; } catch { return PROPOSED_TERMS; }
}
export type { Drop };
