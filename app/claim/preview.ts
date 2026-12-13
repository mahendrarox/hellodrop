/**
 * Issue #163 - the browser preview runtime: the claim engine wired to the three doubles (fake gateway, fake OTP,
 * in-memory store persisted to localStorage). Live Stripe / Supabase / SMS wiring is GATED and replaces these three.
 *
 * Nothing here is reachable from the page global: no engine handle, no fixed code, no hardcoded secret. The doubles
 * sit behind interfaces; a test supplies its own `TestSeam` object ONLY in a build made with
 * NEXT_PUBLIC_CLAIM_TEST_SEAM=1 (the e2e server). A shipped build compiles the seam away.
 */
import type { Drop } from "../../lib/drops/drop";
import type { ClaimTerms } from "../../lib/claim/core";
import { FakeGateway, FakeOtp, type IntentRequest, type Outcome, type PaymentGateway } from "../../lib/claim/doubles";
import { ClaimService } from "../../lib/claim/service";
import { MemoryClaimStore, type Order, type StoreSnapshot } from "../../lib/claim/store";
import { CATALOG } from "../../lib/claim/catalog";
import { BrowserBacking } from "../../lib/claim/backing";

export const CLAIMS_KEY = "hellodrop.claims.v1";

/** What a test may inject (e2e build only). The page writes into it; the page never exposes the engine. */
export type TestSeam = {
  drop?: Partial<Drop>;
  terms?: Partial<ClaimTerms>;
  outcome?: Outcome;
  codes?: string[];
  attempts?: Array<{ req: IntentRequest; orderAtCall: Order | undefined }>;
  snapshot?: () => StoreSnapshot;
};
const SEAM_ENABLED = process.env.NEXT_PUBLIC_CLAIM_TEST_SEAM === "1";
export const readSeam = (): TestSeam | undefined => (SEAM_ENABLED ? (window as unknown as { __hdSeam?: TestSeam }).__hdSeam : undefined);

export type Preview = { store: MemoryClaimStore; service: ClaimService; persist: () => void; deliver: () => Promise<void>; session: { phone: string; firstName: string } | null };

/** The published Drop and its approved claim settings, from the shipped catalog only (a test seam may override them in the e2e build). */
export function publishedDrop(id: string | null): { drop: Drop; terms: ClaimTerms } | null {
  const c = CATALOG.find((x) => x.drop.id === id);
  if (!c) return null;
  const seam = readSeam();
  return { drop: { ...c.drop, ...(seam?.drop ?? {}) }, terms: { ...c.terms, ...(seam?.terms ?? {}) } };
}

export async function createPreview(dropId: string | null): Promise<Preview> {
  const now = () => Date.now();
  // every transaction runs under a cross-tab lock on a fresh read of browser storage, so two tabs cannot oversell.
  // This lock never protects inventory across customers' devices, and browser storage is never authoritative payment evidence.
  const store = new MemoryClaimStore(now, new BrowserBacking(CLAIMS_KEY));
  for (const c of CATALOG) { const p = publishedDrop(c.drop.id)!; await store.registerDrop(p.drop, p.terms); }
  void dropId;
  const seam = readSeam();
  const fake = new FakeGateway(now), otp = new FakeOtp(now);
  if (seam) { seam.codes ??= []; seam.attempts ??= []; otp.onSend = (_phone, code) => seam.codes!.push(code); seam.snapshot = () => store.snapshot(); }
  const gateway: PaymentGateway = {
    async createIntent(req) {
      if (seam?.outcome) fake.next = seam.outcome;
      seam?.attempts?.push({ req: structuredClone(req), orderAtCall: await store.getOrder(req.metadata.claimId) });
      return fake.createIntent(req);
    },
  };
  const service = new ClaimService({ store, gateway, otp, now });
  const p: Preview = {
    store, service, session: null,
    // verified identity is never written to browser storage, so nothing read back from it can establish identity
    persist() { /* the store persists inside each transaction */ },
    async deliver() { for (const e of fake.drain()) await service.handleGatewayEvent(e); p.persist(); },
  };
  return p;
}
export type { Drop };
