"use client";

import {dropTitle} from "../../lib/drops/occasion";
import { useMemo,useEffect,useRef,useState,type CSSProperties,type PointerEvent } from "react";
import {showClaimClock,DropClock,PreviewClock,ClockReading} from "./drop-clock";
import {Reservation,Reserve,useReservation,useTray} from "./reservation";
import {TestAction,TestStock} from "./reserve";
import {referral} from "../../lib/rehearsal/offers";
import { LOGO_RED } from "../logo-icon";
import { anonymous,presentFace,quietWhen,refreshDelay,type FaceCustomer,type FaceSettings } from "../../lib/feed/face";
import { readPreview,fixtureTables,type PreviewRequest } from "../../lib/feed/fixtures";
import { MAX_RESTAURANTS_PER_AREA,keepVisitOrder,type FeedSnapshot,type RestaurantSlide,type SlideDrop } from "../../lib/feed/model";
import { dropPath,selectedEntry,slideDelta,snapIndex,swipeAxis,type View } from "../../lib/feed/navigation";
import {FeedSheet,type SheetKind} from "./sheets";
import {sheetSwipe} from "../../lib/feed/sheets";
import {previewSummary} from "../../lib/feed/preview-food";
import "./face.css";
import "./food.css";
import {cuisineGroups,mainRestaurants,type CuisineGroup} from "../../lib/feed/cuisines";
import { LocationButton,LocationSheet,PickupDistance,saveSearch } from "./location";
import { devicePlace,distanceLabel,distanceOrigin,findCity,metroOf,type Place } from "../../lib/feed/locations";
import {RestaurantPicker,RestaurantSheet} from "./restaurants";

// D-4/D-5: only the feed's About button uses the compact mark.
function FeedMark() {
  return (
    <svg data-testid="logo-icon" width="34" height="34" viewBox="0 0 64 64"
      aria-hidden="true" focusable="false" style={{ display: "block", flex: "none" }}>
      <g transform="rotate(-6 32 28)" fill={LOGO_RED}>
        <rect x="6" y="6" width="52" height="42" rx="12" />
        <path d="M36 44 L56 60 L52 44 Z" />
      </g>
      <path data-testid="logo-droplet" d="M32 14 C32 14 22 25 22 31 A10 10 0 0 0 42 31 C42 25 32 14 32 14 Z" fill="#fff" />
    </svg>
  );
}

// All can be pressed while a different button identifies the visible restaurant.
function currentCuisine(menu:HTMLDivElement|null) {
  return menu?.querySelector<HTMLButtonElement>('button[data-current="true"]')
    ?? (menu?.dataset.filtered==="true"
      ? menu.querySelector<HTMLButtonElement>('button[data-current][aria-pressed="true"]')
      : null);
}

function SlideMedia({entry,active,next,covered,dimmed,crossfade}:{entry:SlideDrop;covered:boolean;active:boolean;next:boolean;dimmed:boolean;crossfade:boolean}) {
  const video=useRef<HTMLVideoElement>(null);
  // Keep the same media element and timestamp while a sheet covers the feed.
  const resumeAfterSheet=useRef(true);
  const [failed,setFailed]=useState(false);
  const [allowed,setAllowed]=useState(false);
  const [ready,setReady]=useState(false);
  const [audible,setAudible]=useState(false);
  useEffect(()=>{
    const motion=matchMedia("(prefers-reduced-motion: reduce)");
    const sync=()=>setAllowed(!motion.matches&&!document.hidden);
    sync();motion.addEventListener("change",sync);document.addEventListener("visibilitychange",sync);
    return ()=>{motion.removeEventListener("change",sync);document.removeEventListener("visibilitychange",sync);};
  },[]);
  const clip=entry.run.video_url;
  const dual=clip?.startsWith("/feed-preview/") && clip.endsWith(".mp4");
  const mounted=(active||next)&&allowed&&!dimmed&&!failed&&!!entry.run.video_url;
  useEffect(()=>{
    const el=video.current;
    if(!active||!mounted){resumeAfterSheet.current=true;el?.pause();if(el)el.muted=true;setAudible(false);setReady(false);return;}
    if(el){
      el.muted=true;setAudible(false);
      if(covered||!resumeAfterSheet.current)return;
      let cancelled=false;
      void el.play().catch(()=>{if(!cancelled&&video.current===el)setFailed(true);});
      return ()=>{
        cancelled=true;
        resumeAfterSheet.current=!el.paused;
        el.pause();
        el.muted=true;
      };
    }
  },[active,mounted,covered]);
  function toggleSound(){
    const el=video.current;if(!el||!active||!ready)return;
    el.muted=!el.muted;setAudible(!el.muted);
  }
  return <div className={"p1a-media"+(dimmed?" p1a-dimmed":"")+(crossfade?" p1c-enter-media":"")} data-testid="p1a-media">
    <img className="p1a-poster" src={entry.run.poster_url} alt="" draggable={false} aria-hidden="true"/>
    {mounted&&<video ref={video} src={dual?undefined:clip!} poster={entry.run.poster_url} muted={!audible} loop playsInline preload="metadata" aria-hidden="true"
      data-ready={active&&ready} onPlaying={()=>setReady(true)} onError={()=>{setFailed(true);setReady(false);}}>
      {dual&&clip&&<><source src={clip} type="video/mp4"/><source src={clip.replace(/\.mp4$/, ".webm")} type="video/webm"/></>}
    </video>}
    {active&&mounted&&ready&&<button type="button" className="p1c-video-toggle" aria-label={audible?"Mute video":"Unmute video"} onClick={toggleSound}/>}
  </div>;
}
export function FaceSlide({slide,entry,active,next,covered,now,settings,customer,onDetails,onSelect,viewer,browsing,onPrecise}:{onPrecise:(place:Place)=>Promise<void>;browsing?:string;viewer?:Place;slide:RestaurantSlide;entry:SlideDrop;active:boolean;next:boolean;covered:boolean;now:number;settings:FaceSettings;customer:FaceCustomer;onDetails:()=>void;onSelect:(id:string)=>void}) {
  const face=presentFace(entry.run,now,slide.area.time_zone,settings,customer);
  const summary=previewSummary(entry.run);
  const stock=face.fact.split(" · closes in ")[0];
  const tray=useTray(entry);
  const when=tray?.pickup??quietWhen(entry.run,now,slide.area.time_zone);
  const preview=!!entry.run.studioPreview&&settings.previewAsLive&&face.state==="live";
  const end=Date.parse(entry.run.closes_at);
  const clock=preview?<ClockReading full={settings.customerRehearsal} reading={{end,ms:end-now}} zone={slide.area.time_zone}/>:active&& !covered&&showClaimClock(face.action,!!tray,!!summary&&settings.trial==="marco")&&<DropClock key={entry.run.id} entry={entry} settings={settings} zone={slide.area.time_zone}/>;
  const details=<button type="button" className="p1a-quiet" data-testid="p1a-quiet" aria-label={"View details: "+when+" · "+slide.area.name} onClick={onDetails}>{summary?<span>View details</span>:null}<span className="p1a-up" aria-hidden="true" />{!summary&&<span>{when} · {slide.area.name}</span>}</button>;
  const previous=useRef(entry.run.poster_url);
  const [oldPoster,setOldPoster]=useState<string|null>(null);
  useEffect(()=>{
    if(previous.current===entry.run.poster_url)return;
    const old=previous.current;previous.current=entry.run.poster_url;
    if(matchMedia("(prefers-reduced-motion: reduce)").matches){setOldPoster(null);return;}
    setOldPoster(old);const timer=window.setTimeout(()=>setOldPoster(null),150);
    return ()=>window.clearTimeout(timer);
  },[entry.run.poster_url]);
  const distance=viewer?distanceLabel(slide,viewer):"";
  return <section className="p1a-slide" aria-label={slide.restaurant.name} aria-hidden={!active} inert={!active} data-testid="p1a-slide" data-active={active} data-state={face.state} data-food={!!summary} data-rehearsal={settings.customerRehearsal||undefined}>
    {oldPoster&&<img className="p1c-old-poster" src={oldPoster} alt="" aria-hidden="true" draggable={false}/>}
    <SlideMedia key={entry.drop.id+":"+entry.run.id+":"+entry.run.video_url} entry={entry} active={active} next={next} covered={covered} dimmed={face.dimmed} crossfade={!!oldPoster}/>
    <div className="p1a-top-fade" aria-hidden="true" />
    <div className="p1a-bottom-fade" aria-hidden="true" />
    <div className="p1a-content" data-testid="p1a-content">
      <p className="p1a-restaurant" data-testid="p1a-restaurant">
        {summary&&<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.8"/></svg>}
        {slide.restaurant.name}{summary&&(!distance||browsing!==slide.area.slug)&&" · "+slide.area.name}
        {distance&&viewer&&<>
          <span aria-hidden="true" className="distance-dot">·</span>
          <PickupDistance label={distance} viewer={viewer} onPrecise={onPrecise}/>
        </>}
      </p>
      {(slide.drops.length===2||slide.restaurant.id==="saffron-table"&&slide.drops.some(d=>d.drop.id==="biryani-test-tray"))&&<div className="p1a-pills" data-testid="p1a-pills" aria-label="Drop choices">
        {slide.drops.map(d=><button key={d.drop.id} type="button" className="p1c-pill-target" aria-pressed={entry.drop.id===d.drop.id} data-selected={entry.drop.id===d.drop.id} onClick={()=>onSelect(d.drop.id)}>
          <span className={"p1a-pill"+(entry.drop.id===d.drop.id?" p1a-pill-current":"")}>{d.run.short_name??d.run.name}</span>
        </button>)}
      </div>}
      {entry.run.occasion&&<span className="drop-occasion" data-testid="drop-occasion">{entry.run.occasion}</span>}
      {summary?<div className="food-copy">
        <h1 className="p1a-name" data-testid="p1a-name">
          <button type="button" onClick={onDetails}>{entry.run.name}</button>
        </h1>
        <strong className="food-price" data-testid="p1a-price">{face.price}</strong>
        <p className="food-summary">{summary}</p>
        <div className="food-pickup" data-testid="p1a-facts">
          <button type="button" onClick={onDetails}>
            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7.5 3v4M16.5 3v4M3 10h18"/></svg>
            <span className="pickup-label">{entry.run.format==="dine_in"?"Dine in":"Pickup"}</span>
            <span className="pickup-time" data-range={tray?true:undefined}>{when}</span>
            <span className="food-availability" data-testid="p1a-fact">{tray?tray.stock:active&&settings.trial==="marco"?<TestStock key={entry.drop.id} entry={entry} fact={stock}/>:stock}</span>
          </button>
          {clock}
        </div>
      </div>:<>
      <h1 className="p1a-name" data-testid="p1a-name">{entry.run.name}</h1>
      <p className="p1a-facts" data-testid="p1a-facts"><strong data-testid="p1a-price">{face.price}</strong><span key={stock} data-testid="p1a-fact">{stock}</span></p>
      </>}
      {preview?<button type="button" className={settings.studioTest?"p1a-button trial-cta":"p1a-button preview-claim"} data-testid="p1a-action" disabled={!settings.studioTest} onClick={settings.studioTest?.open}>{settings.studioTest?.paid?"View my pass":"Claim for "+face.price}</button>:tray?<Reserve/>:summary&&active&&settings.trial==="marco"?<TestAction key={entry.drop.id} entry={entry} slide={slide} settings={settings}/>:face.plainStatus?<span className="p1a-plain-status" data-testid="p1a-action">{face.action}</span>:<button type="button" className="p1a-button" data-testid="p1a-action" disabled>{face.action}</button>}
      {summary?details:<div className="still-pickup" data-testid="still-pickup">{details}{clock}</div>}
    </div>
  </section>;
}

type Gesture={x:number;y:number;id:number;width:number;axis:"horizontal"|"vertical"|null};
const SEEN="hellodrop_p1c_fixture_seen";
function FeedFace({snapshot:inventory,initial,settings,canonical,customer=anonymous,onDelay,place,onOrigin,viewer,onPrecise}:LocationProps & {place?:Place;snapshot:FeedSnapshot;initial:View;settings:FaceSettings;canonical:boolean;customer?:FaceCustomer;onDelay:(ms:number)=>void}) {
  const [activeId,setActiveId]=useState(initial.snapshot.slides[initial.index]?.restaurant.id??"");
  const [selection,setSelection]=useState<Record<string,string>>(()=>initial.index>=0?{[initial.snapshot.slides[initial.index].restaurant.id]:initial.selectedDrop}:{});
  const [filter,setFilter]=useState<string|null>(null);
  const [pin,setPin]=useState<string>();
  const [jump,setJump]=useState(false);
  const [hint,setHint]=useState(false);
  const groups=useMemo(()=>cuisineGroups(inventory.slides),[inventory.slides]);
  const discovery=groups.some(g=>g.restaurants.length>1) ||
    (inventory.slides.length>MAX_RESTAURANTS_PER_AREA && inventory.slides.some(s=>!!previewSummary(s.drops[0].run)));
  const filtered=discovery?groups.find(g=>g.cuisine.id===filter):undefined;
  const snapshot=useMemo(()=>({
    now:inventory.now,
    slides:filtered?.restaurants??(discovery&&!place?mainRestaurants(inventory.slides,pin):inventory.slides),
  }),[inventory,discovery,filtered,pin,place]);
  const index=Math.max(0,snapshot.slides.findIndex(s=>s.restaurant.id===activeId));
  const slide=snapshot.slides[index];
  // The picker, position and swipe track refer to the same restaurants.
  const group=filtered??(slide&&(discovery||place)?{
    cuisine:{...slide.cuisine,label:"All"},restaurants:[...snapshot.slides]
  }:undefined);
  const entry=slide?selectedEntry(slide,selection,snapshot.now):undefined;
  const showFood=!!entry&&!!previewSummary(entry.run);
  const [sheet,setSheet]=useState<SheetKind|null>(null);
  const [drag,setDrag]=useState(0);
  const [dragging,setDragging]=useState(false);
  const [width,setWidth]=useState(390);
  const [nudge,setNudge]=useState(false);
  const viewport=useRef<HTMLDivElement>(null);
  const menu=useRef<HTMLDivElement>(null);
  const surface=useRef<HTMLDivElement>(null);
  const start=useRef<Gesture|null>(null);
  const trigger=useRef<HTMLElement|null>(null);
  const suppressClick=useRef(false);
  const highlighted=snapIndex(index,Math.sign(-drag)*Math.floor(Math.abs(drag)/width+.5),snapshot.slides.length);

  // A browser fling can consume the next tap even with touch-action:none.
  // Claim moves only on the custom swipe surface. The menu and sheets scroll normally.
  const hasSlide=!!slide;
  useEffect(()=>{
    const el=surface.current;
    if(!el)return;
    function claimSwipe(event:TouchEvent){
      if(event.touches.length===1&&event.cancelable)event.preventDefault();
    }
    el.addEventListener("touchmove",claimSwipe,{passive:false});
    return ()=>el.removeEventListener("touchmove",claimSwipe);
  },[hasSlide]);
  useEffect(()=>{
    if(!viewport.current)return;
    const resize=()=>setWidth(viewport.current?.clientWidth||390);
    const observer=new ResizeObserver(resize);observer.observe(viewport.current);resize();return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    // A deterministic diagnostic screenshot isn't a customer visit.
    if(!canonical||snapshot.slides.length<2)return;
    try{
      if(localStorage.getItem(SEEN))return;
      localStorage.setItem(SEEN,"1");
      if(!matchMedia("(prefers-reduced-motion: reduce)").matches)setNudge(true);
    }catch{/* private/browser storage failure must never break the feed */}
  },[canonical]);
  useEffect(()=>{
    const parent=menu.current;
    const current=currentCuisine(parent);
    if(!parent||!current)return;
    const a=parent.getBoundingClientRect(),b=current.getBoundingClientRect();
    if(b.left<a.left)parent.scrollLeft-=a.left-b.left;
    if(b.right>a.right)parent.scrollLeft+=b.right-a.right;
  },[highlighted,filtered?.cuisine.id]);
  useEffect(()=>{
    if(!hint)return;
    const timer=window.setTimeout(()=>setHint(false),3600);
    return ()=>window.clearTimeout(timer);
  },[hint]);
  useEffect(()=>{
    if(filter&&!filtered)setFilter(null);
    if(sheet==="restaurants"&&(!group||group.restaurants.length<2))setSheet(null);
  },[filter,filtered,group,sheet]);
  useEffect(()=>{
    if(slide&&entry)onDelay(refreshDelay(presentFace(entry.run,snapshot.now,slide.area.time_zone,settings,customer)));
  },[slide,entry,snapshot.now,settings.claimsPaused,settings.livePayments,settings.dropListEnabled,customer,onDelay]);
  useEffect(()=>{
    if((settings.trial==="hold"||settings.trial==="simulate")&&location.hash==="#checkout"&&
       (entry?.run.id==="run-biryani"||entry?.drop.restaurant_id.startsWith("studio-")))open("checkout");
  },[]);
  // Canonical area entry becomes a shareable current-drop address without
  // adding history. The root query fixtures retain their diagnostic URLs.
  useEffect(()=>{
    if(!place&&slide&&entry&&((canonical&&location.pathname.split("/").filter(Boolean).length===1)||slide.restaurant.id!==activeId))
      window.history.replaceState(window.history.state,"",dropPath(slide,entry)+(settings.trial==="marco"?referral:""));
  },[canonical,slide,entry,activeId,place]);

  useEffect(()=>{
    if(slide&&entry)document.title=dropTitle(entry.run)+" at "+slide.restaurant.name;
  },[slide,entry]);
  function address(s:RestaurantSlide,d:SlideDrop){
    if(place)return; // Keep the saved radius on refresh. Sharing uses the dish permalink.
    const path=dropPath(s,d)+(settings.trial==="marco"?referral:"");
    if(location.pathname!==path||location.search)window.history.replaceState(window.history.state,"",path);
  }
  function go(nextIndex:number,keyboard=false){
    setJump(false);setHint(false);setNudge(false);setDrag(0);setDragging(false);
    const next=snapshot.slides[snapIndex(index,nextIndex-index,snapshot.slides.length)];
    if(!next||next.restaurant.id===slide?.restaurant.id)return;
    visit(next,keyboard);
  }
  function visit(next:RestaurantSlide,keyboard=false){
    const chosen=selectedEntry(next,selection,snapshot.now);
    setSelection(prev=>({...prev,[next.restaurant.id]:chosen.drop.id}));
    setActiveId(next.restaurant.id);address(next,chosen);
    if(keyboard)requestAnimationFrame(()=>currentCuisine(menu.current)?.focus());
  }
  function changeCuisine(target?:CuisineGroup,pick?:RestaurantSlide){
    const stay=target?.restaurants.find(s=>s.restaurant.id===slide?.restaurant.id);
    const next=pick??(target?(stay??target.restaurants[0]):slide);
    if(!next)return;
    setNudge(false);setJump(true);setDrag(0);setDragging(false);
    setFilter(target?.cuisine.id??null);
    if(!target)setPin(next.restaurant.id);
    setHint(false);
    if(target&&target.restaurants.length>1&&!pick){
      try{
        if(!localStorage.getItem("hellodrop_cuisine_tip")){
          localStorage.setItem("hellodrop_cuisine_tip","1");setHint(true);
        }
      }catch{/* Filtering works without browser storage. */}
    }
    visit(next);
  }
  function choose(id:string){
    if(!slide)return;
    const chosen=slide.drops.find(d=>d.drop.id===id);if(!chosen||id===entry?.drop.id)return;
    setHint(false);setNudge(false);setSelection(prev=>({...prev,[slide.restaurant.id]:id}));address(slide,chosen);
  }
  function open(kind:SheetKind){
    if(sheet||kind==="details"&&!entry)return;
    setNudge(false);
    setHint(false);
    const fallback=viewport.current?.querySelector<HTMLElement>(kind==="checkout"?"[data-active=true] [data-testid=p1a-action]":kind==="location"?".location-trigger":kind==="restaurants"?".restaurant-picker":kind==="about"?"[data-testid=p1b-mark]":"[data-active=true] [data-testid=p1a-quiet]");
    trigger.current=document.activeElement instanceof HTMLElement&&viewport.current?.contains(document.activeElement)?document.activeElement:fallback??null;
    setSheet(kind);
  }
  function close(){setSheet(null);requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));}
  useEffect(()=>{
    const keys=(e:globalThis.KeyboardEvent)=>{
      if(sheet||e.altKey||e.metaKey||e.ctrlKey)return;
      if(e.key==="ArrowUp"){e.preventDefault();open("details");}
      if(e.key==="ArrowRight"||e.key==="ArrowLeft"){e.preventDefault();go(index+(e.key==="ArrowRight"?1:-1),true);}
    };
    document.addEventListener("keydown",keys);return ()=>document.removeEventListener("keydown",keys);
  });
  function down(e:PointerEvent<HTMLDivElement>){
    if(sheet||!e.isPrimary||e.button!==0)return;
    setJump(false);setHint(false);setNudge(false);suppressClick.current=false;
    start.current={x:e.clientX,y:e.clientY,id:e.pointerId,width:e.currentTarget.clientWidth,axis:null};
    if(e.target instanceof Element&&!e.target.closest("button,a,input"))e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e:PointerEvent<HTMLDivElement>){
    const p=start.current;if(!p||p.id!==e.pointerId)return;
    const dx=e.clientX-p.x,dy=e.clientY-p.y;
    if(!p.axis)p.axis=swipeAxis(dx,dy);
    if(p.axis){
      if(!e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.setPointerCapture(e.pointerId);
      suppressClick.current=true;
    }
    if(p.axis==="horizontal"){
      setDragging(true);
      setDrag(Math.min(index>0?p.width:0,Math.max(index<snapshot.slides.length-1?-p.width:0,dx)));
    }
  }
  function up(e:PointerEvent<HTMLDivElement>){
    const p=start.current;if(!p||p.id!==e.pointerId)return;
    start.current=null;setDragging(false);setDrag(0);
    const dx=e.clientX-p.x,dy=e.clientY-p.y;
    if(sheet)return;
    if(p.axis!=="horizontal"&&sheetSwipe(dx,dy,"up")){suppressClick.current=true;open("details");return;}
    const delta=p.axis!=="vertical"?slideDelta(dx,dy):0;
    if(delta){suppressClick.current=true;go(index+delta);}
  }
  function cancel(){start.current=null;setDrag(0);setDragging(false);}
  const area=slide?.area??initial.area;
  const city=place?.city??((canonical||showFood)?findCity(area.slug):undefined);
  const mileageOrigin=distanceOrigin(viewer,city,place);
  const neighbour=fixtureTables.areas.find(a=>a.id!==area.id);
  const studio=entry?.drop.id==="biryani-test-tray"||entry?.drop.restaurant_id.startsWith("studio-")===true;
  const checkout=()=>{
    if(sheet==="details")setSheet("checkout");
    else open("checkout");
  };
  const ordinary=useReservation(!studio&&((settings.trial==="hold"&&!settings.claimsPaused)||settings.trial==="simulate"),checkout,settings.trial==="simulate");
  const linked=useReservation(studio&&settings.trial==="simulate",checkout,true,true,studio?entry?.run.id:undefined);
  const reservation=studio?linked:ordinary;
  return <Reservation.Provider value={reservation}><main className="p1a-shell" data-testid="p1a-shell" style={{"--hd-logo-red":LOGO_RED} as CSSProperties}>
    <div className="p1a-viewport" data-testid="p1a-viewport" ref={viewport}>
      <div inert={!!sheet} aria-hidden={!!sheet} style={{height:"100%"}}>
      <header className="p1a-header" data-located={!!city} data-food={showFood} data-testid="p1a-header">
        <button type="button" className="p1a-mark" data-testid="p1b-mark" aria-label="About HelloDrop" onClick={()=>open("about")}><FeedMark/></button>
        {city&&<LocationButton city={city} place={place} onOpen={()=>open("location")}/>}
        {(discovery||snapshot.slides.length>1)&&<div className="p1a-menu" data-testid="p1a-menu" ref={menu} aria-label="Restaurant cuisines" data-filtered={!!filtered}>
          {discovery&&<button type="button" className="p1a-menu-word cuisine-all"
            aria-pressed={!filtered} onClick={()=>{if(filtered)changeCuisine();}}>All</button>}
          {groups.map(g=>{
            const current=g.cuisine.id===snapshot.slides[highlighted]?.cuisine.id;
            const selected=filtered===g;
            return <button type="button" key={g.cuisine.id} data-current={current}
              aria-current={current?"true":undefined} aria-pressed={discovery?selected:undefined}
              aria-label={g.cuisine.label} className="p1a-menu-word"
              onClick={()=>discovery?changeCuisine(selected?undefined:g):go(snapshot.slides.indexOf(g.restaurants[0]))}>
              {g.cuisine.label}{selected&&<span className="cuisine-count">{g.restaurants.length}</span>}
            </button>;
          })}
        </div>}
        {group&&group.restaurants.length>1&&<RestaurantPicker group={group} current={slide.restaurant.id}
          selection={selection} now={snapshot.now} onOpen={()=>open("restaurants")}/>}
        {hint&&filtered&&<span className="cuisine-tip" role="status">Swipe for more · Tap All to reset</span>}
      </header>
      {/* Keep gesture capture on the stationary surface, not the translating
          track: the outgoing inert slide may cover the next pointerdown. */}
      {slide?<div ref={surface} className="p1c-gesture-surface" data-testid="p1c-gesture-surface"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={e=>{if(start.current?.id===e.pointerId)cancel();}}
        onLostPointerCapture={e=>{if(e.target===e.currentTarget&&start.current?.id===e.pointerId&&!e.currentTarget.hasPointerCapture(e.pointerId))cancel();}}
        onDragStart={e=>e.preventDefault()}
        onClickCapture={e=>{if(suppressClick.current&&e.detail!==0){e.preventDefault();e.stopPropagation();suppressClick.current=false;}}}>
        <div className="p1a-track" data-testid="p1c-track" data-dragging={dragging} data-jump={jump} data-nudge={nudge} style={{"--p1c-position":`calc(-${index*100}% + ${drag}px)`,"--p1c-nudge":index===snapshot.slides.length-1?"64px":"-64px"} as CSSProperties}
          onAnimationEnd={e=>{if(e.animationName==="p1c-nudge")setNudge(false);}}>
          {snapshot.slides.map((s,i)=><FaceSlide key={s.restaurant.id} browsing={place?.range==="metro"?undefined:city?.slug} viewer={mileageOrigin} onPrecise={onPrecise} slide={s} entry={selectedEntry(s,selection,snapshot.now)} active={i===index} next={i===index+1} covered={!!sheet} now={snapshot.now} settings={settings} customer={customer} onDetails={()=>open("details")} onSelect={choose}/>)}
        </div>
      </div>:city?<div className="p1c-empty nearby-empty">
        <h1>{place?"No Drops within "+place.range+" miles of "+city.name:"No Drops in "+city.name+" right now"}</h1>
        <form method="post" action="/p1a-preview/area">
          <input type="hidden" name="area" value={city.slug}/>
          <button type="submit" name="range" value="metro">Browse {metroOf(city).name}</button>
        </form>
        <button type="button" onClick={()=>open("location")}>Change city</button>
      </div>:<div className="p1c-empty" data-testid="p1c-empty"><h1>No Drops near {area.name} right now</h1>{neighbour&&<a href={"/"+neighbour.slug}>See Drops in {neighbour.name}</a>}</div>}
      </div>
      {sheet==="restaurants"&&group&&<RestaurantSheet viewer={mileageOrigin} group={group} current={slide.restaurant.id}
        selection={selection} now={snapshot.now} settings={settings} customer={customer} onClose={close}
        onPick={picked=>{changeCuisine(filtered,picked);close();}}/>}
      {sheet==="location"&&city&&<LocationSheet viewer={viewer} onOrigin={onOrigin} initial={city} place={place} now={snapshot.now} onClose={close}/>}
      {sheet&&sheet!=="location"&&sheet!=="restaurants"&&<FeedSheet kind={sheet} onClose={close} onChange={()=>setSheet(place||(city&&!fixtureTables.areas.some(a=>a.slug===city.slug))?"location":"area")} slide={slide} entry={entry} area={place?initial.area:area} now={snapshot.now} settings={settings} customer={customer}/>}
    </div>
  </main></Reservation.Provider>;
}

type LocationProps={viewer?:Place;onOrigin:(place:Place)=>void;onPrecise:(viewer:Place)=>Promise<void>};
type FeedProps={viewer?:Place;request:PreviewRequest;initial:View;settings:FaceSettings};
export function FixtureFeed(props:FeedProps){
  const [refined,setRefined]=useState<FeedProps>();
  const [precise,setPrecise]=useState<Place>();
  function applyOrigin(place:Place){
    const request:PreviewRequest={kind:"nearby",place,linked:props.request.linked};
    const result=readPreview(request);
    if(result.kind==="view"){
      window.history.replaceState(window.history.state,"","/nearby"+(props.settings.trial==="marco"?referral:""));
      setRefined({...props,request,initial:result.view});
    }
  }
  useEffect(()=>{
    const {request}=props;
    if(request.kind==="fixture"||!navigator.permissions||precise)return;
    // A late fix may update mileage. Never move a selected market, a shared
    // dish, or a feed someone is already interacting with.
    let cancelled=false;
    let follow=request.kind==="nearby"&&request.place.source!=="saved"&&!refined;
    const stop=()=>{follow=false;};
    window.addEventListener("pointerdown",stop,{once:true});
    window.addEventListener("keydown",stop,{once:true});
    const limit=window.setTimeout(stop,1800);
    void navigator.permissions.query({name:"geolocation"}).then(permission=>{
      if(cancelled||permission.state!=="granted")return;
      navigator.geolocation?.getCurrentPosition(({coords})=>{
        if(cancelled||permission.state!=="granted"||document.hidden)return;
        const fix=devicePlace(coords,request.kind==="nearby"?request.place.range:"10");
        if(!fix)return;
        setPrecise(fix);
        if(follow)applyOrigin(fix);
      },()=>{}, {timeout:7000,maximumAge:30000,enableHighAccuracy:true});
    }).catch(()=>{ /* Keep the network estimate when Permissions is unavailable. */ });
    return ()=>{cancelled=true;clearTimeout(limit);window.removeEventListener("pointerdown",stop);window.removeEventListener("keydown",stop);};
  },[props,refined,precise]);
  const [revision,setRevision]=useState(0);
  return <Visit key={revision+"-"+(refined?JSON.stringify(refined.request):"initial")} {...(refined??props)}
    viewer={precise??props.viewer} onPrecise={async fix=>{
      if((refined??props).request.kind==="nearby"){
        await saveSearch(fix.range);
        applyOrigin(fix);
      }
      setPrecise(fix);
    }}
    onOrigin={place=>{if(place.source==="device")setPrecise(place);applyOrigin(place);setRevision(n=>n+1);}}/>;
}

function Visit({request,initial,settings,onOrigin,viewer,onPrecise}:FeedProps & LocationProps){
  const [snapshot,setSnapshot]=useState(initial.snapshot);
  const [delay,setDelay]=useState(30000);
  const origin=useRef<number|null>(null);
  const previewNow=useMemo(()=>()=>initial.snapshot.now+Math.max(0,Date.now()-(origin.current??Date.now())),[initial.snapshot.now]);
  const liveSettings={...settings,claimsPaused:settings.claimsPaused||initial.paused};
  useEffect(()=>{
    origin.current??=Date.now();
    const sync=()=>{
      if(document.hidden)return;
      const now=previewNow();
      const next=readPreview(request,now,initial.snapshot.slides.map(s=>s.restaurant.id));
      if(next.kind==="view")setSnapshot(old=>keepVisitOrder(old,next.view.snapshot));
    };
    const timer=window.setInterval(sync,delay);window.addEventListener("pageshow",sync);document.addEventListener("visibilitychange",sync);
    return ()=>{clearInterval(timer);window.removeEventListener("pageshow",sync);document.removeEventListener("visibilitychange",sync);};
  },[request,delay,initial.snapshot.now]);
  return <PreviewClock.Provider value={previewNow}><FeedFace viewer={viewer} onPrecise={onPrecise} onOrigin={onOrigin} place={request.kind==="nearby"?request.place:undefined} snapshot={snapshot} initial={initial} settings={liveSettings} canonical={request.kind==="route"} onDelay={setDelay}/></PreviewClock.Provider>;
}
