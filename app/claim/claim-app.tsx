"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Drop } from "../../lib/drops/drop";
import { MSG, clockText, dollars, normalizePhone, pickupLabel, randomHex, termsText, timeLabel, dateLabel, type ClaimTerms } from "../../lib/claim/core";
import type { OrderView } from "../../lib/claim/service";
import { QrView } from "./qr-view";
import { createPreview, publishedDrop, readSeam, type Preview } from "./preview";

const card = { background: "#fff", border: "1px solid #ddd", borderRadius: 12, padding: 16, marginBottom: 12 } as const;
const btn = { minHeight: 48, minWidth: 48, padding: "0 16px", fontSize: 16, fontWeight: 700, fontFamily: "inherit", borderRadius: 10, border: 0, background: "#F93A25", color: "#fff", cursor: "pointer" } as const;
const input = { minHeight: 44, fontSize: 16, padding: "0 10px", width: "100%", boxSizing: "border-box", marginBottom: 8, borderRadius: 8, border: "1px solid #bbb" } as const;

export function ClaimApp() {
  const [pv, setPv] = useState<Preview | null>(null);
  const [drop, setDrop] = useState<Drop | null | undefined>(undefined);
  const [terms, setTerms] = useState<ClaimTerms | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [degraded, setDegraded] = useState(false);
  const [qtyMax, setQtyMax] = useState(1);
  const [qty, setQty] = useState(1);
  const [sheet, setSheet] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [cityText, setCityText] = useState("");
  const [loc, setLoc] = useState<string | null>(null);
  const [otpSent, setOtpSent] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [mismatch, setMismatch] = useState("");
  const [orderId, setOrderId] = useState<string | null>(null);
  const [view, setView] = useState<OrderView | null>(null);
  const [payMsg, setPayMsg] = useState("");
  const [linkClaims, setLinkClaims] = useState<OrderView[]>([]);
  const [myLink, setMyLink] = useState("");
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [ownerPhone, setOwnerPhone] = useState("");
  const [ownerCode, setOwnerCode] = useState("");
  const [ownerSent, setOwnerSent] = useState(false);
  const [ownerMsg, setOwnerMsg] = useState("");
  const [smsWired, setSmsWired] = useState(false);
  const [, setTick] = useState(0);
  const key = useRef(randomHex(8));

  const refresh = useCallback(async (p: Preview, d: Drop, ph: string, oid: string | null) => {
    setRemaining(await p.service.remaining(d.id));
    const av = await p.service.availability(d.id);
    setRefusal(av?.message ?? null);
    setDegraded(!!av && av.code.startsWith("backing_"));
    setQtyMax(await p.service.quantityMax(d.id, ph || p.session?.phone || null));
    if (oid && p.session) setView(await p.service.viewOrder(oid, p.session.phone));
    p.persist();
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const pub = publishedDrop(params.get("drop"));
    setDrop(pub?.drop ?? null);
    if (!pub) return;
    const found = pub.drop;
    setTerms(pub.terms);
    (async () => {
      const p = await createPreview(found.id);
      setPv(p);
      setSmsWired(!!readSeam()); // only a test-supplied verifier is wired in this preview; no SMS is ever sent from it
      const token = params.get("t");
      if (token) { // UC-682: the token is read once, then removed from the address bar; it is only a hint, never an identity
        params.delete("t");
        window.history.replaceState(null, "", `${window.location.pathname}${params.toString() ? `?${params}` : ""}`);
        setLinkToken(token);
      }
      await refresh(p, found, "", null);
    })();
  }, [refresh]);

  useEffect(() => { // the hold countdown and live counts tick once a second
    if (!pv || !drop) return;
    const h = setInterval(() => { setTick((n) => n + 1); void refresh(pv, drop, phone, orderId); }, 1000);
    return () => clearInterval(h);
  }, [pv, drop, phone, orderId, refresh]);

  if (drop === undefined) return null;
  if (drop === null || !pv || !terms) return <main style={{ padding: 16 }} data-testid="not-found">Drop not found.</main>;
  const d = drop, p = pv;
  const canonical = normalizePhone(phone);
  const total = d.priceCents * qty;
  const soldOut = !degraded && remaining <= 0 && !(view && (view.state === "held" || view.state === "payment_pending"));
  const phoneChanged = (v: string) => { setPhone(v); setOtpSent(false); setCode(""); void (async () => { const n = normalizePhone(v); if (n) { const r = await p.service.recognise(n); if (r.recognised && r.firstName) setName(r.firstName); setQtyMax(await p.service.quantityMax(d.id, n)); } })(); };

  async function submit(claimAnyway = false) {
    setError(""); setMismatch("");
    if (!name.trim()) return setError(MSG.name);
    if (!canonical) return setError(MSG.phone);
    if (!loc) return setError(MSG.location);
    const known = await p.service.recognise(canonical);
    if (!known.recognised) {
      if (!smsWired) return setError(MSG.previewNoCode);
      if (!otpSent) {
        const s = await p.service.startVerification({ phone, firstName: name });
        if (!s.ok) return setError(s.message);
        if (!s.verified) { setOtpSent(true); return setError(MSG.codeMissing); }
      } else {
        const c = await p.service.confirmCode({ phone, firstName: name, code });
        if (!c.ok) return setError(c.message);
      }
    }
    p.session = { phone: canonical, firstName: name.trim() };
    const r = await p.service.placeHold({ dropId: d.id, phone, firstName: name, quantity: qty, idempotencyKey: key.current, location: loc, claimAnyway });
    if (!r.ok) { if (r.needsClaimAnyway) setMismatch(r.message); else setError(r.message); await refresh(p, d, phone, orderId); return; }
    sessionStorage.setItem(`hd.order.${d.id}`, r.order.id);
    setOrderId(r.order.id); setSheet(false);
    const link = await p.service.personalLink(phone);
    if (link) setMyLink(`/claim?drop=${encodeURIComponent(d.id)}&t=${link}`);
    await refresh(p, d, phone, r.order.id);
  }

  async function pay() {
    if (!orderId || !canonical) return;
    setPayMsg("");
    const r = await p.service.startPayment({ orderId, phone: canonical, location: loc, ctx: { ip: "unavailable (browser preview)", userAgent: navigator.userAgent, channel: "claim link" } });
    if (!r.ok) setPayMsg(r.message);
    await p.deliver();
    await refresh(p, d, phone, orderId);
  }

  async function ownerSend() {
    setOwnerMsg("");
    if (!smsWired) return setOwnerMsg(MSG.previewNoCode);
    const r = await p.service.startVerification({ phone: ownerPhone, firstName: "", purpose: "link" });
    if (!r.ok) return setOwnerMsg(r.message);
    if (r.verified) return void ownerShow();
    setOwnerSent(true);
  }
  async function ownerShow() {
    setOwnerMsg("");
    const n = normalizePhone(ownerPhone);
    if (!n) return setOwnerMsg(MSG.phone);
    if (!(await p.service.recognise(n)).recognised) {
      const c = await p.service.confirmCode({ phone: ownerPhone, firstName: "", code: ownerCode, purpose: "link" });
      if (!c.ok) return setOwnerMsg(c.message);
    }
    p.session = { phone: n, firstName: name || "" };
    if (linkToken) setLinkClaims(await p.service.claimsViaLink(linkToken, n));
    setOwnerMsg("");
  }

  const holdOver = view && (view.state === "expired");
  const active = !!view && view.state !== "paid" && view.state !== "refunded" && view.state !== "expired" && view.state !== "exception";
  return (
    <main data-testid="claim-page" style={{ maxWidth: 520, margin: "0 auto", padding: 16 }}>
      {!smsWired && <div data-testid="preview-banner" role="note" style={{ ...card, background: "#fff7e0" }}>{MSG.previewBanner}</div>}
      <section style={card}>
        <div data-testid="drop-status" style={{ fontWeight: 700, color: refusal ? "#a00" : "#080" }}>{refusal ?? (smsWired ? "Live" : "Preview")}</div>
        <h1 style={{ fontSize: 22, margin: "8px 0" }}>{d.dishName} · {d.restaurant}</h1>
        <div data-testid="offer-line">{d.portion} · Serves {d.serves}</div>
        <div data-testid="price" style={{ fontSize: 20, fontWeight: 700 }}>{dollars(d.priceCents)}</div>
        <div data-testid="pickup">Pickup {pickupLabel(d)}</div>
        <div data-testid="remaining">{remaining} left</div>
        <div data-testid="cutoff">Claims close {timeLabel(d.cutoffTime)} {dateLabel(d.cutoffDate)}</div>
        {!active && <button type="button" data-testid="claim-button" disabled={soldOut || degraded} onClick={() => { setSheet(true); key.current = randomHex(8); }} style={{ ...btn, marginTop: 8, opacity: soldOut || degraded ? 0.5 : 1 }}>{soldOut ? "Sold Out" : "Claim this Drop"}</button>}
      </section>

      {sheet && !active && !soldOut && (
        <section data-testid="claim-sheet" style={card}>
          <label>First name<input data-testid="f-name" style={input} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label>Mobile number<input data-testid="f-phone" inputMode="tel" style={input} value={phone} onChange={(e) => phoneChanged(e.target.value)} /></label>
          <label>Pickup city or ZIP<input data-testid="f-city" style={input} value={cityText} onChange={(e) => { setCityText(e.target.value); setLoc(null); }} /></label>
          <button type="button" data-testid="loc-confirm" style={{ ...btn, background: "#333", marginBottom: 8 }} onClick={() => { setLoc(cityText.trim() || null); setMismatch(""); }}>Confirm location</button>
          <div data-testid="loc-status">{loc ? `Confirmed: ${loc}` : "Not confirmed"}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "8px 0" }}>
            <button type="button" aria-label="Fewer" data-testid="qty-minus" disabled={qty <= 1} onClick={() => setQty(qty - 1)} style={btn}>−</button>
            <span data-testid="qty-value" style={{ minWidth: 24, textAlign: "center" }}>{Math.min(qty, Math.max(qtyMax, 1))}</span>
            <button type="button" aria-label="More" data-testid="qty-plus" disabled={qty >= qtyMax} onClick={() => setQty(qty + 1)} style={btn}>+</button>
            <span data-testid="qty-max">max {qtyMax}</span>
          </div>
          {otpSent && smsWired && <label>Code<input data-testid="f-code" inputMode="numeric" style={input} value={code} onChange={(e) => setCode(e.target.value)} /></label>}
          {error && <div role="alert" data-testid="claim-error" style={{ color: "#a00", margin: "8px 0" }}>{error}</div>}
          {mismatch && (
            <div data-testid="mismatch-panel" style={{ background: "#fff7e0", padding: 8, borderRadius: 8, marginBottom: 8 }}>
              <div data-testid="mismatch-message">{mismatch}</div>
              <button type="button" data-testid="claim-anyway" style={btn} onClick={() => void submit(true)}>Claim anyway</button>{" "}
              <button type="button" data-testid="change-city" style={{ ...btn, background: "#333" }} onClick={() => { setLoc(null); setCityText(""); setMismatch(""); }}>Change city</button>
            </div>
          )}
          <button type="button" data-testid="sheet-submit" style={btn} onClick={() => void submit()}>Claim {Math.min(qty, Math.max(qtyMax, 1))} — {dollars(d.priceCents * Math.min(qty, Math.max(qtyMax, 1)))}</button>
        </section>
      )}

      {view && (
        <section data-testid="checkout" data-state={view.state} style={card}>
          {view.state === "paid" ? (
            <>
              <h2 data-testid="paid-title" style={{ fontSize: 20 }}>{view.message}</h2>
              <div data-testid="paid-pickup">{view.paidMessage}</div>
              <div data-testid="paid-qty">Quantity: {view.quantity}</div>
              <div data-testid="paid-total">Total paid: {dollars(view.totalCents)}</div>
              {view.qrPath && <QrView path={view.qrPath} />}
              <div data-testid="pickup-code" style={{ fontSize: 24, letterSpacing: 4, fontWeight: 700 }}>{view.pickupCode}</div>
              {myLink && <div data-testid="personal-link" style={{ wordBreak: "break-all", fontSize: 12 }}>{myLink}</div>}
            </>
          ) : view.state === "refunded" ? <div data-testid="order-message">{view.message}</div> : (
            <>
              <div data-testid="co-qty">Quantity: {view.quantity}</div>
              <div data-testid="co-unit">Unit price: {dollars(view.unitPriceCents)}</div>
              <div data-testid="co-total">Total: {dollars(view.totalCents)}</div>
              <div data-testid="co-pickup">Pickup {pickupLabel(d)}</div>
              <div data-testid="hold-banner" role="status">{view.message}</div>
              {(view.state === "held" || view.state === "payment_pending") && <span data-testid="hold-clock" hidden>{clockText(view.holdSecondsLeft)}</span>}
              {!holdOver && view.state !== "exception" && (
                <>
                  <p data-testid="pay-terms" style={{ fontSize: 13 }}>{termsText(d)}</p>
                  <button type="button" data-testid="pay-button" style={btn} onClick={() => void pay()}>Pay {dollars(view.totalCents)}</button>
                </>
              )}
              {holdOver && <button type="button" style={btn} data-testid="reclaim" onClick={() => { setView(null); setOrderId(null); sessionStorage.removeItem(`hd.order.${d.id}`); key.current = randomHex(8); setSheet(true); }}>Check availability</button>}
              {payMsg && <div role="alert" data-testid="pay-status" style={{ color: "#a00" }}>{payMsg}</div>}
            </>
          )}
        </section>
      )}

      {linkToken && smsWired && !p.session && (
        <section data-testid="owner-verify" style={card}>
          <div>Opened from a personal link? Verify your number to see your own claims.</div>
          <input data-testid="ov-phone" inputMode="tel" aria-label="Your mobile number" style={input} value={ownerPhone} onChange={(e) => { setOwnerPhone(e.target.value); setOwnerSent(false); }} />
          {!ownerSent ? <button type="button" data-testid="ov-send" style={btn} onClick={() => void ownerSend()}>Send code</button> : (
            <>
              <input data-testid="ov-code" inputMode="numeric" aria-label="Code" style={input} value={ownerCode} onChange={(e) => setOwnerCode(e.target.value)} />
              <button type="button" data-testid="ov-show" style={btn} onClick={() => void ownerShow()}>Show my claims</button>
            </>
          )}
          {ownerMsg && <div role="alert" data-testid="ov-error" style={{ color: "#a00" }}>{ownerMsg}</div>}
        </section>
      )}

      {linkClaims.length > 0 && (
        <section data-testid="my-claims" style={card}>
          {linkClaims.map((c) => (
            <div key={c.id} data-testid="my-claim">
              <div>{c.message}</div>
              {c.paidMessage && <div>{c.paidMessage}</div>}
              {c.qrPath && <QrView path={c.qrPath} />}
              {c.pickupCode && <div data-testid="my-pickup-code">{c.pickupCode}</div>}
            </div>
          ))}
        </section>
      )}
    </main>
  );
}
