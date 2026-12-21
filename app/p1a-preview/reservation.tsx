"use client";

import {createContext, useContext, useEffect, useRef, useState} from "react";
import type {Offer} from "../../lib/commerce/direct-checkout";
import {wholeDollars} from "../../lib/feed/face";
import type {SlideDrop} from "../../lib/feed/model";

const refusals:Record<string,string>={
  input:"Enter a fictional number in the range shown.",
  wait:"A checkout is already open for this number. Finish it in the original browser.",
  limit:"That exceeds the limit for this number.",
  rate:"Please wait ten minutes before trying again.",
  capacity:"Another buyer held a tray. Check the new quantity.",
  retry:"Check your previous reservation before trying again."
};

export function useReservation(enabled:boolean, open:()=>void) {
  const [offer,setOffer]=useState<Offer>();
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  const [saving,setSaving]=useState(false);
  const flight=useRef<AbortController|null>(null);
  const timer=useRef<number|undefined>(undefined);
  async function update(order?:{units:number;phone:string}){
    if(!enabled||flight.current)return;
    clearTimeout(timer.current);
    const request=new AbortController();
    flight.current=request;
    setBusy(true);
    setSaving(!!order);
    const timeout=setTimeout(()=>request.abort(),12000);
    let delay=10000;
    try{
      const opts={cache:"no-store" as const,signal:request.signal};
      let response=order?await fetch("/hold",{...opts,method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(order)}):await fetch("/offer",opts);
      let message="";
      if(order&&!response.ok){
        const {error}=await response.json();
        message=refusals[error]??"Check the reservation status before trying again.";
        response=await fetch("/offer",opts);
      }
      if(!response.ok)throw Error();
      const data:Offer=await response.json();
      if(data.name!=="Biryani Family Tray"||data.seller!=="Saffron Table"||data.cents!==3200||
        data.limit!==4||!Number.isInteger(data.free)||data.free<0||data.free>9||
        data.zone!=="America/Chicago"||!(Date.parse(data.pickupEnd)>Date.parse(data.pickupStart)))throw Error();
      if(flight.current!==request)return;
      setOffer(data);
      if(order||data.own)setNotice(data.own?"":message);
      if(data.free&&!data.own)delay=30000;
    }catch{
      if(flight.current===request){setOffer(undefined);setNotice("Couldn’t confirm availability. Check again.");}
    }finally{
      clearTimeout(timeout);
      if(flight.current===request){
        flight.current=null;setBusy(false);setSaving(false);
        timer.current=window.setTimeout(()=>void update(),delay);
      }
    }
  }
  useEffect(()=>{
    if(!enabled)return;
    const sync=()=>{if(!document.hidden)void update();};
    sync();
    window.addEventListener("pageshow",sync);
    document.addEventListener("visibilitychange",sync);
    return ()=>{
      clearTimeout(timer.current);
      flight.current?.abort();flight.current=null;
      window.removeEventListener("pageshow",sync);
      document.removeEventListener("visibilitychange",sync);
    };
  },[enabled]);
  if(!enabled)return null;
  const stock=!offer?(notice?"Unavailable":"Checking…"):offer.free?offer.free+" left":offer.soldOut?"Sold out":"All being claimed";
  const pickup=offer?new Intl.DateTimeFormat("en-US",{timeZone:offer.zone,weekday:"short",month:"short",day:"numeric",
    hour:"numeric",minute:"2-digit"}).formatRange(new Date(offer.pickupStart),new Date(offer.pickupEnd)):"—";
  return {offer,stock,pickup,busy,saving,notice,update,open:()=>{setNotice("");open();void update();}};
}
export const Reservation=createContext<ReturnType<typeof useReservation>>(null);
export function useTray(entry:SlideDrop){
  const value=useContext(Reservation);
  return entry.drop.id==="biryani"&&entry.drop.restaurant_id==="saffron-table"&&entry.run.id==="run-biryani"?value:null;
}
export function Reserve({details=false}:{details?:boolean}){
  const r=useContext(Reservation)!;
  const {offer}=r;
  const available=!!(offer?.own||offer?.free);
  return <button type="button" className={(details?"p1b-action":"p1a-button")+" trial-cta"}
    data-testid={details?"p1b-action":"p1a-action"} disabled={!available&&(r.busy||offer?.soldOut)}
    onClick={available?r.open:()=>void r.update()}>
    {offer?.own?"View hold":offer?.free?"Reserve for "+wholeDollars(offer.cents):offer?.soldOut?"Sold out":r.busy?"Checking availability…":"Check again"}
  </button>;
}
export function Checkout(){
  const {offer,stock,pickup,busy,saving,notice,update}=useContext(Reservation)!;
  const [units,setUnits]=useState(1);
  const max=offer?Math.min(offer.limit,offer.free):0;
  const count=Math.max(1,Math.min(max,units));
  useEffect(()=>{setUnits(count);},[count]);
  const hold=offer?.own;
  return <div className="p1b-details">
    <h2 className="p1b-title">Biryani Family Tray</h2>
    <p className="p1b-muted">Test only · No charge, messages or real pickup</p>
    {offer&&<dl className="p1b-rows">
      <div><dt>Where</dt><dd>{offer.seller} · Prosper</dd></div>
      <div><dt>Pickup</dt><dd>{pickup} CT</dd></div>
      <div><dt>{wholeDollars(offer.cents)} each</dt><dd>{stock}</dd></div>
    </dl>}
    {offer&&hold?<p role="status">{hold.pending?"Hold ended. Waiting for confirmation.":hold.units+" held for "+wholeDollars(hold.units*offer.cents)+" until "+
      new Date(hold.expiresAt).toLocaleTimeString("en-US",{timeZone:offer.zone,timeZoneName:"short"})+"."} No payment taken.</p>:
      offer&&max>0?<form className="p1b-details" autoComplete="off" onSubmit={event=>{
        event.preventDefault();
        if(!busy)void update({units:count,phone:String(new FormData(event.currentTarget).get("phone"))});
      }}>
        <div style={{display:"flex",alignItems:"center",gap:14}}>
          <strong style={{marginRight:"auto"}}>Quantity</strong>
          {max>1&&<button type="button" className="p1b-small" aria-label="Remove one" disabled={saving||count<=1} onClick={()=>setUnits(count-1)}>−</button>}
          <output>{count}</output>
          {max>1&&<button type="button" className="p1b-small" aria-label="Add one" disabled={saving||count>=max} onClick={()=>setUnits(count+1)}>+</button>}
        </div>
        <label>Mobile number<input name="phone" type="tel" inputMode="tel" required maxLength={24} disabled={saving}
          aria-describedby="fictional" placeholder="202-555-0100"
          style={{display:"block",boxSizing:"border-box",width:"100%",fontSize:16,border:"1px solid #d8d1cc",borderRadius:13,padding:13,marginTop:6}}/></label>
        <small id="fictional">Use 202-555-0100 through 202-555-0199 only.</small>
        <strong>Total {wholeDollars(count*offer.cents)} · No fees</strong>
        <button className="p1b-action trial-cta" disabled={busy}>{saving?"Holding your tray…":"Hold for 5 minutes"}</button>
      </form>:<button className="p1b-action trial-cta" disabled={busy} onClick={()=>void update()}>Check again</button>}
    {notice&&<p role="alert">{notice}</p>}
  </div>;
}
