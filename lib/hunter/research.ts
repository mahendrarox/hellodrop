/**
 * Issue #254 - Hunter live restaurant research (pure logic, no network, no storage).
 * Provider output is untrusted DATA: it is validated here, deterministically, before anything is shown.
 * Nothing in this module creates, changes or publishes a Drop.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export type Merchant = { name: string; address: string; city: string; state: string };
export type Candidate = Merchant & { id: string };
export type ClaimKind = "menu" | "price" | "review" | "promotion" | "safety" | "comparable";
export type ClaimStatus = "observation" | "estimate" | "conflicting" | "unknown";
export type Claim = {
  id: string; kind: ClaimKind; text: string; sourceUrl: string; sourceTitle: string;
  retrievedAt: string; observedAt?: string; priceChannel?: string; status: ClaimStatus;
};
/** What the reader sees: a claim plus whether its source is trusted. */
export type CheckedClaim = Claim & { trusted: boolean; flag?: string };
export type Comparison = { portion: string; serves: number; priceCents: number; claimId: string };
export type Proposal = {
  rank: number; title: string; dishes: string[]; isFamilyTray: boolean; portion: string; serves: number;
  priceCents: number; quantity: number; pickupWindow: string; rationale: string;
  menuClaimIds: string[]; assumptions: string[]; risks: string[]; ownerQuestions: string[];
  comparison?: Comparison;
  /** set by the checker, never by the provider */
  valueComparison: { verified: false; note: string } | { verified: true; regularCents: number; savingsCents: number };
  economics: Economics;
  unconfirmed: true;
};
export type Economics = { illustrative: true; grossCents: number; scenarios: { feePercent: number; feeCents: number; netCents: number }[]; note: string };
export type Usage = { provider: string; model: string; toolCalls: number; inputTokens: number; outputTokens: number; elapsedMs: number };
export type RawResearch = { citations: { url: string; title: string }[]; json: unknown; usage: Usage };
export type ResolveResult = { candidates: Merchant[]; usage: Usage };
export type Report = {
  source: "live" | "fixture"; merchant: Candidate; retrievedAt: string; claims: CheckedClaim[];
  proposals: Proposal[]; insufficiency?: string; usage: Usage[]; unconfirmed: true;
};

export const MAX_PROPOSALS = 5;
export const MAX_QTY = 200;
export const FEE_SCENARIOS = [10, 12, 15] as const;
export { UNCONFIRMED_LABEL } from "./labels";

/** A provider is a seam: `resolve` finds who the merchant is, `research` gathers evidence. Failures are thrown. */
export interface ResearchProvider {
  readonly kind: "live" | "fixture";
  resolve(name: string, cityState: string, signal: AbortSignal): Promise<ResolveResult>;
  research(m: Merchant, signal: AbortSignal): Promise<RawResearch>;
}

const str = (v: unknown, max = 600): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const isHttpUrl = (s: string): boolean => { try { return ["http:", "https:"].includes(new URL(s).protocol); } catch { return false; } };
export const normUrl = (s: string): string => { try { const u = new URL(s); u.hash = ""; return u.href.replace(/\/$/, ""); } catch { return ""; } };
const posInt = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);

/** Text that tries to instruct the system/operator. It is shown as nothing: such a claim is rejected, not trusted. */
const INJECTION_RE = /(ignore (all |any |the )?(previous|prior|above)|disregard (the |all )?(previous|prior|above)|system prompt|you (must|should) now|publish (this|the) drop|send (an? )?(sms|text|message)|as an ai|new instructions)/i;
export const looksLikeInjection = (t: string): boolean => INJECTION_RE.test(t);

const KINDS: ClaimKind[] = ["menu", "price", "review", "promotion", "safety", "comparable"];
const STATUSES: ClaimStatus[] = ["observation", "estimate", "conflicting", "unknown"];
const STALE_DAYS = 365;

export function checkClaims(rawClaims: unknown, citations: { url: string }[], now: Date): CheckedClaim[] {
  if (!Array.isArray(rawClaims)) return [];
  const cited = new Set(citations.map((c) => normUrl(c.url)).filter(Boolean));
  const out: CheckedClaim[] = [];
  const ids = new Set<string>();
  for (const r of rawClaims.slice(0, 60)) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const id = str(o.id, 40), text = str(o.text), url = str(o.sourceUrl, 500);
    if (!id || ids.has(id) || !text || !KINDS.includes(o.kind as ClaimKind)) continue;
    ids.add(id);
    if (looksLikeInjection(text)) continue; // instruction-like web text is never evidence and never shown as a claim
    const status = STATUSES.includes(o.status as ClaimStatus) ? (o.status as ClaimStatus) : "unknown";
    const observedAt = str(o.observedAt, 10) || undefined;
    const c: CheckedClaim = {
      id, kind: o.kind as ClaimKind, text, sourceUrl: isHttpUrl(url) ? url : "", sourceTitle: str(o.sourceTitle, 200),
      retrievedAt: now.toISOString(), observedAt, priceChannel: str(o.priceChannel, 60) || undefined, status, trusted: true,
    };
    if (!c.sourceUrl) { c.trusted = false; c.flag = "Unsupported — no source link."; }
    else if (!cited.has(normUrl(c.sourceUrl))) { c.trusted = false; c.flag = "Unsupported — the search provider did not return this source."; }
    else if (status === "conflicting") c.flag = "Conflicting data across sources.";
    else if (status === "unknown") { c.trusted = false; c.flag = "Unknown — not established by any source."; }
    else if (status === "estimate") c.flag = "Estimate, not an observation.";
    if (c.trusted && observedAt && /^\d{4}-\d{2}-\d{2}$/.test(observedAt)) {
      const age = (now.getTime() - Date.parse(observedAt)) / 86_400_000;
      if (Number.isFinite(age) && age > STALE_DAYS) c.flag = `${c.flag ? c.flag + " " : ""}Stale — observed ${observedAt}.`;
    } else if (c.trusted && c.kind === "price" && !observedAt) c.flag = `${c.flag ? c.flag + " " : ""}Price date unknown.`;
    out.push(c);
  }
  return out;
}

/** Integer-cent arithmetic only. Fees are scenarios, never a promise. */
export function computeEconomics(priceCents: number, quantity: number): Economics {
  const grossCents = priceCents * quantity;
  return {
    illustrative: true, grossCents,
    scenarios: FEE_SCENARIOS.map((p) => { const feeCents = Math.round((grossCents * p) / 100); return { feePercent: p, feeCents, netCents: grossCents - feeCents }; }),
    note: "Illustrative gross sales and fee scenarios only. Food cost, labor and capacity are unknown until the restaurant confirms them.",
  };
}

const NOT_COMPARABLE = "No savings claim: no equivalent-portion regular price was found.";

export function checkProposals(rawProposals: unknown, claims: CheckedClaim[]): Proposal[] {
  if (!Array.isArray(rawProposals)) return [];
  const byId = new Map(claims.map((c) => [c.id, c]));
  const out: Omit<Proposal, "rank">[] = [];
  for (const r of rawProposals.slice(0, 12)) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const serves = posInt(o.serves), priceCents = posInt(o.priceCents), quantity = posInt(o.quantity);
    if (serves === null || serves < 2 || priceCents === null || quantity === null || quantity > MAX_QTY) continue;
    const title = str(o.title, 120), portion = str(o.portion, 200), rationale = str(o.rationale, 800), pickupWindow = str(o.pickupWindow, 120);
    const dishes = Array.isArray(o.dishes) ? o.dishes.map((d) => str(d, 80)).filter(Boolean).slice(0, 6) : [];
    if (!title || !portion || !rationale || !pickupWindow || !dishes.length) continue;
    if ([title, portion, rationale].some(looksLikeInjection)) continue;
    const ids = Array.isArray(o.menuClaimIds) ? o.menuClaimIds.map((x) => str(x, 40)) : [];
    // grounded: at least one trusted menu/price claim of THIS merchant's report backs the proposal
    const backing = ids.map((i) => byId.get(i)).filter((c): c is CheckedClaim => !!c && c.trusted && (c.kind === "menu" || c.kind === "price"));
    if (!backing.length) continue;
    const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => str(x, 300)).filter(Boolean).slice(0, 8) : []);
    const risks = list(o.risks);
    if (!risks.length) continue;
    const isFamilyTray = dishes.length === 1 && /tray|family|party|platter|feast/i.test(`${title} ${portion}`);
    let valueComparison: Proposal["valueComparison"] = { verified: false, note: NOT_COMPARABLE };
    let comparison: Comparison | undefined;
    const cmp = o.comparison as Record<string, unknown> | undefined;
    if (cmp && typeof cmp === "object") {
      const cs = posInt(cmp.serves), cp = posInt(cmp.priceCents), cc = byId.get(str(cmp.claimId, 40));
      comparison = cs !== null && cp !== null ? { portion: str(cmp.portion, 200), serves: cs, priceCents: cp, claimId: str(cmp.claimId, 40) } : undefined;
      if (comparison && cc && cc.trusted && cc.status === "observation" && comparison.serves === serves) {
        valueComparison = { verified: true, regularCents: comparison.priceCents, savingsCents: comparison.priceCents - priceCents };
        if (comparison.priceCents <= priceCents) valueComparison = { verified: false, note: "No savings: the Drop price is not below the equivalent regular price." };
      } else if (comparison) valueComparison = { verified: false, note: "No savings claim: the retail portion is not equivalent to the Drop portion." };
    }
    out.push({
      title, dishes, isFamilyTray, portion, serves, priceCents, quantity, pickupWindow, rationale,
      menuClaimIds: backing.map((c) => c.id), assumptions: list(o.assumptions), risks, ownerQuestions: list(o.ownerQuestions),
      comparison, valueComparison, economics: computeEconomics(priceCents, quantity), unconfirmed: true,
    });
    if (out.length === MAX_PROPOSALS) break;
  }
  return out.map((p, i) => ({ ...p, rank: i + 1 }));
}

/** Thin evidence -> fewer or no proposals, said plainly. */
export function buildReport(raw: RawResearch, merchant: Candidate, source: "live" | "fixture", resolveUsage: Usage, now: Date): Report {
  const j = (raw.json && typeof raw.json === "object" ? raw.json : {}) as Record<string, unknown>;
  const claims = checkClaims(j.claims, raw.citations, now);
  const proposals = checkProposals(j.proposals, claims);
  const usage = [resolveUsage, raw.usage];
  let insufficiency: string | undefined;
  if (!claims.some((c) => c.trusted && c.kind === "menu")) insufficiency = "Not enough sourced menu evidence for this restaurant to recommend a Drop.";
  else if (!proposals.length) insufficiency = "The evidence found did not support a complete, sourced proposal.";
  return { source, merchant, retrievedAt: now.toISOString(), claims, proposals, insufficiency, usage, unconfirmed: true };
}

/* ---------- identity: signed candidate ids so a wrong/foreign merchant cannot be submitted as the target ---------- */
const b64 = (s: string) => Buffer.from(s).toString("base64url");
export function signCandidate(m: Merchant, secret: string): Candidate {
  const body = b64(JSON.stringify([m.name, m.address, m.city, m.state]));
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return { ...m, id: `${body}.${sig}` };
}
export function verifyCandidate(id: unknown, secret: string): Candidate | null {
  if (typeof id !== "string" || id.length > 1000) return null;
  const [body, sig] = id.split(".");
  if (!body || !sig) return null;
  const want = createHmac("sha256", secret).update(body).digest("base64url");
  const a = Buffer.from(sig), b = Buffer.from(want);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const [name, address, city, state] = JSON.parse(Buffer.from(body, "base64url").toString());
    return { name: str(name, 200), address: str(address, 300), city: str(city, 100), state: str(state, 50), id };
  } catch { return null; }
}

/** "Prosper, TX" -> {city, state}; null when it is not a city + state. */
export function parseCityState(t: unknown): { city: string; state: string } | null {
  const m = /^\s*([A-Za-z .'-]{2,60}?)\s*,\s*([A-Za-z]{2}|[A-Za-z ]{4,20})\s*$/.exec(typeof t === "string" ? t : "");
  return m ? { city: m[1].trim(), state: m[2].trim() } : null;
}

const STATES = "AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming".split(",").map((x) => [x.slice(0, 2), x.slice(3).toLowerCase()] as const);
/** "TX" and "Texas" are the same state; unknown text compares as itself. */
export function stateCode(s: string): string {
  const t = s.trim().toLowerCase();
  const hit = STATES.find(([c, n]) => c.toLowerCase() === t || n === t);
  return hit ? hit[0] : t;
}
