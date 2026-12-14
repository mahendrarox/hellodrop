"use client";
import { useState, type FormEvent } from "react";

export function AlertsPanel() {
  const [state, setState] = useState<"form" | "confirmed" | "opted-out">("form");
  const [error, setError] = useState("");
  const [area, setArea] = useState("Frisco");
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    const r = await fetch("/api/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ area, phone, consent }) });
    const j = (await r.json()) as { ok: boolean; error?: string };
    if (r.ok && j.ok) setState("confirmed"); else setError(j.error || "Refused: could not save your signup.");
  }
  async function optOut() {
    const r = await fetch("/api/alerts", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone }) });
    if (r.ok) setState("opted-out");
  }

  return (
    <section id="drop-alerts" data-testid="drop-alerts" aria-labelledby="alerts-h" className="hd-alerts">
      <h2 id="alerts-h">Never miss a Drop</h2>
      {state === "form" && (
        <form onSubmit={submit} noValidate>
          <label>Area
            <select name="area" value={area} onChange={(e) => setArea(e.target.value)}>
              <option>Prosper</option>
              <option>Frisco</option>
            </select>
          </label>
          <label>Mobile number
            <input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="(214) 555-0123" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <label className="hd-alerts-consent">
            <input name="consent" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>I agree to receive text alerts about new Drops. Msg &amp; data rates may apply. Text STOP to opt out. See <a href="/terms">Terms</a> and <a href="/privacy">Privacy</a>.</span>
          </label>
          {error && <p role="alert" data-testid="alerts-error">{error}</p>}
          <button type="submit">Get Drop Alerts</button>
        </form>
      )}
      {state === "confirmed" && (
        <div data-testid="alerts-confirmed" role="status">
          <p>You&apos;re on the list for {area} Drop Alerts. Text STOP any time to opt out.</p>
          <button type="button" onClick={optOut}>Opt out</button>
        </div>
      )}
      {state === "opted-out" && <p data-testid="alerts-optedout" role="status">You&apos;re opted out. We have removed your number.</p>}
    </section>
  );
}
