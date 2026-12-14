"use client";
import { useEffect, useState, type FormEvent } from "react";
import { REMINDER_CONSENT_TEXT, REMINDER_SCOPE } from "../lib/alerts/reminders-shared";

const KEY = "hd-reminder-phone";

/** Issue #260: Remind me for Drop #1. Reminder interest only: no text is sent (no messaging backend yet).
 *  "Reminder saved" shows only after server success. */
export function RemindMe() {
  const [savedPhone, setSavedPhone] = useState("");
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { try { setSavedPhone(localStorage.getItem(KEY) || ""); } catch {} }, []);

  async function call(method: "POST" | "DELETE", p: string) {
    setError(""); setBusy(true);
    try {
      const r = await fetch("/api/reminders", { method, headers: { "content-type": "application/json" },
        body: JSON.stringify({ scope: REMINDER_SCOPE, phone: p, consent }) });
      const j = await r.json();
      setBusy(false);
      if (r.ok && j.ok) return true;
      setError(j.error || "Something went wrong. Please try again.");
    } catch { setBusy(false); setError("Something went wrong. Please try again."); }
    return false;
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (await call("POST", phone)) {
      setSavedPhone(phone);
      try { localStorage.setItem(KEY, phone); } catch {}
      setPhone(""); setConsent(false); setOpen(false);
    }
  }
  async function remove() {
    if (await call("DELETE", savedPhone)) {
      setSavedPhone("");
      try { localStorage.removeItem(KEY); } catch {}
      setOpen(false);
    }
  }
  const saved = !!savedPhone;
  return (
    <div data-testid="remind-me" className="hd-remind">
      <button type="button" className="hd-remind-btn" disabled={busy}
        onClick={() => { setError(""); setOpen(true); }}>
        {saved ? "Reminder saved" : "Remind me"}
      </button>
      <p className="hd-fine">Reminder interest only for now. No text is sent yet.</p>
      {open && (
        <div role="dialog" aria-modal="true" aria-labelledby="rm-h" data-testid="remind-sheet" className="hd-dl-sheet">
          <h3 id="rm-h">{saved ? "Your reminder" : "Remind me about Drop #1"}</h3>
          {saved ? (
            <>
              <p>Your reminder interest for Drop #1 (Thu, Dec 17, 5–8 PM) is saved. Text reminders are not live yet, so nothing has been sent.</p>
              {error && <p role="alert" data-testid="remind-error">{error}</p>}
              <button type="button" onClick={remove} disabled={busy}>Remove my reminder</button>
            </>
          ) : (
            <form onSubmit={save} noValidate>
              <p>Save your interest in Drop #1 (Thu, Dec 17, 5–8 PM). Text reminders are not live yet; nothing will be sent.</p>
              <label>Mobile number
                <input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="(555) 123-4567" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </label>
              <label className="hd-dl-consent">
                <input name="consent" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                <span>{REMINDER_CONSENT_TEXT}</span>
              </label>
              {error && <p role="alert" data-testid="remind-error">{error}</p>}
              <button type="submit" disabled={busy}>Save my reminder</button>
            </form>
          )}
          <button type="button" onClick={() => setOpen(false)}>Close</button>
        </div>
      )}
    </div>
  );
}
