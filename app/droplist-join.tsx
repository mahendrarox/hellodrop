"use client";
import { useEffect, useState, type FormEvent } from "react";
import { DropListBanner } from "./drop-list-banner";
import { DROPLIST_CONSENT_TEXT, DROPLIST_SCOPE } from "../lib/alerts/droplist-shared";

const KEY = "hd-droplist-phone";
const NAME = "Fuzzy's Taco Shop";

/** Issue #258: heart Join DropList banner + signup sheet. "On the DropList" only after server success. */
export function DropListJoin() {
  if (process.env.NODE_ENV === "production") return null;
  return <DropListJoinForm />;
}

function DropListJoinForm() {
  const [joinedPhone, setJoinedPhone] = useState("");
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { try { setJoinedPhone(localStorage.getItem(KEY) || ""); } catch {} }, []);

  async function call(method: "POST" | "DELETE", p: string) {
    setError(""); setBusy(true);
    try {
      const r = await fetch("/api/droplist", { method, headers: { "content-type": "application/json" },
        body: JSON.stringify({ scope: DROPLIST_SCOPE, phone: p, consent }) });
      const j = await r.json();
      setBusy(false);
      if (r.ok && j.ok) return true;
      setError(j.error || "Something went wrong. Please try again.");
    } catch { setBusy(false); setError("Something went wrong. Please try again."); }
    return false;
  }
  async function join(e: FormEvent) {
    e.preventDefault();
    if (await call("POST", phone)) {
      setJoinedPhone(phone);
      try { localStorage.setItem(KEY, phone); } catch {}
      setPhone(""); setConsent(false); setOpen(false);
    }
  }
  async function leave() {
    if (await call("DELETE", joinedPhone)) {
      setJoinedPhone("");
      try { localStorage.removeItem(KEY); } catch {}
      setOpen(false);
    }
  }
  const joined = !!joinedPhone;
  return (
    <div data-testid="droplist-join" className="hd-dl-wrap">
      <DropListBanner locationName={NAME} state={joined ? "joined" : "invite"} pending={busy}
        title={joined ? "You’re on the list" : undefined}
        detail={joined ? "Future Drops only. Manage anytime." : undefined}
        onAction={() => { setError(""); setOpen(true); }} />
      {open && (
        <div role="dialog" aria-modal="true" aria-labelledby="dl-h" data-testid="droplist-sheet" className="hd-dl-sheet">
          <h3 id="dl-h">{joined ? "Your DropList" : `Join ${NAME}’s DropList`}</h3>
          {joined ? (
            <>
              <p>You’re on the DropList for future Drops. Text alerts are not live yet, so nothing has been sent.</p>
              {error && <p role="alert" data-testid="droplist-error">{error}</p>}
              <button type="button" onClick={leave} disabled={busy}>Leave the DropList</button>
            </>
          ) : (
            <form onSubmit={join} noValidate>
              <p>Get told about this restaurant’s future Drops. Nothing is promised for Drop #1.</p>
              <label>Mobile number
                <input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="(555) 123-4567" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </label>
              <label className="hd-dl-consent">
                <input name="consent" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                <span>{DROPLIST_CONSENT_TEXT}</span>
              </label>
              {error && <p role="alert" data-testid="droplist-error">{error}</p>}
              <button type="submit" disabled={busy}>Join DropList</button>
              <p className="hd-dl-fine">Text alerts are not live yet; we’ll save your signup. By joining you accept our <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.</p>
            </form>
          )}
          <button type="button" onClick={() => setOpen(false)}>Close</button>
        </div>
      )}
    </div>
  );
}
