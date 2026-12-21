"use client";

import { useEffect, useRef, useState } from "react";
import type { PreviewOffer } from "../../lib/commerce/preview-holds";
import { LogoIcon } from "../logo-icon";
import "./shared-hold.css";

const usd = (cents: number) => "$" + (cents / 100).toFixed(2);
const messages: Record<string,string> = {
  input:"Use a fictional number in the range shown.",
  wait:"A checkout is already open for this number. Finish it there, or try again later.",
  rate:"Please wait ten minutes before trying again.",
  limit:"That quantity is no longer available for this number.",
  refresh:"Refresh this page to start a secure session."
};

export function SharedHold() {
  const [offer,setOffer] = useState<PreviewOffer>();
  const [error,setError] = useState("");
  const [quantity,setQuantity] = useState(1);
  const [busy,setBusy] = useState(false);
  const [saving,setSaving] = useState(false);
  const [panel,setPanel] = useState<"list"|"details"|"reserve">("reserve");
  const video = useRef<HTMLVideoElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const mounted = useRef(false);
  const refresh = useRef<() => void>(()=>{});
  const ceiling = offer ? Math.min(offer.free,offer.limit) : 0;
  const count = Math.max(1,Math.min(ceiling,quantity));
  const stock = !offer ? "" : offer.free ? offer.free+" left" : offer.soldOut ? "Sold out" : "All being claimed";
  const time = offer && new Intl.DateTimeFormat("en-US", {timeZone:offer.zone, weekday:"short",
    month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"})
    .formatRange(new Date(offer.pickupStart),new Date(offer.pickupEnd));
  const action = offer?.own ? "View hold" : offer?.free ? "Reserve for "+usd(offer.cents) : "Check again";

  async function update(order?: { phone:string; units:number; version:string }) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    window.clearTimeout(timer.current);
    setSaving(!!order);
    let next: PreviewOffer | undefined;
    try {
      const result = await fetch("/api/preview-hold", { method:order?"POST":"GET",
        cache:"no-store",signal:AbortSignal.timeout(12000),
        headers:order?{"Content-Type":"application/json"}:{}, body:order?JSON.stringify(order):undefined });
      const data = await result.json();
      if (!mounted.current) return;
      if (result.ok) {
        next = data;
        setOffer(data);
        setQuantity(q=>Math.max(1,Math.min(data.limit,data.free,q)));
        setError("");
      } else if (order && messages[data.error]) {
        setError(messages[data.error]);
        next = offer;
      } else throw new Error();
    } catch {
      if (mounted.current) {
        setOffer(undefined);
        setError("We couldn’t confirm availability. Check again.");
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) {
        setSaving(false);
        setBusy(false);
        timer.current = window.setTimeout(()=>refresh.current(),next?.free && !next.own?30000:10000);
      }
    }
  }
  useEffect(()=>{ refresh.current = ()=>{ void update(); }; });
  useEffect(()=>{
    mounted.current = true;
    const sync = ()=>{ if (!document.hidden) refresh.current(); };
    sync();
    window.addEventListener("pageshow",sync);
    document.addEventListener("visibilitychange",sync);
    return ()=>{
      mounted.current = false;
      window.clearTimeout(timer.current);
      window.removeEventListener("pageshow",sync);
      document.removeEventListener("visibilitychange",sync);
    };
  },[]);
  function open(kind: typeof panel) {
    setPanel(kind);
    video.current?.pause();
    if (!sheet.current?.open) sheet.current?.showModal();
    sheet.current?.scrollTo(0,0);
  }
  return <main className="shared-feed">
    {offer && <video ref={video} autoPlay muted loop playsInline aria-hidden="true"
      src="/feed-preview/biryani.mp4" poster="/feed-preview/biryani.webp"/>}
    <header><div><LogoIcon size={34}/> Prosper</div>
      {offer && <button onClick={()=>open("list")}>1 restaurant ⌄</button>}</header>
    <section>
      <small>Preview · Fictional pickup · No charges or messages</small>
      {offer ? <>
        <p>{offer.seller} · Prosper</p>
        <h1>{offer.name}</h1>
        <p>{offer.description}</p>
        <p>Pickup · {time}</p>
        <strong data-stock="card">{stock}</strong>
        <button className="reserve" disabled={offer.soldOut && !offer.own}
          onClick={()=>offer.free || offer.own ? open("reserve") : refresh.current()}>
          {offer.soldOut && !offer.own ? "Sold out" : action}</button>
        <button onClick={()=>open("details")}>View details ⌃</button>
      </> : <div role="status">{error || "Checking availability…"}
        {error && <button onClick={()=>refresh.current()}>Check again</button>}</div>}
    </section>
    <dialog ref={sheet} aria-label="Drop information" onClose={()=>{void video.current?.play().catch(()=>{});}}>
      <header><img src="/feed-preview/hellodrop.jpg" alt="HelloDrop" width="70" height="53"/>
        <button aria-label="Close" onClick={()=>sheet.current?.close()}>Close ×</button></header>
      <article>
        <small>Preview · Fictional pickup · No charges or messages</small>
        {offer && <>
          <h2>{offer.name}</h2>
          <strong>{offer.seller} · Prosper</strong>
          <p>{time} · Restaurant pickup</p>
          <p>{offer.address}</p>
          <strong data-stock="sheet">{stock}</strong>
          {panel==="details" && <>
            <h3>What you get</h3><p>{offer.includes.join(", ")}</p>
            <h3>Contains</h3><p>{offer.allergens.join(", ")}</p>
          </>}
          {panel!=="reserve" ?
            <button className="reserve" disabled={offer.soldOut && !offer.own}
              onClick={()=>offer.own || offer.free ? open("reserve") : refresh.current()}>
              {offer.soldOut && !offer.own ? "Sold out" : action}</button> :
            offer.own ? <p role="status">{offer.own.pending ? "Hold ended. Waiting for confirmation" :
              offer.own.units+" held for "+usd(offer.cents*offer.own.units)+" until "+
              new Date(offer.own.expiresAt).toLocaleTimeString("en-US",{timeZone:offer.zone,timeZoneName:"short"})}.
              No payment taken.</p> :
            !offer.free ? <button onClick={()=>refresh.current()}>Check again</button> :
            <form key={offer.version} autoComplete="off" onSubmit={e=>{
              e.preventDefault();
              const phone = e.currentTarget.querySelector("input")!.value;
              void update({phone,units:count,version:offer.version});
            }}>
              {ceiling===1 ? <p>Quantity: 1</p> : <div className="steps">Quantity
                <button type="button" aria-label="Less" disabled={saving || count===1} onClick={()=>setQuantity(count-1)}>−</button>
                <output>{count}</output>
                <button type="button" aria-label="More" disabled={saving || count===ceiling} onClick={()=>setQuantity(count+1)}>+</button>
              </div>}
              <p><strong>Total {usd(offer.cents*count)}</strong> · No HelloDrop service fees.</p>
              <label>Mobile number<input type="tel" inputMode="tel" placeholder="202-555-0100"
                disabled={saving} required maxLength={24} aria-describedby="fictional"/></label>
              <small id="fictional">Use 202-555-0100 through 202-555-0199 only.</small>
              <button className="reserve" disabled={busy}>{saving?"Holding your tray…":"Hold for 5 minutes"}</button>
            </form>}
        </>}
        {error && <p role="alert">{error}</p>}
        {!offer && <button onClick={()=>refresh.current()}>Check again</button>}
      </article>
    </dialog>
  </main>;
}
