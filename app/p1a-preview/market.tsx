"use client";
import {useEffect,useRef,useState} from "react";
import type {RestaurantSlide} from "../../lib/feed/model";
import {wholeDollars,type FaceSettings} from "../../lib/feed/face";
import {Checkout,PickupPass,Reservation,Reserve,useReservation} from "./reservation";
import {DropClock} from "./drop-clock";
import {LogoLockup} from "../logo-lockup";
import "./face.css";

export function PassesOnly({run}:{run:string}){
  const r=useReservation(true,()=>{},true,true,run)!;
  const {offer}=r;
  return <main style={{margin:"auto",maxWidth:470,padding:20}}>
    <a href="/">Back to Drops</a><h1>My passes</h1>
    {!offer?<p>{r.notice||"Checking passes…"}</p>:<>
      {offer.receipt&&<PickupPass offer={offer} receipt={offer.receipt}/>}
      {!offer.receipt&&!offer.previousPasses?.length&&<p>No passes on this device.</p>}
      {offer.previousPasses?.map(p=><PickupPass key={p.code} offer={offer} receipt={p}/>)}
      {!!offer.previousPage&&<button disabled={r.busy} onClick={()=>void r.update(undefined,offer.previousPage!-1)}>Newer passes</button>}
      {offer.previousHasMore&&<button disabled={r.busy} onClick={()=>void r.update(undefined,(offer.previousPage??0)+1)}>Older passes</button>}
    </>}
  </main>;
}
type Props={cards:RestaurantSlide[];direct:boolean;settings:FaceSettings};
export function Market({cards,direct,settings}:Props){
  const [tag,choose]=useState("All");
  const visible=cards.filter(s=>direct||tag==="All"||s.cuisine.label===tag);
  return <main style={{background:"#101010",color:"white",minHeight:"100dvh",padding:"0 18px 44px"}}>
    <div style={{maxWidth:460,margin:"auto"}}>
      <header style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"12px 0"}}><LogoLockup size={64}/><a href="/passes" style={{color:"white"}}>My passes</a></header>
      {direct?<a href="/" style={{color:"white"}}>Back to Drops</a>:<nav aria-label="Cuisines">{["All","Indian"].map(t=>
        <button key={t} aria-pressed={t===tag} onClick={()=>choose(t)} style={{background:"none",padding:"12px 20px",color:"white",fontSize:17,border:0,borderBottom:t===tag?"2px solid #f93a25":"2px solid transparent"}}>{t}</button>)}</nav>}
      {!visible.length&&<h1 style={{marginTop:48,fontSize:24}}>No {tag==="Indian"?"Indian ":""}Drops right now.</h1>}
      {visible.map(card=><Published key={card.drops[0].run.id} card={card} direct={direct} settings={settings}/>)}
    </div>
  </main>;
}
export function Published({card,direct,settings}:{card:RestaurantSlide;direct:boolean;settings:FaceSettings}){
  const entry=card.drops[0],run=entry.run;
  const dialog=useRef<HTMLDialogElement>(null);
  const show=()=>dialog.current?.showModal();
  const reservation=useReservation(true,show,true,true,run.id)!;
  useEffect(()=>{if(direct&&location.hash==="#checkout")show();},[direct]);
  return <Reservation.Provider value={reservation}>
    <article style={{paddingTop:20}}>
      {run.video_url?<video style={{width:"100%",borderRadius:16}} src={run.video_url} poster={run.poster_url} muted loop playsInline autoPlay controls/>:
        <img alt={run.name} src={run.poster_url} style={{width:"100%",borderRadius:16}}/>}
      <p>{card.restaurant.name} · {card.area.name}</p>
      {run.occasion&&<p>{run.occasion}</p>}
      <h1>{run.name}</h1>
      <b style={{fontSize:28,color:"#FFDA75"}}>{wholeDollars(run.price_cents)}</b>
      <p>Pickup {reservation.pickup} · {reservation.stock}</p>
      <DropClock entry={entry} settings={settings} zone={card.area.time_zone}/>
      {direct?<><h2>What’s included</h2><p>{run.description}</p><ul>{run.includes.map((s,i)=><li key={i}>{s}</li>)}</ul>
        <p>Allergens · {run.allergens.join(", ")}</p><p>{card.restaurant.address} · {card.area.name}</p></>:
        <a style={{display:"block",color:"white",padding:"18px 0"}} href={"/"+card.area.slug+"/studio/"+entry.drop.slug}>View details</a>}
      <Reserve details/>
    </article>
    <dialog ref={dialog} aria-label="Checkout" style={{width:"min(420px,88vw)",maxHeight:"84dvh",border:0,borderRadius:24,boxSizing:"border-box"}}>
      <button className="p1b-small" onClick={()=>dialog.current?.close()}>Close</button><Checkout/>
    </dialog>
  </Reservation.Provider>;
}
