"use client";
import { useEffect, useRef, useState } from "react";
import type { Candidate, CheckedClaim, Proposal, Report } from "../../../lib/hunter/research";
import { UNCONFIRMED_LABEL } from "../../../lib/hunter/labels";

type Resp =
  | { state: "ok"; runId: string; key: string; report: Report }
  | { state: "ambiguous"; runId: string; key: string; candidates: Candidate[] }
  | { state: "not_found" | "unavailable" | "unauthorized" | "bad_request" | "rate_limited"; runId: string; key: string; message: string };

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
const ctl = { minHeight: 44, minWidth: 44, fontSize: 16, padding: "0 12px", fontFamily: "inherit" } as const;
const card = { background: "#fff", border: "1px solid #ddd", borderRadius: 12, padding: 16, margin: "0 0 12px" } as const;

function Claim({ c }: { c: CheckedClaim }) {
  return (
    <li data-testid="claim" data-trusted={c.trusted ? "yes" : "no"} style={{ margin: "6px 0", fontSize: 14, overflowWrap: "anywhere", color: c.trusted ? "#111" : "#8a1c1c" }}>
      <span data-testid="claim-kind" style={{ fontWeight: 700, textTransform: "uppercase", fontSize: 12 }}>{c.kind}</span> {c.text}
      {c.sourceUrl ? <> <a data-testid="claim-source" href={c.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" style={{ display: "inline-flex", alignItems: "center", minHeight: 44, padding: "0 6px", fontWeight: 600 }}>{c.sourceTitle || c.sourceUrl}</a></> : null}
      <span style={{ color: "#555" }}> (retrieved {c.retrievedAt.slice(0, 10)}{c.observedAt ? `, observed ${c.observedAt}` : ""}{c.priceChannel ? `, ${c.priceChannel}` : ""})</span>
      {c.flag && <strong data-testid="claim-flag" style={{ display: "block" }}>{c.flag}</strong>}
    </li>
  );
}

function ProposalCard({ p, claims }: { p: Proposal; claims: CheckedClaim[] }) {
  const by = new Map(claims.map((c) => [c.id, c]));
  return (
    <article data-testid="proposal" style={card}>
      <h3 style={{ margin: "0 0 4px", fontSize: 18 }}>#{p.rank} {p.title}</h3>
      <p data-testid="proposal-unconfirmed" style={{ margin: "0 0 8px", fontWeight: 700, color: "#8a1c1c", fontSize: 14 }}>Unconfirmed</p>
      <p style={{ margin: "0 0 4px", fontSize: 15 }}><span data-testid="proposal-portion">{p.portion}</span> · serves <span data-testid="proposal-serves">{p.serves}</span> · <span data-testid="proposal-price">{usd(p.priceCents)}</span> · quantity <span data-testid="proposal-qty">{p.quantity}</span> · pickup {p.pickupWindow}{p.isFamilyTray ? " · family tray (one offer)" : ""}</p>
      <p style={{ margin: "0 0 8px", fontSize: 15 }}>{p.rationale}</p>
      <h4 style={{ margin: "8px 0 2px", fontSize: 14 }}>Menu evidence (facts)</h4>
      <ul style={{ margin: 0, paddingLeft: 18 }}>{p.menuClaimIds.map((id) => by.get(id)).filter((c): c is CheckedClaim => !!c).map((c) => <Claim key={c.id} c={c} />)}</ul>
      <h4 style={{ margin: "8px 0 2px", fontSize: 14 }}>Assumptions (not facts)</h4>
      <ul data-testid="assumptions" style={{ margin: 0, paddingLeft: 18, fontSize: 14 }}>{p.assumptions.length ? p.assumptions.map((a, i) => <li key={i}>{a}</li>) : <li>None stated.</li>}</ul>
      <h4 style={{ margin: "8px 0 2px", fontSize: 14 }}>Value comparison</h4>
      <p data-testid="value-comparison" data-verified={p.valueComparison.verified ? "yes" : "no"} style={{ margin: 0, fontSize: 14 }}>
        {p.valueComparison.verified ? `Equivalent portion regular price ${usd(p.valueComparison.regularCents)}; difference ${usd(p.valueComparison.savingsCents)}.` : p.valueComparison.note}
      </p>
      <h4 style={{ margin: "8px 0 2px", fontSize: 14 }}>Illustrative economics</h4>
      <p data-testid="economics" style={{ margin: 0, fontSize: 14 }}>
        Illustrative gross {usd(p.economics.grossCents)}. {p.economics.scenarios.map((s) => `${s.feePercent}% fee ${usd(s.feeCents)} → ${usd(s.netCents)}`).join("; ")}. {p.economics.note}
      </p>
      <h4 style={{ margin: "8px 0 2px", fontSize: 14 }}>Risks</h4>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14 }}>{p.risks.map((r, i) => <li key={i}>{r}</li>)}</ul>
      <h4 style={{ margin: "8px 0 2px", fontSize: 14 }}>Questions for the owner</h4>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14 }}>{p.ownerQuestions.map((r, i) => <li key={i}>{r}</li>)}</ul>
    </article>
  );
}

/** Operator-only research screen. The token lives in memory only. Results are session-only (not stored). */
export function HunterView() {
  const [token, setToken] = useState("");
  const [name, setName] = useState("");
  const [cityState, setCityState] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [cands, setCands] = useState<Candidate[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const current = useRef(0); // the latest run; any older response is ignored
  const last = useRef<{ name: string; cityState: string; candidateId?: string } | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setName(q.get("name") ?? ""); setCityState(q.get("cityState") ?? "");
  }, []);

  async function run(req: { name: string; cityState: string; candidateId?: string }) {
    const n = ++current.current;
    last.current = req;
    setBusy(true); setMsg(""); setCands([]); setReport(null);
    const key = `${req.name}|${req.cityState}|${req.candidateId ?? ""}`;
    try {
      const res = await fetch("/api/hunter/research", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ ...req, runId: String(n), key }) });
      const r = (await res.json()) as Resp;
      if (n !== current.current || r.runId !== String(n) || r.key !== key) return; // stale or out-of-order: dropped
      if (r.state === "ok") setReport(r.report);
      else if (r.state === "ambiguous") { setCands(r.candidates); setMsg("More than one restaurant matches. Pick the right one."); }
      else setMsg(r.message);
    } catch {
      if (n === current.current) setMsg("Research is unavailable: the request failed. No data is shown.");
    } finally { if (n === current.current) setBusy(false); }
  }

  return (
    <>
      <h1 style={{ fontSize: 24, margin: "0 0 8px" }}>Hunter research</h1>
      <p style={{ margin: "0 0 12px", fontSize: 14, color: "#333" }}>Operator only. Read-only: this never creates, changes or publishes a Drop and contacts no one.</p>
      <form data-testid="hunter-form" onSubmit={(e) => { e.preventDefault(); void run({ name: name.trim(), cityState: cityState.trim() }); }} style={{ display: "grid", gap: 12, margin: "0 0 16px" }}>
        <label style={{ display: "grid", gap: 4, fontSize: 14 }}>Operator token<input data-testid="hunter-token" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} style={ctl} /></label>
        <label style={{ display: "grid", gap: 4, fontSize: 14 }}>Restaurant name<input data-testid="hunter-name" value={name} onChange={(e) => setName(e.target.value)} style={ctl} /></label>
        <label style={{ display: "grid", gap: 4, fontSize: 14 }}>City and state<input data-testid="hunter-city" placeholder="Prosper, TX" value={cityState} onChange={(e) => setCityState(e.target.value)} style={ctl} /></label>
        <button type="submit" data-testid="hunter-run" style={{ ...ctl, fontWeight: 700, background: "#F93A25", color: "#fff", border: 0, borderRadius: 8, cursor: "pointer" }}>{busy ? "Researching…" : "Research"}</button>
      </form>
      {msg && <p data-testid="hunter-message" role="status" style={{ fontWeight: 600 }}>{msg}</p>}
      {cands.length > 0 && (
        <ul data-testid="hunter-candidates" style={{ listStyle: "none", padding: 0 }}>
          {cands.map((c) => (
            <li key={c.id} style={card}>
              <div data-testid="candidate-label">{c.name} — {c.address}, {c.city}, {c.state}</div>
              <button type="button" data-testid="candidate-pick" disabled={busy} onClick={() => void run({ name, cityState, candidateId: c.id })} style={{ ...ctl, marginTop: 8 }}>This one</button>
            </li>
          ))}
        </ul>
      )}
      {report && (
        <section data-testid="hunter-report" data-source={report.source} data-merchant={report.merchant.name}>
          <h2 style={{ fontSize: 20, margin: "0 0 4px" }}>{report.merchant.name}</h2>
          <p data-testid="report-location" style={{ margin: "0 0 4px", fontSize: 14 }}>{report.merchant.address}, {report.merchant.city}, {report.merchant.state}</p>
          <p data-testid="report-source" style={{ margin: "0 0 4px", fontWeight: 700 }}>{report.source === "live" ? "Live research" : "FIXTURE data — not live research"} · retrieved {report.retrievedAt.slice(0, 10)}</p>
          <p data-testid="report-unconfirmed" style={{ margin: "0 0 12px", fontWeight: 700, color: "#8a1c1c" }}>{UNCONFIRMED_LABEL}</p>
          <p data-testid="report-usage" style={{ margin: "0 0 12px", fontSize: 13, color: "#555" }}>Usage: {report.usage.map((u) => `${u.toolCalls} searches, ${u.inputTokens}+${u.outputTokens} tokens`).join(" / ")}</p>
          {report.insufficiency && <p data-testid="report-insufficient" style={{ fontWeight: 700 }}>{report.insufficiency}</p>}
          {report.proposals.map((p) => <ProposalCard key={p.rank} p={p} claims={report.claims} />)}
          <h3 style={{ fontSize: 16 }}>All sourced claims</h3>
          <ul data-testid="claims" style={{ paddingLeft: 18 }}>{report.claims.map((c) => <Claim key={c.id} c={c} />)}</ul>
          <button type="button" data-testid="hunter-rerun" disabled={busy} onClick={() => last.current && void run(last.current)} style={ctl}>Run again</button>
        </section>
      )}
    </>
  );
}
