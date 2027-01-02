"use client";
import {useEffect,useState} from "react";
import {LogoLockup} from "../../logo-lockup";
import type {Saved} from "../../../lib/drops/studio-db";
import {draftWindow} from "../../../lib/drops/setup";
import {seatingLine} from "../../../lib/drops/dine-in";
import s from "../../studio/drops/setup/setup.module.css";

type Row=Saved & {confirmed:boolean;published:boolean;text:string|null};
type ClosedPreview={id:string;revision:number;text:string};
const api="/api/local-drops?role=restaurant";
function pay(mode:string,rate:string){
  return mode==="none"?"None":mode==="fixed"?"$"+rate+" per order":rate+"% of food";
}
function Offer({row,refresh}:{row:Row;refresh:()=>void}){
  const {id,revision,draft:d}=row;
  const [message,say]=useState("");
  const [stale,markStale]=useState(false);
  const [busy,lock]=useState(false);
  const media=api+"&media="+d.poster;
  async function confirm(){
    lock(true);say("");
    try{
      const res=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:"confirm",id,revision})});
      if(res.status===409||res.status===422){
        markStale(true);
        say("This version cannot be confirmed. Refresh and review the latest offer.");
        return;
      }
      if(!res.ok){say("Confirmation failed. Try again or refresh to check.");return;}
      refresh();
    }catch{say("Could not verify confirmation. Refresh to check or try again.");}
    finally{lock(false);}
  }
  return <article className={s.split}>
    <small>{d.restaurant} · Version {revision}</small>
    <strong style={{overflowWrap:"anywhere"}}>{d.occasion?.trim()||"No occasion line"}</strong>
    <h2>{d.name}</h2>
    {d.story?.trim()&&<section><b>The story</b>
      <p data-testid="review-story" style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{d.story}</p>
    </section>}
    {row.text&&<div><b>New-Drop text · Preview only</b><p data-testid="approved-text">{row.text}</p></div>}
    {d.video?<video controls playsInline poster={media} style={{width:"100%"}} src={api+"&media="+d.video}/>:
      <img style={{width:"100%",height:175,objectFit:"cover",borderRadius:10}} src={media} alt={d.name}/>}
    <p style={{whiteSpace:"pre-line"}}>{d.contents}</p>
    <p>Serves {d.feeds} per {d.unit} · Allergens — {d.contains.join(", ")}</p>
    <b>{d.stock} {d.plural} at ${d.price} · {d.limit} per phone</b>
    <details open><summary>{d.format==="dine_in"?"Dine in":"Pickup"} and claims · Central time</summary>
      <p>{draftWindow(d)} · {d.prep} minutes prep</p>
      <p>{d.address}, {d.city} · {d.phone}</p>
      <p>Claims open {d.opens.replace("T"," ")} and close {d.cutoff?d.cutoff.replace("T"," "):"prep time plus 15 minutes before "+(d.format==="dine_in"?"dine-in starts":"pickup")}.</p>
      {d.format==="dine_in"&&<p>{seatingLine} Each {d.unit} covers {d.feeds}. No table is booked.</p>}
    </details>
    <details open><summary>Money terms</summary>
      <p>HelloDrop commission {d.commission}% · Restaurant fee {d.feeMode==="none"?"none":"$"+d.fee+(d.feeMode==="drop"?" per Drop":" per order")}</p>
      <p>New customer influencer pay · {pay(d.newPay,d.newRate)}</p>
      <p>Returning customer influencer pay · {pay(d.returningPay,d.returningRate)}</p>
      <p>{d.tax}% tax {d.mode} · {d.remitter==="restaurant"?"Restaurant":"HelloDrop"} remits</p>
      <p>{d.refundStripe==="restaurant"?"Restaurant":"HelloDrop"} covers Stripe on restaurant refunds.</p>
    </details>
    {row.confirmed?<b>{row.published?"Published locally":"Confirmed · Waiting for founder"}</b>:
      <button className={s.preview} disabled={busy||stale} onClick={confirm}>Confirm version {revision}</button>}
    {!row.confirmed&&message&&<p role="alert">{message}</p>}
  </article>;
}

export function Review(){
  const [rows,set]=useState<(Row|ClosedPreview)[]>();
  const [failed,fail]=useState(false);
  const [version,load]=useState(0);
  function refresh(){load(v=>v+1);}
  useEffect(()=>{
    let live=true;
    fail(false);
    fetch(api,{cache:"no-store"}).then(async res=>{
      if(!res.ok)throw Error();
      const data=await res.json();
      if(live)set(data);
    }).catch(()=>{if(live){set(undefined);fail(true);}});
    return ()=>{live=false;};
  },[version]);
  return <div className={s.screen}>
    <header><div><LogoLockup size={52}/>Restaurant · Local test</div></header>
    <main><div className={s.intro}><h1>Review a Drop</h1><button onClick={refresh}>Refresh</button></div>
      <p>Confirm only if this exact offer works for your kitchen. The founder approves publication separately.</p>
      {failed?<p role="alert">Offers unavailable. Refresh to retry.</p>:!rows?<p>Loading…</p>:rows.length===0?<p>No offers to review.</p>:
        rows.map(row=>"draft" in row?<Offer key={row.id+row.revision} row={row} refresh={refresh}/>:
          <article className={s.split} key={row.id+row.revision}>
            <small>Version {row.revision} · Claims closed</small>
            <b>New-Drop text · Preview only</b><p>{row.text}</p>
          </article>)}
    </main>
  </div>;
}
