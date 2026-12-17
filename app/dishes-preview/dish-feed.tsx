"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { LogoIcon } from "../logo-icon";
import { FeedSheet } from "../p1a-preview/sheets";
import { anonymous, presentFace, quietWhen, wholeDollars, type FaceSettings } from "../../lib/feed/face";
import { sheetSwipe } from "../../lib/feed/sheets";
import { adjacent, countRestaurants, inArea, selectDrop, selectedChoices, type Choice, type Selection, type SortOrder } from "../../lib/feed/dish-selection";
import "../p1a-preview/face.css";
import "./dishes.css";

type Panel = "area"|"compare"|"about"|"details";
type Point = { id:number; x:number; y:number };
function Film({choice,blocked,dimmed}:{choice:Choice;blocked:boolean;dimmed:boolean}) {
  const {run} = choice.entry;
  const video=useRef<HTMLVideoElement>(null);
  const [paused,setPaused]=useState<boolean|null>(null);
  const [reduce,setReduce]=useState(true);
  const [visible,setVisible]=useState(false);
  const [ready,setReady]=useState(false);
  const [started,setStarted]=useState(false);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const motion=matchMedia("(prefers-reduced-motion: reduce)");
    const update=()=>{setReduce(motion.matches);setVisible(!document.hidden)};
    update();
    motion.addEventListener("change",update);
    document.addEventListener("visibilitychange",update);
    return ()=>{motion.removeEventListener("change",update);document.removeEventListener("visibilitychange",update)};
  },[]);
  const play=!(paused??reduce)&&visible&&!blocked&&!dimmed&&!failed;
  useEffect(()=>{
    const el=video.current;
    if (!el) return;
    if (!play) {el.pause();setStarted(false);return}
    let live=true;
    el.muted=true;
    el.play().catch(()=>{if(live)setFailed(true)});
    return ()=>{live=false;el.pause()};
  },[play]);
  return <>
    {run.video_url && <video ref={video} muted playsInline loop poster={run.poster_url} preload="metadata"
      onTimeUpdate={e=>{if(e.currentTarget.currentTime>0&&!e.currentTarget.paused){setReady(true);setStarted(true)}}}
      onError={e=>{if(e.target===e.currentTarget)setFailed(true)}} aria-hidden="true">
        <source src={run.video_url} type="video/mp4"/>
        <source src={run.video_url.replace(/\.mp4$/, ".webm")} type="video/webm"
          onError={()=>{if(video.current?.readyState===0)setFailed(true)}}/>
      </video>}
    {(!ready||failed||dimmed)&&<img className="dish-cover" alt="" draggable={false} src={run.poster_url}/>}
    <div className="dish-shade"/>
    {run.video_url&&!dimmed&&<button className="dish-film" aria-label={play?(started?"Pause video":"Loading video"):"Play video"} onClick={()=>{
      if(failed){setReady(false);setFailed(false);video.current?.load()}
      setPaused(play);
    }}>{!play&&!blocked&&<span>▶</span>}</button>}
  </>;
}

export function DishFeed({rows,initial,settings,now}:{rows:Choice[];initial:Selection;settings:FaceSettings;now:number}) {
  const [selection,setSelection]=useState(initial);
  const [panel,setPanel]=useState<Panel|null>(null);
  const [order,setOrder]=useState<SortOrder>("rank");
  const [notice,setNotice]=useState("");
  const dialog=useRef<HTMLDialogElement>(null);
  const trigger=useRef<HTMLElement|null>(null);
  const details=useRef<HTMLButtonElement>(null);
  const areaButton=useRef<HTMLButtonElement>(null);
  const strip=useRef<HTMLDivElement>(null);
  const start=useRef<Point|null>(null);
  const dragged=useRef(false);
  const {active,tabs,options,strip:items,count,grouped,variants}=selectedChoices(rows,selection,order);
  const places=new Map(rows.map(r=>[r.slide.area.slug,r.slide.area.name]));
  const city=selection.area ? places.get(selection.area) : "All areas";
  function choose(change:Parameters<typeof selectDrop>[2]) {
    const next=selectDrop(rows,selection,change);
    setNotice(change?.area!==undefined && next.group!==selection.group ? "Showing "+next.group+" in "+places.get(next.area??"") : "");
    setSelection(next);
    const url=new URL(location.href);
    url.searchParams.set("drop",next.id);
    if(next.area)url.searchParams.set("area",next.area);else url.searchParams.delete("area");
    history.replaceState(history.state,"",url);
    if(panel)close();
  }
  function step(direction:1|-1) {
    if(!active)return;
    const next=adjacent(grouped?items.map(i=>i.row):options,active,direction);
    if(next!==active)choose({id:next.entry.drop.id});
  }
  function open(kind:Panel,opener?:HTMLElement|null){
    trigger.current=opener??details.current;
    setPanel(kind);
  }
  function close(){
    dialog.current?.close();setPanel(null);
    requestAnimationFrame(()=>{(trigger.current?.isConnected?trigger.current:areaButton.current)?.focus({preventScroll:true})});
  }
  useEffect(()=>{
    if(panel==="compare"||panel==="area")dialog.current?.showModal();
  },[panel]);
  useEffect(()=>{
    strip.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:"nearest",inline:"nearest"});
  },[selection,order]);
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(panel||e.altKey||e.metaKey||e.ctrlKey||e.target instanceof HTMLSelectElement)return;
      if(e.key==="ArrowUp"){e.preventDefault();open("details",document.activeElement===document.body?details.current:document.activeElement as HTMLElement)}
      if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();step(e.key==="ArrowLeft"?-1:1)}
    }
    document.addEventListener("keydown",key);
    return ()=>document.removeEventListener("keydown",key);
  });
  function down(e:PointerEvent<HTMLElement>){
    dragged.current=false;
    if(!e.isPrimary||e.button!==0||!(e.target instanceof Element))return;
    const surface=e.target.closest<HTMLElement>(".dish-film,.dish-info,.dish-details");
    if(!surface)return;
    start.current={id:e.pointerId,x:e.clientX,y:e.clientY};
    surface.setPointerCapture(e.pointerId);
  }
  function up(e:PointerEvent<HTMLElement>){
    const p=start.current;
    if(!p||p.id!==e.pointerId)return;
    start.current=null;
    const dx=e.clientX-p.x,dy=e.clientY-p.y;
    dragged.current=Math.max(Math.abs(dx),Math.abs(dy))>=12;
    if(sheetSwipe(dx,dy,"up"))open("details");
    else if(Math.abs(dx)>=50&&Math.abs(dx)>Math.abs(dy))step(dx<0?1:-1);
  }
  if(!active)return <main>No Drops near {city} right now</main>;
  const {entry,slide}=active;
  const {run}=entry;
  const face=presentFace(run,now,slide.area.time_zone,settings);
  const comparison=grouped?items.map(i=>i.row):options;
  return <main className="dish-root" style={{backgroundImage:"url("+run.poster_url+")"}}>
    <section className="dish-phone">
      <div className="dish-stage" inert={!!panel} onPointerDown={down} onPointerUp={up} onPointerCancel={()=>{start.current=null;dragged.current=true}}
        onClickCapture={e=>{if(e.detail&&dragged.current){e.preventDefault();e.stopPropagation();dragged.current=false}}}>
        <Film key={run.id+run.video_url} choice={active} blocked={!!panel} dimmed={face.dimmed}/>
        <header><button aria-label="About HelloDrop" onClick={e=>open("about",e.currentTarget)}><LogoIcon size={38}/></button>
          <nav aria-label="Dish">{tabs.map(t=><button key={t} aria-current={t===selection.group} onClick={e=>{
            if(t!==selection.group)choose({group:t});
            else if(comparison.length>1)open("compare",e.currentTarget);
          }}>{t}</button>)}</nav>
        </header>
        <div className="dish-filters">
          {count>1&&<button onClick={e=>open("compare",e.currentTarget)} aria-haspopup="dialog">☷　{count} restaurants</button>}
          <button ref={areaButton} onClick={e=>open("area",e.currentTarget)} aria-haspopup="dialog">⌖　{city}</button>
        </div>
        {notice&&<p role="status">{notice}</p>}
        <div className="dish-bottom">
          {grouped&&<select aria-label="Variety" value={active.variant} onChange={e=>choose({id:options.find(o=>o.variant===e.target.value)?.entry.drop.id})}>
            {variants.map(v=><option key={v}>{v}</option>)}</select>}
          {items.length>1&&<div ref={strip} className="dish-thumbs" role="group" aria-label={selection.group+" choices"}>
            {items.map(({row:r,label})=><button key={r.entry.drop.id} aria-pressed={r===active}
              aria-label={[r.entry.run.name,r.slide.restaurant.name,r.slide.area.name,wholeDollars(r.entry.run.price_cents)].join(", ")}
              onClick={()=>choose({id:r.entry.drop.id})}>
              <img alt="" draggable={false} src={r.entry.run.poster_url}/>{label}</button>)}
          </div>}
          {/* Extend the View details target to the copy without adding a second tab stop.
              The stage suppresses clicks from completed drags before they reach here. */}
          <div className="dish-info" aria-live="polite" aria-atomic="true" onClick={()=>open("details")}>
            <div>⌖ {slide.restaurant.name} · {slide.area.name}</div>
            <h1>{run.name}</h1>
            <div>{active.contents} · Serves {active.servings}</div>
            <div className="dish-window"><span>Pickup {quietWhen(run,now,slide.area.time_zone)}</span><span>{face.fact}</span></div>
          </div>
          <button disabled className="dish-action">{face.action} · {face.price}</button>
          <button className="dish-details" ref={details} aria-haspopup="dialog" onClick={e=>open("details",e.currentTarget)}>View details <span aria-hidden="true">⌃</span></button>
        </div>
      </div>
      {(panel==="details"||panel==="about")&&<FeedSheet kind={panel} onClose={close} onChange={()=>setPanel("area")}
        slide={slide} entry={{...entry,run:{...run,description:run.description+" Serves "+active.servings+"."}}}
        area={{...slide.area,name:city??slide.area.name}} now={now} settings={settings} customer={anonymous}/>}
      <dialog ref={dialog} aria-labelledby="dish-heading" onCancel={e=>{e.preventDefault();close()}} onClick={e=>{
        if(e.target===dialog.current&&e.clientY<dialog.current.getBoundingClientRect().top)close()}}>
        <div className="dish-title"><h2 id="dish-heading">{panel==="area"?"Pickup area":selection.group}</h2><button aria-label="Close" onClick={close}>×</button></div>
        {panel==="area"&&[null,...places.keys()].map(a=>{
          const n=countRestaurants(inArea(rows,a).filter(r=>r.group===selection.group));
          return <button className="dish-row" key={a??"all"} aria-current={selection.area===a} onClick={()=>choose({area:a})}>
            {a?places.get(a):"All areas"}<small>{n?n+" for "+selection.group:"Other dishes"}</small></button>
        })}
        {panel==="compare"&&<>
          <div className="dish-sort">{count} restaurants · {city}<select aria-label="Sort restaurants" value={order} onChange={e=>setOrder(e.target.value as SortOrder)}>
            <option value="rank">Sort by</option><option value="price">Lowest price</option><option value="pickup">Earliest pickup</option><option value="servings">Most servings</option>
          </select></div>
          {comparison.map(r=><button className="dish-row" aria-current={r===active} key={r.entry.drop.id} onClick={()=>choose({id:r.entry.drop.id})}>
            <img alt="" src={r.entry.run.poster_url}/><span>{r.slide.restaurant.name}
              <small>{r.entry.run.name} · Serves {r.servings}</small>
              <small>{r.slide.area.name} · {quietWhen(r.entry.run,now,r.slide.area.time_zone)}</small></span>
            <strong>{wholeDollars(r.entry.run.price_cents)}</strong></button>)}
        </>}
      </dialog>
    </section>
  </main>;
}
