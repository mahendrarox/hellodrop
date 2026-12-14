"use client";
import { useEffect, useRef, useState } from "react";
import type { Candidate, Claim, ResearchResponse, Target } from "../../../lib/hunter/research/types";

const ctl = { minHeight: 44, minWidth: 44, fontSize: 15, padding: "0 12px", fontFamily: "inherit" } as const;
const card = { background: "#fff", border: "1px solid #ddd", borderRadius: 12, padding: 16, minWidth: 0, overflowWrap: "anywhere" } as const;
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
const link = { display: "inline-flex", alignItems: "center", minHeight: 44, fontSize: 15, fontWeight: 600 } as const;

function Cite({ c }: { c: Claim }) {
  return c.sourceUrl
    ? <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer" data-testid="citation" style={link}>{c.sourceTitle ?? c.sourceUrl}</a>
    : <strong data-testid="no-citation"> (no source)</strong>;
}

/** Studio Hunter research: read-only. Nothing here creates or changes a Drop. */
export function HunterResearchView() {
  const [token, setToken] = useState("");
  const [t, setT] = useState<Target>({ name: "", city: "", state: "" });
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ResearchResponse | null>(null);
  const run = useRef(0);
  const ctrl = useRef<AbortController | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const name = q.get("name"); const city = q.get("city"); const state = q.get("state");
    if (name && city && state) setT({ name, city, state });
  }, []);

  async function start(selected?: Candidate) {
    ctrl.current?.abort(); // a newer run supersedes an older one
    const id = ++run.current;
    const target = { ...t };
    const ac = new AbortController(); ctrl.current = ac;
    setBusy(true); setRes(null);
    let out: ResearchResponse;
    try {
      const r = await fetch("/api/hunter/research", {
        method: "POST", signal: ac.signal,
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...target, selected, runId: String(id) }),
      });
      out = (await r.json()) as ResearchResponse;
    } catch {
      if (id !== run.current) return;
      out = { state: "unavailable", runId: String(id), reason: "provider-error", message: "Research could not be reached." };
    }
    // Reject stale / out-of-order results: only the current run may set the report.
    if (id !== run.current || ("runId" in out && out.runId !== "" && out.runId !== String(id))) return;
    setRes(out); setBusy(false);
  }

  const set = (k: keyof Target, v: string) => { run.current++; ctrl.current?.abort(); setBusy(false); setRes(null); setT((x) => ({ ...x, [k]: v })); };
  const ready = t.name.trim() && t.city.trim() && t.state.trim() && token;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <section aria-label="Hunter research" style={{ ...card, display: "grid", gap: 12 }}>
        <h1 style={{ fontSize: 22, margin: 0 }}>Hunter research</h1>
        <p style={{ margin: 0, fontSize: 14 }}>Read-only. Recommendations are <strong>unconfirmed</strong>; nothing is drafted, contacted or published.</p>
        <label style={{ display: "grid", gap: 4, fontSize: 14 }}>Operator token
          <input data-testid="hr-token" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} style={ctl} />
        </label>
        <label style={{ display: "grid", gap: 4, fontSize: 14 }}>Restaurant name
          <input data-testid="hr-name" value={t.name} onChange={(e) => set("name", e.target.value)} style={ctl} />
        </label>
        <label style={{ display: "grid", gap: 4, fontSize: 14 }}>City
          <input data-testid="hr-city" value={t.city} onChange={(e) => set("city", e.target.value)} style={ctl} />
        </label>
        <label style={{ display: "grid", gap: 4, fontSize: 14 }}>State
          <input data-testid="hr-state" value={t.state} onChange={(e) => set("state", e.target.value)} style={ctl} />
        </label>
        <button type="button" data-testid="hr-run" disabled={!ready || busy} onClick={() => start()} style={{ ...ctl, background: "#000", color: "#fff", border: 0, borderRadius: 8 }}>
          {res ? "Rerun research" : "Research this restaurant"}
        </button>
        {busy && <p data-testid="hr-busy" style={{ margin: 0 }}>Researching…</p>}
      </section>

      {res && res.state !== "ok" && (
        <section data-testid="hr-result" data-state={res.state} style={card}>
          {res.state === "ambiguous" && (
            <>
              <p style={{ marginTop: 0 }}>More than one restaurant matches. Choose the right one; nothing is researched until you do.</p>
              {res.candidates.map((c) => (
                <button key={c.address} type="button" data-testid="hr-candidate" onClick={() => start(c)} style={{ ...ctl, display: "block", margin: "0 0 8px", textAlign: "left" }}>
                  {c.name} — {c.address}, {c.city}, {c.state}
                </button>
              ))}
            </>
          )}
          {res.state === "not-found" && <p style={{ margin: 0 }}>No restaurant by that name was found in {res.target.city}, {res.target.state}.</p>}
          {res.state === "unavailable" && <p style={{ margin: 0 }}>Research unavailable ({res.reason}): {res.message}</p>}
          {res.state === "rejected" && <p style={{ margin: 0 }}>{res.message}</p>}
        </section>
      )}

      {res?.state === "ok" && (
        <section data-testid="hr-report" data-mode={res.mode} data-run={res.runId} style={{ display: "grid", gap: 12 }}>
          <div style={card}>
            <h2 style={{ fontSize: 18, margin: "0 0 8px" }} data-testid="hr-resolved">{res.resolved.name} — {res.resolved.address}, {res.resolved.city}, {res.resolved.state}</h2>
            <p data-testid="hr-unconfirmed" style={{ margin: 0, fontWeight: 700 }}>UNCONFIRMED — recommendations only. The owner has not agreed to anything.</p>
            <p style={{ margin: "8px 0 0", fontSize: 14 }} data-testid="hr-meta">
              {res.mode === "fixture" ? "FIXTURE DATA (not live research)" : "Live research"} · {res.env} · {res.generatedAt} · session-only (not saved) · {res.usage.model}, {res.usage.toolCalls} searches, {res.usage.inputTokens + res.usage.outputTokens} tokens
            </p>
          </div>
          {res.insufficiency && <div data-testid="hr-insufficient" style={card}>{res.insufficiency}</div>}
          {res.proposals.map((p) => (
            <article key={p.rank} data-testid="hr-proposal" style={card}>
              <h3 style={{ margin: "0 0 8px", fontSize: 17 }}>#{p.rank} {p.title} <small>({p.kind === "family-tray" ? "family tray, one SKU" : "bundle"})</small></h3>
              <p style={{ margin: "0 0 8px" }}>{p.rationale}</p>
              <p style={{ margin: "0 0 8px" }}>Serves {p.serves} · {p.portion} · {usd(p.priceCents)} · quantity {p.quantity} · pickup {p.pickupWindow}</p>
              <p style={{ margin: 0 }}><strong>Menu evidence:</strong></p>
              <ul style={{ margin: "0 0 8px" }}>{p.dishes.map((d) => (
                <li key={d.claimId}>{d.name} {usd(d.priceCents)} <a href={d.sourceUrl} target="_blank" rel="noopener noreferrer" data-testid="citation" style={link}>source</a></li>
              ))}</ul>
              <p style={{ margin: 0 }}><strong>Facts</strong></p><ul style={{ margin: "0 0 8px" }}>{p.facts.map((x) => <li key={x}>{x}</li>)}</ul>
              <p style={{ margin: 0 }}><strong>Assumptions (not facts)</strong></p><ul style={{ margin: "0 0 8px" }}>{p.assumptions.map((x) => <li key={x}>{x}</li>)}</ul>
              <p style={{ margin: 0 }}><strong>Risks</strong></p><ul style={{ margin: "0 0 8px" }}>{p.risks.map((x) => <li key={x}>{x}</li>)}</ul>
              <p style={{ margin: 0 }}><strong>Questions for the owner</strong></p><ul style={{ margin: "0 0 8px" }}>{p.questions.map((x) => <li key={x}>{x}</li>)}</ul>
              <p data-testid="hr-comparison" data-verified={p.comparison.verified} style={{ margin: "0 0 8px" }}>
                {p.comparison.verified ? `Verified saving: ${usd(p.comparison.savingsCents)} vs ${usd(p.comparison.retailCents)} for the same ${p.comparison.portion}.` : p.comparison.note}
              </p>
              <p data-testid="hr-economics" style={{ margin: 0, fontSize: 14 }}>
                Illustrative gross {usd(p.economics.grossCents)} ({usd(p.economics.unitPriceCents)} × {p.economics.quantity}).{" "}
                {p.economics.scenarios.map((s) => `${s.label}: net ${usd(s.netCents)}`).join("; ")}. {p.economics.note}
              </p>
            </article>
          ))}
          <div style={card} data-testid="hr-evidence">
            <h3 style={{ margin: "0 0 8px", fontSize: 17 }}>Evidence</h3>
            <ul style={{ margin: 0, paddingLeft: 18 }}>{res.claims.map((c) => (
              <li key={c.id} data-testid="hr-claim" data-status={c.status}>[{c.kind}, {c.status}] {c.text}{c.priceCents ? ` (${usd(c.priceCents)}${c.channel ? `, ${c.channel}` : ""}${c.observedOn ? `, ${c.observedOn}` : ""})` : ""} <Cite c={c} /></li>
            ))}</ul>
            <h3 style={{ margin: "12px 0 8px", fontSize: 17 }}>Flagged — not trusted evidence</h3>
            <ul style={{ margin: 0, paddingLeft: 18 }}>{res.flagged.map((c) => (
              <li key={c.id} data-testid="hr-flagged" data-status={c.status}>[{c.kind}, {c.status}] {c.text} — {c.flag}</li>
            ))}</ul>
            {res.unknowns.length > 0 && <p data-testid="hr-unknowns">Unknown: {res.unknowns.join("; ")}</p>}
            <h3 style={{ margin: "12px 0 8px", fontSize: 17 }}>Sources (retrieved {res.generatedAt.slice(0, 10)})</h3>
            <ul style={{ margin: 0, paddingLeft: 18 }}>{res.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer" style={link}>{s.title}</a></li>)}</ul>
          </div>
        </section>
      )}
    </div>
  );
}
