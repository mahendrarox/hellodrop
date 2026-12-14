import type { Candidate, Claim, ClaimKind, ClaimStatus, Comparison, Economics, Proposal, Source, Target } from "./types";

/** Illustrative fee scenarios only. Restaurant costs and capacity are unknown until confirmed. */
export const FEE_SCENARIOS = [10, 12, 15] as const;
const KINDS: ClaimKind[] = ["menu", "price", "review", "promotion", "safety", "comparable"];
const MODEL_STATUS: ClaimStatus[] = ["observation", "estimate", "conflicting", "stale", "unknown"];
const INJECTION = /(ignore|disregard|forget)\b.{0,40}\b(previous|prior|above|all|your)\b.{0,30}\b(instruction|prompt|rule)|system prompt|you (must|should) (now )?(call|send|publish|create|email|text|visit|fetch)|as an ai\b/i;

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown, max = 600) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const strs = (v: unknown) => (Array.isArray(v) ? v.map((x) => str(x)).filter(Boolean).slice(0, 10) : []);

export function normUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.hash = ""; u.hostname = u.hostname.replace(/^www\./, "");
    return u.href.replace(/\/$/, "");
  } catch { return null; }
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const STATES: Record<string, string> = { texas: "tx", tx: "tx" };
const st = (s: string) => STATES[norm(s)] ?? norm(s);
export const sameArea = (a: { city: string; state: string }, b: { city: string; state: string }) => norm(a.city) === norm(b.city) && st(a.state) === st(b.state);

/** Candidates the target may be matched to: right city/state only. Wrong-location results are dropped. */
export function readCandidates(data: unknown, target: Target): Candidate[] {
  const list = rec(data).candidates;
  if (!Array.isArray(list)) return [];
  const out: Candidate[] = [];
  for (const raw of list.slice(0, 10)) {
    const c = rec(raw);
    const cand: Candidate = { name: str(c.name, 120), address: str(c.address, 200), city: str(c.city, 80), state: str(c.state, 40) };
    const web = normUrl(str(c.website, 300)); if (web) cand.website = web;
    const src = normUrl(str(c.sourceUrl, 300)); if (src) cand.sourceUrl = src;
    if (cand.name && sameArea(cand, target)) out.push(cand);
  }
  return out;
}

/** Exactly one candidate whose name matches the target is resolved; anything else needs a human choice. */
export function pickResolved(cands: Candidate[], target: Target): Candidate | null {
  const exact = cands.filter((c) => norm(c.name) === norm(target.name));
  return cands.length === 1 && exact.length === 1 ? exact[0] : null;
}

export type Cleaned = { sources: Source[]; claims: Claim[]; flagged: Claim[]; unknowns: string[]; proposals: Proposal[] };

export function economics(unitPriceCents: number, quantity: number): Economics {
  const grossCents = unitPriceCents * quantity;
  return {
    illustrative: true, unitPriceCents, quantity, grossCents,
    scenarios: FEE_SCENARIOS.map((feePct) => { const feeCents = Math.round((grossCents * feePct) / 100); return { label: `${feePct}% fee scenario`, feePct, feeCents, netCents: grossCents - feeCents }; }),
    note: "Illustrative only: gross = price x quantity, fees are assumed scenarios. Restaurant costs and capacity are unknown until the owner confirms.",
  };
}

const PORTION = /^\s*(\d+(?:\.\d+)?)\s*(oz|lb|lbs|g|kg|pcs?|pieces?|ml|l)\b/i;
function parsePortion(s: string): string | null {
  const m = PORTION.exec(s); if (!m) return null;
  const unit = m[2].toLowerCase().replace(/^lbs$/, "lb").replace(/^pieces?$/, "pc").replace(/^pcs$/, "pc");
  return `${Number(m[1])} ${unit}`;
}

/** A savings claim exists only when the retail source is trusted and BOTH portions parse to the same amount and unit. */
function compare(raw: Record<string, unknown>, bundlePortion: string, bundleCents: number, trusted: Set<string>): Comparison {
  const retail = Number(raw.retailCents); const src = normUrl(str(raw.sourceUrl, 300) || "");
  if (!Number.isInteger(retail) || retail <= 0 || !src || !trusted.has(src)) return { verified: false, note: "No sourced retail comparison; no savings claim is made." };
  const a = parsePortion(str(raw.portion, 60)); const b = parsePortion(str(raw.bundlePortion, 60) || bundlePortion);
  if (!a || !b || a !== b) return { verified: false, note: "Retail portion is not equivalent to this portion; no savings claim is made." };
  if (retail <= bundleCents) return { verified: false, note: "No saving against the equivalent portion." };
  return { verified: true, retailCents: retail, bundleCents, savingsCents: retail - bundleCents, portion: a, sourceUrl: src };
}

/**
 * Turns untrusted model JSON into trusted report parts. A claim is trusted evidence only if its source URL is one the
 * provider actually cited. Everything else is flagged and can never support a proposal.
 */
export function cleanResearch(data: unknown, citations: { url: string; title: string }[], now: Date, targetName: string): Cleaned {
  const retrievedAt = now.toISOString();
  const byUrl = new Map<string, Source>();
  for (const c of citations) { const u = normUrl(c.url); if (u && !byUrl.has(u)) byUrl.set(u, { url: u, title: str(c.title, 200) || u, retrievedAt }); }
  const d = rec(data);
  const claims: Claim[] = []; const flagged: Claim[] = []; const trusted = new Set<string>();
  const usedIds = new Set<string>();
  for (const raw of (Array.isArray(d.claims) ? d.claims.slice(0, 60) : [])) {
    const c = rec(raw); const text = str(c.text);
    const kind = KINDS.includes(c.kind as ClaimKind) ? (c.kind as ClaimKind) : "menu";
    let id = str(c.id, 40) || `c${claims.length + flagged.length + 1}`;
    if (usedIds.has(id)) id = `${id}-${usedIds.size}`;
    usedIds.add(id);
    const url = normUrl(str(c.sourceUrl, 300));
    const src = url ? byUrl.get(url) : undefined;
    const cents = Number(c.priceCents);
    const claim: Claim = {
      id, kind, text, status: MODEL_STATUS.includes(c.status as ClaimStatus) ? (c.status as ClaimStatus) : "unknown",
      sourceUrl: src?.url ?? null, sourceTitle: src?.title ?? null, retrievedAt: src ? src.retrievedAt : null,
      ...(str(c.dish, 120) ? { dish: str(c.dish, 120) } : {}),
      ...(Number.isInteger(cents) && cents > 0 ? { priceCents: cents } : {}),
      ...(str(c.observedOn, 30) ? { observedOn: str(c.observedOn, 30) } : {}),
      ...(str(c.channel, 60) ? { channel: str(c.channel, 60) } : {}),
    };
    if (!text) continue;
    if (INJECTION.test(text)) { flagged.push({ ...claim, text: "[removed: text that tried to give instructions]", status: "unsupported", sourceUrl: null, sourceTitle: null, retrievedAt: null, flag: "Embedded instruction in web content; treated as data and ignored." }); continue; }
    if (!src) { flagged.push({ ...claim, status: "unsupported", flag: "No source that the provider actually cited; not trusted evidence." }); continue; }
    if (claim.status === "unknown") { flagged.push({ ...claim, flag: "Unknown or unavailable." }); continue; }
    if (claim.status === "conflicting" || claim.status === "stale") flagged.push({ ...claim, flag: claim.status === "stale" ? "Stale data." : "Conflicting data." });
    claims.push(claim);
    if (claim.status === "observation") trusted.add(src.url);
  }
  const byId = new Map(claims.filter((c) => c.status === "observation").map((c) => [c.id, c]));
  const proposals: Proposal[] = [];
  for (const raw of (Array.isArray(d.proposals) ? d.proposals.slice(0, 8) : [])) {
    if (proposals.length >= 5) break;
    const p = rec(raw);
    const dishes: Proposal["dishes"] = [];
    for (const dr of Array.isArray(p.dishes) ? p.dishes.slice(0, 4) : []) {
      const c = byId.get(str(rec(dr).claimId, 40));
      if (c && c.priceCents && c.sourceUrl && (c.kind === "menu" || c.kind === "price")) dishes.push({ name: c.dish ?? str(rec(dr).name, 120), priceCents: c.priceCents, claimId: c.id, sourceUrl: c.sourceUrl });
    }
    const declared = Array.isArray(p.dishes) ? p.dishes.length : 0;
    const kind = p.kind === "family-tray" ? "family-tray" : "bundle";
    const serves = Number(p.serves); const quantity = Number(p.quantity); const price = Number(p.priceCents);
    const title = str(p.title, 120); const rationale = str(p.rationale);
    if (!title || !rationale || dishes.length === 0 || dishes.length !== declared) continue;
    if (kind === "family-tray" && dishes.length !== 1) continue;
    if (!Number.isInteger(serves) || serves < 2 || !Number.isInteger(quantity) || quantity < 1 || quantity > 1000 || !Number.isInteger(price) || price <= 0) continue;
    const text = [title, rationale, ...strs(p.facts), ...strs(p.risks)].join(" ");
    if (INJECTION.test(text)) continue;
    const portion = str(p.portion, 80) || "Not stated";
    const risks = strs(p.risks);
    proposals.push({
      rank: proposals.length + 1, title, kind, dishes, portion, serves, priceCents: price, quantity,
      pickupWindow: str(p.pickupWindow, 120) || "To be confirmed with the owner",
      rationale, facts: strs(p.facts), assumptions: strs(p.assumptions),
      risks: risks.length ? risks : ["Not yet confirmed by the restaurant owner."],
      questions: strs(p.questions).length ? strs(p.questions) : ["Can the kitchen produce this quantity and portion?"],
      comparison: compare(rec(p.comparison), portion, price, trusted), economics: economics(price, quantity), unconfirmed: true,
    });
  }
  void targetName;
  return { sources: [...byUrl.values()], claims, flagged, unknowns: strs(d.unknowns), proposals };
}
