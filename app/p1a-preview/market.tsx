"use client";
import {useEffect,useRef,useState,useLayoutEffect} from "react";
import type {RestaurantSlide} from "../../lib/feed/model";
import {wholeDollars,type FaceSettings} from "../../lib/feed/face";
import {claimPrice,Checkout,PickupPass,Reservation,Reserve,useReservation} from "./reservation";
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
type Props={hasPass?:boolean;cards:RestaurantSlide[];direct:boolean;settings:FaceSettings};
const cancellationPublished=false;
const memory="hd-market-position";
export function Market({cards,direct,settings,hasPass=false}:Props){
  const [received,record]=useState(false);
  const passes=(hasPass||received)?<a href="/passes">My passes</a>:null;
  const [tag,choose]=useState("All");
  const [id,select]=useState("");

  const track=useRef<HTMLDivElement>(null);
  const gesture=useRef<{x:number;y:number;delta:number;id:number}|null>(null);
  const settling=useRef(false);
  const suppressClick=useRef(false);
  const finish=useRef<number|undefined>(undefined);
  useEffect(()=>()=>clearTimeout(finish.current),[]);
  const visible=cards.filter(s=>direct||tag==="All"||s.cuisine.label===tag);
  const index=Math.max(0,visible.findIndex(s=>s.drops[0].run.id===id));
  const card=visible[index],many=visible.length>1;
  useLayoutEffect(()=>{
    if(direct)return;
    try{
      const saved=JSON.parse(sessionStorage.getItem(memory)??"null");

      if(saved&&cards.some(s=>s.drops[0].run.id===saved.id)){
        choose(saved.tag==="Indian"?"Indian":"All");select(saved.id);
      }
    }catch{/* Browsing still works with storage disabled. */}
  },[cards,direct]);
  function move(to:number,cuisine=tag){
    const next=cards.filter(s=>cuisine==="All"||s.cuisine.label===cuisine)[to];
    if(!next&&cuisine===tag)return;
    const nextId=next?.drops[0].run.id??"";

    select(nextId);choose(cuisine);
    try{sessionStorage.setItem(memory,JSON.stringify({tag:cuisine,id:nextId}));}catch{}
  }
  // Only the selected slide mounts a player or binds a checkout. Its
  // neighbors are inert covers while the finger moves the track.
  function settle(direction:number){
    const rail=track.current;
    gesture.current=null;
    if(!rail||settling.current)return;
    const step=visible[index+direction]?direction:0;
    const complete=()=>{
      clearTimeout(finish.current);
      delete rail.dataset.moving;
      rail.ontransitionend=null;
      rail.style.transition="none";
      rail.style.transform="translate3d(0,0,0)";
      if(step)move(index+step);
      settling.current=false;
    };
    if(matchMedia("(prefers-reduced-motion: reduce)").matches){complete();return;}
    settling.current=true;
    rail.dataset.moving="";
    rail.style.transition="transform 200ms cubic-bezier(.22,.61,.36,1)";
    rail.style.transform="translate3d("+(-100*step)+"%,0,0)";
    rail.ontransitionend=e=>{if(e.target===rail&&e.propertyName==="transform")complete();};
    finish.current=window.setTimeout(complete,240);
  }
  if(direct&&card)return <main className="market-detail">
    <div><LogoLockup size={64}/><a href="/prosper">Back to Drops</a>{passes}</div>
    <Published card={card} onPass={record} direct settings={settings}/>
  </main>;
  if(!cards.length)return <MarketGuide passes={passes}/>;
  const neighbor=visible[index+1]??visible[index-1];
  return <MarketGuide hero={<div className="market-hero">
    <div className="market-frame" role="region" aria-label="Published Drops"
      onPointerDown={e=>{
        suppressClick.current=false;
        if(!e.isPrimary){if(gesture.current)settle(0);return;}
        if(!many||settling.current||e.pointerType==="mouse"||!(e.target instanceof Element)
          ||e.target.closest("dialog,.market-index,.market-toolbar"))return;
        gesture.current={x:e.clientX,y:e.clientY,delta:0,id:e.pointerId};
      }}
      onPointerMove={e=>{
        const p=gesture.current,rail=track.current;
        if(!p||p.id!==e.pointerId||!rail)return;
        const dx=e.clientX-p.x,dy=e.clientY-p.y;
        if(!suppressClick.current){
          if(Math.max(Math.abs(dx),Math.abs(dy))<7)return;
          if(Math.abs(dx)<Math.abs(dy)*1.35){gesture.current=null;return;}
          e.currentTarget.setPointerCapture(e.pointerId);
          suppressClick.current=true;
        }
        p.delta=Math.min(index>0?rail.clientWidth:0,Math.max(index<visible.length-1?-rail.clientWidth:0,dx));
        if(!matchMedia("(prefers-reduced-motion: reduce)").matches){
          rail.dataset.moving="";
          rail.style.transition="none";
          rail.style.transform="translate3d("+p.delta+"px,0,0)";
        }
      }}
      onPointerUp={e=>{
        const p=gesture.current;
        if(p&&p.id===e.pointerId){
          if(suppressClick.current)settle(Math.abs(p.delta)>45?-Math.sign(p.delta):0);
          else gesture.current=null;
        }
      }}
      onPointerCancel={()=>{if(gesture.current)settle(0);}}
      onClickCapture={e=>{
        if(e.detail&&(suppressClick.current||settling.current)){
          suppressClick.current=false;e.preventDefault();e.stopPropagation();
        }
      }}>
      <div className="market-toolbar">
        <LogoLockup size={58}/>
        <nav aria-label="Cuisines">{["All","Indian"].map(t=>
          <button key={t} aria-pressed={tag===t} onClick={()=>{if(!settling.current)move(0,t);}}>{t}</button>)}</nav>
        {passes}
      </div>
      <div className="market-window"><div className="market-track" ref={track}>
        {many&&[-1,1].map(step=>{
          const other=visible[index+step]?.drops[0].run;
          return other?<div key={step} className="market-neighbor" aria-hidden style={{left:step*100+"%"}}>
            <img className="market-art" alt="" src={other.poster_url}/>
          </div>:null;
        })}
        {card?<Published key={card.drops[0].run.id} card={card} onPass={record} direct={false} settings={settings}/>:
          <h1 className="market-empty">No Indian Drops right now.</h1>}
      </div></div>
      {many&&<>
        <img className="market-edge" data-last={!visible[index+1]} src={neighbor.drops[0].run.poster_url} alt=""/>
        <div className="market-index">
          {visible.map((s,i)=><button key={s.drops[0].run.id} aria-label={"Drop "+(i+1)+" of "+visible.length}
            aria-current={i===index} onClick={()=>move(i)}/>)}

        </div>
        <button className="market-prev" aria-label="Previous Drop" disabled={!index} onClick={()=>settle(-1)}>‹</button>
        <button className="market-next" aria-label="Next Drop" disabled={index===visible.length-1} onClick={()=>settle(1)}>›</button>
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
export function Published({card,direct,settings,onPass}:{onPass?:(yes:boolean)=>void;card:RestaurantSlide;direct:boolean;settings:FaceSettings}){
  const entry=card.drops[0],run=entry.run;
  const [covered,cover]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const show=()=>{dialog.current?.showModal();cover(true);};
  const reservation=useReservation(true,show,true,true,run.id)!;
  const {offer}=reservation;
  useEffect(()=>{
    if(offer?.receipt||offer?.previousPasses?.length)onPass?.(true);
  },[offer,onPass]);
  useEffect(()=>{if(direct&&location.hash==="#checkout")show();},[direct]);
  return <Reservation.Provider value={reservation}>
    <article className="market-offer">
      <div className="market-picture"><Film src={run.video_url} poster={run.poster_url} covered={covered}/></div>
      <div className="p1a-content">
        <p>{card.restaurant.name} · {card.area.name}</p>
        {run.occasion&&<p className="market-occasion">{run.occasion}</p>}
        <div className="market-title">
          <h1 aria-live="polite">{run.name}</h1>
          {(direct||!claimPrice(offer))&&<strong className="market-price">{wholeDollars(offer?.cents??run.price_cents)}</strong>}
        </div>
        <div className="market-facts">
          <div>Pickup {reservation.pickup}<br/>
            <strong className={offer?.free?"market-left":undefined}>{reservation.stock}</strong>
            {!direct&&<a href={"/"+card.area.slug+"/studio/"+entry.drop.slug}>View details</a>}
          </div>
          <DropClock entry={entry} settings={settings} zone={card.area.time_zone}/>
        </div>
        {direct&&<div><h2>What’s included</h2><p>{run.description}</p><ul>{run.includes.map((s,i)=><li key={i}>{s}</li>)}</ul>
          <p>Allergens · {run.allergens.join(", ")}</p><p>{card.restaurant.address} · {card.area.name}</p></div>}
        <Reserve/>
        {/* Off until founder approval, published refund terms and a monitored pass address. */}
        {!direct&&cancellationPublished&&<p>Free cancellation until orders close. <a href="/terms">Terms</a></p>}
      </div>
    </article>
    <dialog ref={dialog} aria-label="Checkout" onClose={()=>cover(false)}
      style={{width:"min(420px,92vw)",maxHeight:"92dvh",border:0,borderRadius:24,boxSizing:"border-box"}}>
      <button className="p1b-small" onClick={()=>dialog.current?.close()}>Close</button><Checkout/>
    </dialog>
  </Reservation.Provider>;
}
