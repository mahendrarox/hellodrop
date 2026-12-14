"use client";
/** Issue #253: DropList heart banner, reminder and local-alerts signups.
 *  "Confirmed" UI states appear only after the server answers ok. Consent is never prechecked. */
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { DropListBanner } from "./drop-list-banner";
import "./droplist-ui.css";

export const AREAS = ["Dallas", "Farmers Branch", "Plano", "Frisco", "Irving", "Fort Worth"];
export const PHONE_NOTICE = "Enter a valid 10-digit US mobile number.";
type Kind = "droplist" | "reminder" | "alerts";
type Rec = { phone: string; area?: string };
const KEY = "hd-signups";
const COPY: Record<Kind, { title: string; consent: string; done: string; button: string }> = {
  droplist: { title: "Join the DropList", button: "Join DropList", done: "On the DropList",
    consent: "I agree to receive text messages about this restaurant's future Drops. Msg & data rates may apply. Reply STOP to opt out." },
  reminder: { title: "Remind me about this Drop", button: "Remind me", done: "Reminder set",
    consent: "I agree to receive one text reminder about this Drop. Msg & data rates may apply. Reply STOP to opt out." },
  alerts: { title: "Get Drop Alerts", button: "Get alerts", done: "Alerts on",
    consent: "I agree to receive text alerts about new Drops in my area. Msg & data rates may apply. Reply STOP to opt out." },
};
const read = (): Partial<Record<Kind, Rec>> => { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; } };

/** Remembered (server-confirmed) signups for this browser, shared across components. */
function useSignup(kind: Kind) {
  const [rec, setRec] = useState<Rec | null>(null);
  const sync = useCallback(() => setRec(read()[kind] ?? null), [kind]);
  useEffect(() => { sync(); window.addEventListener("hd-signups", sync); return () => window.removeEventListener("hd-signups", sync); }, [sync]);
  const save = (r: Rec | null) => {
    const all = read(); if (r) all[kind] = r; else delete all[kind];
    try { localStorage.setItem(KEY, JSON.stringify(all)); } catch {}
    window.dispatchEvent(new Event("hd-signups"));
  };
  return [rec, save] as const;
}

async function call(body: object): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await fetch("/api/droplist", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return await r.json();
  } catch { return { ok: false, error: "We couldn't reach the server. Please try again." }; }
}

function Form({ kind, rec, onSaved, onClose, inline }: { kind: Kind; rec: Rec | null; onSaved: (r: Rec | null) => void; onClose?: () => void; inline?: boolean }) {
  const c = COPY[kind];
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [area, setArea] = useState(rec?.area ?? AREAS[0]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const extra = kind === "alerts" ? { area } : {};
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setMsg(null);
    const res = await call({ action: "join", kind, phone, consent, ...extra });
    setBusy(false);
    if (res.ok) { onSaved({ phone, ...(kind === "alerts" ? { area } : {}) }); setMsg({ ok: true, text: c.done }); setPhone(""); setConsent(false); }
    else setMsg({ ok: false, text: res.error || "Something went wrong." });
  }
  async function stop() {
    if (!rec || busy) return;
    setBusy(true); setMsg(null);
    const res = await call({ action: "optout", kind, phone: rec.phone });
    setBusy(false);
    if (res.ok) { onSaved(null); setMsg({ ok: true, text: "You’re opted out. Nothing more will be sent." }); }
    else setMsg({ ok: false, text: res.error || "Something went wrong." });
  }
  return <form className="hd-su-form" onSubmit={submit} noValidate data-kind={kind}>
    {rec && <p className="hd-su-state" data-testid={`state-${kind}`}>{c.done}{rec.area ? ` — ${rec.area}` : ""}</p>}
    {kind === "alerts" && <label className="hd-su-field">Area
      <select value={area} onChange={(e) => setArea(e.target.value)} name="area">{AREAS.map((a) => <option key={a}>{a}</option>)}</select></label>}
    <label className="hd-su-field">Mobile number
      <input type="tel" inputMode="tel" autoComplete="tel" name="phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(214) 555-0123" /></label>
    <label className="hd-su-consent"><input type="checkbox" name="consent" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>{c.consent}</span></label>
    <p className="hd-su-legal">See our <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.</p>
    <div role="status" aria-live="polite" className="hd-su-msg" data-ok={msg?.ok ? "1" : "0"} data-testid="signup-message">{msg?.text}</div>
    <div className="hd-su-actions">
      <button type="submit" className="hd-su-primary" disabled={busy} aria-busy={busy}>{rec ? "Update" : c.button}</button>
      {rec && <button type="button" className="hd-su-secondary" onClick={stop} disabled={busy}>{kind === "alerts" ? "Stop alerts" : "Opt out"}</button>}
      {!inline && <button type="button" className="hd-su-secondary" onClick={onClose}>Close</button>}
    </div>
  </form>;
}

function Sheet({ kind, rec, onSaved, onClose }: { kind: Kind; rec: Rec | null; onSaved: (r: Rec | null) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("input,select")?.focus();
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return <div className="hd-su-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
    <div className="hd-su-sheet" role="dialog" aria-modal="true" aria-label={COPY[kind].title} ref={ref} data-testid={`sheet-${kind}`}>
      <h2>{COPY[kind].title}</h2>
      <Form kind={kind} rec={rec} onSaved={onSaved} onClose={onClose} />
    </div>
  </div>;
}

/** Heart Join DropList banner, mounted under the restaurant name. Joined only after server success. */
export function HeartDropList({ locationName }: { locationName: string }) {
  const [rec, save] = useSignup("droplist");
  const [open, setOpen] = useState(false);
  return <>
    <DropListBanner locationName={locationName} state={rec ? "joined" : "invite"} onAction={() => setOpen(true)} />
    {open && <Sheet kind="droplist" rec={rec} onSaved={save} onClose={() => setOpen(false)} />}
  </>;
}

export function ReminderButton() {
  const [rec, save] = useSignup("reminder");
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="hd-remind" data-testid="reminder-cta" onClick={() => setOpen(true)}>{rec ? "Reminder set — manage" : "Remind me about this Drop"}</button>
    {open && <Sheet kind="reminder" rec={rec} onSaved={save} onClose={() => setOpen(false)} />}
  </>;
}

/** "Never miss a Drop" local alerts panel. Scope is the chosen area. */
export function AlertsPanel() {
  const [rec, save] = useSignup("alerts");
  return <section id="alerts" data-testid="alerts-panel" aria-labelledby="alerts-h" className="hd-alerts">
    <h2 id="alerts-h">Never miss a Drop</h2>
    <p>Get a text when a new Drop opens near you. Pick your area, change it anytime, opt out anytime.</p>
    <Form kind="alerts" rec={rec} onSaved={save} inline />
  </section>;
}

const LENGTH = 30; // seconds of the placeholder preview
/** Media area. PLACEHOLDER: no approved restaurant footage exists yet, so a brand poster plays a timed preview
 *  (no invented food imagery). The controls are real: play/pause, progress, mute, share. */
export function Media({ title }: { title: string }) {
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [t, setT] = useState(0);
  const [shared, setShared] = useState("");
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setT((x) => { if (x + 1 >= LENGTH) { setPlaying(false); return 0; } return x + 1; }), 1000);
    return () => clearInterval(id);
  }, [playing]);
  async function share() {
    const url = location.origin + "/d/fuzzys-taco-shop-drop-1";
    try {
      if (navigator.share) { await navigator.share({ title, url }); setShared("Shared"); }
      else { await navigator.clipboard.writeText(url); setShared("Link copied"); }
    } catch { setShared("Copy this link: " + url); }
  }
  return <div className="hd-media" data-testid="media-area">
    <span className="hd-media-note">Placeholder preview</span>
    <button type="button" data-testid="media-play" aria-pressed={playing} onClick={() => setPlaying((p) => !p)}>{playing ? "Pause" : "Play"}</button>
    <progress data-testid="media-progress" aria-label="Preview progress" value={t} max={LENGTH} />
    <button type="button" data-testid="media-mute" aria-pressed={muted} onClick={() => setMuted((m) => !m)}>{muted ? "Unmute" : "Mute"}</button>
    <button type="button" data-testid="media-share" onClick={share}>Share</button>
    <span role="status" aria-live="polite" data-testid="media-share-status" style={{ position: "absolute", bottom: 56, right: 12, fontSize: 12, background: shared ? "#000b" : "transparent", padding: shared ? "2px 8px" : 0, borderRadius: 8 }}>{shared}</span>
  </div>;
}
