"use client";

import { useEffect,useRef,useState,type PointerEvent } from "react";
import { LogoIcon } from "../logo-icon";
import { anonymous,presentFace,quietWhen,refreshDelay,type FaceCustomer,type FaceSettings } from "../../lib/feed/face";
import { fixtureView,type FixtureKey } from "../../lib/feed/fixtures";
import type { FeedSnapshot,RestaurantSlide,SlideDrop } from "../../lib/feed/model";
import {FeedSheet,type SheetKind} from "./sheets";
import {sheetSwipe} from "../../lib/feed/sheets";
import "./face.css";

function SlideMedia({entry,active,dimmed}:{entry:SlideDrop;active:boolean;dimmed:boolean}) {
  const video=useRef<HTMLVideoElement>(null);
  const [failed,setFailed]=useState(false);
  const [play,setPlay]=useState(false);
  useEffect(()=>{
    if (!active||dimmed||!entry.run.video_url) {setPlay(false);return;}
    const motion=matchMedia("(prefers-reduced-motion: reduce)");
    const sync=()=>setPlay(!motion.matches&&!document.hidden);
    sync();motion.addEventListener("change",sync);document.addEventListener("visibilitychange",sync);
    return ()=>{motion.removeEventListener("change",sync);document.removeEventListener("visibilitychange",sync);};
  },[active,dimmed,entry.run.video_url]);
  useEffect(()=>{const el=video.current;if(el&&play&&!failed)void el.play().catch(()=>setFailed(true));else el?.pause();},[play,failed]);
  return <div className={"p1a-media"+(dimmed?" p1a-dimmed":"")} data-testid="p1a-media" aria-hidden="true">
    <img className="p1a-poster" src={entry.run.poster_url} alt="" draggable={false} />
    {active&&!dimmed&&play&&!failed&&entry.run.video_url&&<video ref={video} src={entry.run.video_url} poster={entry.run.poster_url} muted loop playsInline preload="metadata" onError={()=>setFailed(true)} />}
  </div>;
}
function FaceSlide({slide,entry,active,now,settings,customer,onDetails}:{slide:RestaurantSlide;entry:SlideDrop;active:boolean;now:number;settings:FaceSettings;customer:FaceCustomer;onDetails:()=>void}) {
  const face=presentFace(entry.run,now,slide.area.time_zone,settings,customer);
  return <section className="p1a-slide" aria-label={slide.restaurant.name} aria-hidden={!active} inert={!active} data-testid="p1a-slide" data-active={active} data-state={face.state}>
    <SlideMedia entry={entry} active={active} dimmed={face.dimmed} />
    <div className="p1a-top-fade" aria-hidden="true" />
    <div className="p1a-bottom-fade" aria-hidden="true" />
    <div className="p1a-content" data-testid="p1a-content">
      <p className="p1a-restaurant" data-testid="p1a-restaurant">{slide.restaurant.name}</p>
      {slide.drops.length===2&&<div className="p1a-pills" data-testid="p1a-pills" aria-label="Drop choices (preview only)">
        {slide.drops.map(d=><span key={d.drop.id} className={"p1a-pill"+(entry.drop.id===d.drop.id?" p1a-pill-current":"")} data-selected={entry.drop.id===d.drop.id}>{d.run.short_name}</span>)}
      </div>}
      <h1 className="p1a-name" data-testid="p1a-name">{entry.run.name}</h1>
      <p className="p1a-facts" data-testid="p1a-facts"><strong data-testid="p1a-price">{face.price}</strong><span key={face.fact} data-testid="p1a-fact">{face.fact}</span></p>
      {face.plainStatus?<span className="p1a-plain-status" data-testid="p1a-action">{face.action}</span>:<button type="button" className="p1a-button" data-testid="p1a-action" disabled>{face.action}</button>}
      <button type="button" className="p1a-quiet" data-testid="p1a-quiet" aria-label={"View details: "+quietWhen(entry.run,now,slide.area.time_zone)+" · "+slide.area.name} onClick={onDetails}><span className="p1a-up" aria-hidden="true" /><span>{quietWhen(entry.run,now,slide.area.time_zone)} · {slide.area.name}</span></button>
    </div>
  </section>;
}
/** P1a static face surface. All future-action controls are represented as
 * noninteractive preview elements, never dead links; P1c/F2 own behaviors. */
export function FeedFace({snapshot,index,selectedDrop,settings,customer=anonymous}:{snapshot:FeedSnapshot;index:number;selectedDrop:string;settings:FaceSettings;customer?:FaceCustomer}) {
  const [sheet,setSheet]=useState<SheetKind|null>(null);
  const trigger=useRef<HTMLElement|null>(null);
  const viewport=useRef<HTMLDivElement>(null);
  const start=useRef<{x:number;y:number;id:number}|null>(null);
  const slide=snapshot.slides[index];
  const entry=slide.drops.find(d=>d.drop.id===selectedDrop)??slide.drops[0];
  const open=(kind:SheetKind)=>{
    if(sheet)return;
    const fallback=viewport.current?.querySelector<HTMLElement>(kind==="about"?"[data-testid=p1b-mark]":"[data-active=true] [data-testid=p1a-quiet]");
    trigger.current=document.activeElement instanceof HTMLElement && viewport.current?.contains(document.activeElement)?document.activeElement:fallback??null;
    setSheet(kind);
  };
  const close=()=>{setSheet(null);requestAnimationFrame(()=>trigger.current?.focus());};
  useEffect(()=>{
    const keys=(e:globalThis.KeyboardEvent)=>{if(!sheet&&e.key==="ArrowUp"){e.preventDefault();open("details");}};
    document.addEventListener("keydown",keys);return()=>document.removeEventListener("keydown",keys);
  },[sheet]);
  const down=(e:PointerEvent<HTMLDivElement>)=>{
    if(sheet||!e.isPrimary||e.button!==0)return;
    start.current={x:e.clientX,y:e.clientY,id:e.pointerId};
    // Keep the swipe even when a mouse leaves the slide. Do not capture
    // button pointers: their existing taps must retain native click semantics.
    if(e.target instanceof Element&&!e.target.closest("button,a,input"))e.currentTarget.setPointerCapture(e.pointerId);
  };
  const up=(e:PointerEvent<HTMLDivElement>)=>{
    const p=start.current;if(!p||p.id!==e.pointerId)return;
    start.current=null;
    if(!sheet&&sheetSwipe(e.clientX-p.x,e.clientY-p.y,"up"))open("details");
  };
  return <main className="p1a-shell" data-testid="p1a-shell">
    <div className="p1a-viewport" data-testid="p1a-viewport" ref={viewport}>
      <div inert={!!sheet} aria-hidden={!!sheet} style={{height:"100%"}}>
      <header className="p1a-header" data-testid="p1a-header">
        <button type="button" className="p1a-mark" data-testid="p1b-mark" aria-label="About HelloDrop" onClick={()=>open("about")}><LogoIcon size={34}/></button>
        {snapshot.slides.length>1&&<div className="p1a-menu" data-testid="p1a-menu" aria-label="Restaurant cuisines">
          {snapshot.slides.map((s,i)=><span key={s.restaurant.id} data-current={i===index} className="p1a-menu-word">{s.cuisine.label}</span>)}
        </div>}
      </header>
      <div className="p1a-track" style={{transform:"translateX(-"+index*100+"%)"}} onPointerDown={down} onPointerUp={up} onPointerCancel={()=>{start.current=null;}} onLostPointerCapture={()=>{start.current=null;}} onDragStart={e=>e.preventDefault()}>
        {snapshot.slides.map((slide,i)=>{
          const active=i===index;
          const entry=(active&&slide.drops.find(d=>d.drop.id===selectedDrop))||slide.drops[0];
          return <FaceSlide key={slide.restaurant.id} slide={slide} entry={entry} active={active} now={snapshot.now} settings={settings} customer={customer} onDetails={()=>open("details")}/>;
        })}
      </div>
      </div>
      {sheet&&<FeedSheet kind={sheet} onClose={close} onChange={()=>setSheet("area")} slide={slide} entry={entry} now={snapshot.now} settings={settings} customer={customer}/>}
    </div>
  </main>;
}
/** Stable fixture selection; re-read at v9 cadence and on resume.
 * The data source is fixed in P1a; later API adapter replaces it. */
export function FixtureFeed({fixture,settings}:{fixture:FixtureKey;settings:FaceSettings}) {
  const initial=fixtureView(fixture);
  const [snapshot,setSnapshot]=useState(initial.snapshot);
  const liveSettings={...settings,claimsPaused:settings.claimsPaused||initial.paused};
  const active=snapshot.slides[initial.index];
  const entry=active.drops.find(d=>d.drop.id===initial.selectedDrop)!;
  const presentation=presentFace(entry.run,snapshot.now,active.area.time_zone,liveSettings);
  const delay=refreshDelay(presentation);
  const origin=useRef<number|null>(null);
  useEffect(()=>{
    origin.current??=Date.now();
    const sync=()=>{
      if(document.hidden)return;
      const now=initial.snapshot.now+Math.max(0,Date.now()-origin.current!);
      setSnapshot(fixtureView(fixture,now).snapshot);
    };
    const timer=window.setInterval(sync,delay);window.addEventListener("pageshow",sync);document.addEventListener("visibilitychange",sync);
    return ()=>{clearInterval(timer);window.removeEventListener("pageshow",sync);document.removeEventListener("visibilitychange",sync);};
  },[fixture,delay,initial.snapshot.now]);
  return <FeedFace snapshot={snapshot} index={initial.index} selectedDrop={initial.selectedDrop} settings={liveSettings}/>;
}
