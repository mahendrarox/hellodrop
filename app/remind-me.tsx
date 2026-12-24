"use client";
import { useEffect, useState, type FormEvent } from "react";
import { REMINDER_CONSENT_TEXT, REMINDER_SCOPE } from "../lib/alerts/reminders-shared";

const KEY = "hd-reminder-phone";

/** Issue #260: Remind me on the Drop page. Confirmed only after server success.
 *  Reminder interest only: no text message is sent until a messaging backend exists. */
export function RemindMe(props: { home?: boolean }) {
  if (process.env.NODE_ENV === "production") return null;
  return <RemindMeForm {...props} />;
}

function RemindMeForm({ home = false }: { home?: boolean }) {
  const [saved, setSaved] = useState(false);
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { try { setSaved(!!localStorage.getItem(KEY)); } catch {} }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(""); setBusy(true);
    try {
      const r = await fetch("/api/reminders", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ scope: REMINDER_SCOPE, phone, consent }) });
      const j = await r.json();
      setBusy(false);
      if (r.ok && j.ok) {
        setSaved(true); try { localStorage.setItem(KEY, "1"); } catch {}
        setPhone(""); setConsent(false); setOpen(false);
        return;
      }
      setError(j.error || "Something went wrong. Please try again.");
    } catch { setBusy(false); setError("Something went wrong. Please try again."); }
  }

  return (
    <div data-testid="remind-me" className="hd-remind">
      {saved ? (
        <p data-testid="remind-confirmed" role="status">Reminder saved. Text reminders are not live yet, so nothing will be sent for now.</p>
      ) : (
        <button type="button" className="hd-remind-btn" onClick={() => { setError(""); setOpen(true); }}>{home ? "Remind me about this Drop" : "Remind me"}</button>
      )}
      {home && !saved && <p className="hd-remind-note">One-time reminder only.</p>}
      {open && !saved && (
        <div role="dialog" aria-modal="true" aria-labelledby="rm-h" data-testid="remind-sheet" className="hd-dl-sheet">
          <h3 id="rm-h">Remind me about this Drop</h3>
          <form onSubmit={submit} noValidate>
            <p>Tell us you want a reminder for Drop #1. Text reminders are not live yet; we’ll save your interest only.</p>
            <label>Mobile number
              <input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="(555) 123-4567" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </label>
            <label className="hd-dl-consent">
              <input name="consent" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>{REMINDER_CONSENT_TEXT}</span>
            </label>
            {error && <p role="alert" data-testid="remind-error">{error}</p>}
            <button type="submit" disabled={busy}>Save my reminder</button>
            <p className="hd-dl-fine">By continuing you accept our <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.</p>
          </form>
          <button type="button" onClick={() => setOpen(false)}>Close</button>
        </div>
      )}
    </div>
  );
}
