"use client";
import {useEffect,useRef,useState,useLayoutEffect} from "react";
import type {RestaurantSlide} from "../../lib/feed/model";
import {wholeDollars,type FaceSettings} from "../../lib/feed/face";
import {Checkout,PickupPass,Reservation,Reserve,useReservation} from "./reservation";
import {DropClock} from "./drop-clock";
import {LogoLockup} from "../logo-lockup";
import "./face.css";
import {MarketGuide} from "./market-guide";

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
const memory="hd-market-position";
export function Market({cards,direct,settings}:Props){
  const [tag,choose]=useState("All");
  const [id,select]=useState("");
  const [hint,showHint]=useState(true);
  const start=useRef<{x:number;y:number}|null>(null);
  const visible=cards.filter(s=>direct||tag==="All"||s.cuisine.label===tag);
  const index=Math.max(0,visible.findIndex(s=>s.drops[0].run.id===id));
  const card=visible[index],many=visible.length>1;
  useLayoutEffect(()=>{
    if(direct)return;
    try{
      const saved=JSON.parse(sessionStorage.getItem(memory)??"null");
      if(saved?.swiped)showHint(false);
      if(saved&&cards.some(s=>s.drops[0].run.id===saved.id)){
        choose(saved.tag==="Indian"?"Indian":"All");select(saved.id);
      }
    }catch{/* Browsing still works with storage disabled. */}
  },[cards,direct]);
  function move(to:number,cuisine=tag){
    const next=cards.filter(s=>cuisine==="All"||s.cuisine.label===cuisine)[to];
    if(!next&&cuisine===tag)return;
    const nextId=next?.drops[0].run.id??"";
    const swiped=!hint||(cuisine===tag&&index!==to);
    select(nextId);choose(cuisine);showHint(!swiped);
    try{sessionStorage.setItem(memory,JSON.stringify({tag:cuisine,id:nextId,swiped}));}catch{}
  }
  if(direct&&card)return <main className="market-detail">
    <div><LogoLockup size={64}/><a href="/prosper">Back to Drops</a><a href="/passes">My passes</a></div>
    <Published card={card} direct settings={settings}/>
  </main>;
  if(!cards.length)return <MarketGuide/>;
  const neighbor=visible[index+1]??visible[index-1];
  return <MarketGuide hero={<div className="market-hero">
    <div className="market-frame" role="region" aria-label="Published Drops"
      onTouchStart={e=>{const t=e.touches[0];start.current=e.touches.length===1?{x:t.clientX,y:t.clientY}:null;}}
      onTouchCancel={()=>{start.current=null;}}
      onTouchEnd={e=>{
        const p=start.current;start.current=null;
        if(!p||e.target instanceof Element&&e.target.closest("dialog"))return;
        const t=e.changedTouches[0],dx=t.clientX-p.x;
        if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(t.clientY-p.y)*1.35)move(index-Math.sign(dx));
      }}>
      <div className="market-toolbar">
        <LogoLockup size={58}/>
        <nav aria-label="Cuisines">{["All","Indian"].map(t=>
          <button key={t} aria-pressed={tag===t} onClick={()=>move(0,t)}>{t}</button>)}</nav>
        <a href="/passes">My passes</a>
      </div>
      {card?<Published key={card.drops[0].run.id} card={card} direct={false} settings={settings}/>:
        <h1 className="market-empty">No Indian Drops right now.</h1>}
      {many&&<>
        <img className="market-edge" data-last={!visible[index+1]} src={neighbor.drops[0].run.poster_url} alt=""/>
        <div className="market-index">
          {visible.map((s,i)=><button key={s.drops[0].run.id} aria-label={"Drop "+(i+1)+" of "+visible.length}
            aria-current={i===index} onClick={()=>move(i)}/>)}
          {hint&&<span>Swipe for more Drops</span>}
        </div>
        <button className="market-prev" aria-label="Previous Drop" disabled={!index} onClick={()=>move(index-1)}>‹</button>
        <button className="market-next" aria-label="Next Drop" disabled={index===visible.length-1} onClick={()=>move(index+1)}>›</button>
      </>}
    </div>
  </div>}/>;
}

function Film({src,poster,covered}:{src:string|null;poster:string;covered:boolean}){
  const video=useRef<HTMLVideoElement>(null);
  const [sound,audible]=useState(false);
  const [playing,show]=useState(false);
  const [failed,fail]=useState(false);
  useEffect(()=>{
    const v=video.current;
    if(!v||failed)return;
    let visible=false;
    const sync=()=>{
      if(covered||document.hidden||!visible)v.pause();
      else if(!matchMedia("(prefers-reduced-motion: reduce)").matches)void v.play().catch(()=>show(false));
    };
    const observer=new IntersectionObserver(([entry])=>{visible=entry.intersectionRatio>=.5;sync();},{threshold:.5});
    observer.observe(v);document.addEventListener("visibilitychange",sync);
    return ()=>{observer.disconnect();document.removeEventListener("visibilitychange",sync);v.pause();};
  },[covered,failed]);
  return <>
    <img className="market-art" alt="" fetchPriority="high" src={poster}/>
    {src&&!failed&&<>
      <video className="market-art" style={{opacity:playing?1:0}} ref={video} src={src} poster={poster} muted={!sound} playsInline loop
        onPlaying={()=>show(true)} onPause={()=>show(false)} onError={()=>{show(false);fail(true);}}/>
      <button className="market-audio" aria-label={sound?"Mute video":"Play with sound"} onClick={()=>{
        const v=video.current;if(!v)return;
        v.muted=sound;audible(!sound);void v.play().catch(()=>audible(false));
      }}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
        <path d="M3 9h4l5-4v14l-5-4H3z"/><path d={sound?"M16 8q4 4 0 8M19 5q7 7 0 14":"M16 9l6 6m-6 0 6-6"}/>
      </svg></button>
    </>}
  </>;
}
export function Published({card,direct,settings}:{card:RestaurantSlide;direct:boolean;settings:FaceSettings}){
  const entry=card.drops[0],run=entry.run;
  const [covered,cover]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const show=()=>{dialog.current?.showModal();cover(true);};
  const reservation=useReservation(true,show,true,true,run.id)!;
  useEffect(()=>{if(direct&&location.hash==="#checkout")show();},[direct]);
  return <Reservation.Provider value={reservation}>
    <article className="market-offer">
      <div className="market-picture"><Film src={run.video_url} poster={run.poster_url} covered={covered}/></div>
      <div className="p1a-content">
        <p>{card.restaurant.name} · {card.area.name}</p>
        {run.occasion&&<p className="market-occasion">{run.occasion}</p>}
        <h1 aria-live="polite">{run.name}</h1>
        <strong className="market-price">{wholeDollars(run.price_cents)}</strong>
        <div className="market-facts">
          <div>Pickup {reservation.pickup}<br/>{reservation.stock}</div>
          <DropClock entry={entry} settings={settings} zone={card.area.time_zone}/>
        </div>
        {direct?<div><h2>What’s included</h2><p>{run.description}</p><ul>{run.includes.map((s,i)=><li key={i}>{s}</li>)}</ul>
          <p>Allergens · {run.allergens.join(", ")}</p><p>{card.restaurant.address} · {card.area.name}</p></div>:
          <a href={"/"+card.area.slug+"/studio/"+entry.drop.slug}>View details</a>}
        <Reserve/>
      </div>
    </article>
    <dialog ref={dialog} aria-label="Checkout" onClose={()=>cover(false)}
      style={{width:"min(420px,92vw)",maxHeight:"84dvh",border:0,borderRadius:24,boxSizing:"border-box"}}>
      <button className="p1b-small" onClick={()=>dialog.current?.close()}>Close</button><Checkout/>
    </dialog>
  </Reservation.Provider>;
}
