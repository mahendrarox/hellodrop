"use client";
import { useEffect, useState } from "react";
import type { Drop } from "../../lib/drops/drop";
import { openConfirmLink, recordConfirmation, recordRejection } from "../../lib/drops/gates";
import { loadDrops, saveDrop } from "../drops/store";
import { Hero, Pricing, Timing } from "../drops/drop-views";

/** Loading this page only reads. Only the explicit Accept or Decline button records anything. */
export function ConfirmPage() {
  const [drop, setDrop] = useState<Drop | null | undefined>(undefined);
  const [version, setVersion] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [actor, setActor] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const v = q.get("v");
    setVersion(v);
    setDrop(openConfirmLink(loadDrops().find((d) => d.id === q.get("drop")), v).drop ?? null);
  }, []);
  async function act(build: (d: Drop) => Drop) {
    if (!drop) return;
    try {
      const r = await saveDrop(() => build(loadDrops().find((x) => x.id === drop.id) ?? drop), drop.rev, drop.id);
      if (r.ok) { setDrop(r.drop); setMsg("Recorded."); } else setMsg("This offer changed. Nothing was recorded.");
    } catch (e) { setMsg(e instanceof Error ? e.message : "Nothing was recorded."); }
  }
  if (drop === undefined) return null;
  if (drop === null || !version) return <main data-testid="confirm-invalid" style={{ padding: 16 }}>This confirm link is not valid.</main>;
  const inp = { display: "block", minHeight: 44, fontSize: 16, marginBottom: 8, width: "100%", boxSizing: "border-box" } as const;
  return (
    <main data-testid="confirm-page" style={{ maxWidth: 480, margin: "0 auto", padding: 16 }}>
      <h1 style={{ fontSize: 22 }}>{drop.dishName}</h1>
      <p>{drop.restaurant} — {drop.portion}</p>
      <section data-testid="offer-terms" aria-label="The offer you are confirming">
        <Hero drop={drop} />
        <Pricing drop={drop} />
        <Timing drop={drop} />
      </section>
      <label>Your name<input data-testid="confirm-actor" style={inp} value={actor} onChange={(e) => setActor(e.target.value)} /></label>
      <button type="button" data-testid="accept" style={{ minHeight: 44 }} onClick={() => void act((d) => recordConfirmation(d, { actor, channel: "link", offerVersion: version }))}>Accept</button>
      <label>Reason for declining<input data-testid="confirm-reason" style={inp} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <button type="button" data-testid="decline-link" style={{ minHeight: 44 }} onClick={() => void act((d) => recordRejection(d, { actor, channel: "link", reason }))}>Decline</button>
      {msg && <div data-testid="confirm-message" role="status">{msg}</div>}
    </main>
  );
}
