"use client";
import { useState, type FormEvent } from "react";

const CONSENT_TEXT = "I agree to receive text alerts about new HelloDrop Drops in my area. Msg & data rates may apply. Reply STOP to opt out.";

/** Issue #255: "Never miss a Drop" signup. Confirmed state shows only after the API succeeds. */
export function AlertsPanel() {
  if (process.env.NODE_ENV === "production") return null;
  return <AlertsPanelForm />;
}

function AlertsPanelForm() {
  const [area, setArea] = useState("Prosper");
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(""); setBusy(true);
    try {
      const r = await fetch("/api/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ area, phone, consent }) });
      const j = await r.json();
      if (r.ok && j.ok) setDone(j.area); else setError(j.error || "Something went wrong. Please try again.");
    } catch { setError("Something went wrong. Please try again."); }
    setBusy(false);
  }

  return (
    <section id="never-miss" data-testid="alerts-panel" aria-labelledby="alerts-h" className="hd-alerts">
      <svg className="hd-alerts-bell" aria-hidden="true" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="#F93A25" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0"/></svg>
      <h2 id="alerts-h">Never miss a Drop.</h2>
      {done ? (
        <div data-testid="alerts-confirmed" role="status">
          <p><strong>You&apos;re on the list.</strong> We&apos;ve saved your signup for {done} Drop alerts.</p>
          <p className="hd-alerts-fine">Text alerts are not live yet, so nothing has been sent. Text STOP any time to opt out.</p>
        </div>
      ) : (
        <form onSubmit={submit} noValidate>
          <p>Get texts about new Drops near you. No purchase needed.</p>
          <p className="hd-alerts-area" data-testid="alerts-area">Suggested area: {area}, TX{" "}
            <button type="button" className="hd-alerts-change" onClick={() => setChanging((c) => !c)}>Change</button>
          </p>
          {changing && (
            <label>Area
              <select name="area" value={area} onChange={(e) => setArea(e.target.value)}>
                <option>Prosper</option>
                <option>Frisco</option>
              </select>
            </label>
          )}
          <label>Mobile number
            <input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="(555) 123-4567" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <label className="hd-alerts-consent">
            <input name="consent" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>{CONSENT_TEXT}</span>
          </label>
          {error && <p role="alert" data-testid="alerts-error" className="hd-alerts-error">{error}</p>}
          <button type="submit" disabled={busy}>Get Free Drop Alerts</button>
          <p className="hd-alerts-fine">Text alerts are not live yet; we&apos;ll save your signup for launch. By signing up you accept our <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>. Text STOP to opt out.</p>
        </form>
      )}
    </section>
  );
}
