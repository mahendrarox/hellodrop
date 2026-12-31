"use client";
import {LogoIcon} from "../logo-icon";
import {seatingLine,serving} from "../../lib/drops/dine-in";
import {dropTitle,newDropText} from "../../lib/drops/occasion";
import { SheetLogo } from "../logo-lockup";
import {showClaimClock,DropClock,ClockReading} from "./drop-clock";
import {Checkout,Reserve,useTray} from "./reservation";
import {TestAction,TestInvite} from "./reserve";

import {useEffect,useRef,useState,type KeyboardEvent,type ReactNode,type TouchEvent} from "react";
import {presentFace,type FaceCustomer,type FaceSettings} from "../../lib/feed/face";
import {HOW_DROPS_WORK,shareCurrent,sheetFacts,sheetSwipe} from "../../lib/feed/sheets";
import {previewSummary} from "../../lib/feed/preview-food";
import {dropPath} from "../../lib/feed/navigation";
import {fixtureTables} from "../../lib/feed/fixtures";
import type {Area,RestaurantSlide,SlideDrop} from "../../lib/feed/model";

export type SheetKind="checkout"|"details"|"about"|"area"|"location"|"restaurants";
type Point={x:number;y:number;canDismiss:boolean};
export function SheetFrame({kind,children,onClose,ribbon,action}:{kind:SheetKind;children:ReactNode;onClose:()=>void;ribbon?:ReactNode;action?:ReactNode}){
  const panel=useRef<HTMLDivElement>(null);
  const scroll=useRef<HTMLDivElement>(null);
  const start=useRef<Point|null>(null);
  // The handle starts offscreen during the entry animation. Move focus,
  // but never let the browser reveal it by scrolling the underlying feed.
  useEffect(()=>{panel.current?.querySelector<HTMLElement>("[data-testid=p1b-handle]")?.focus({preventScroll:true});},[kind]);
  function keys(event:KeyboardEvent<HTMLDivElement>){
    if(event.key==="Escape"){event.preventDefault();event.stopPropagation();onClose();return;}
    if(event.key!=="Tab")return;
    const items=Array.from(panel.current?.querySelectorAll<HTMLElement>("summary,button:not(:disabled),input:not(:disabled),a[href],[tabindex='0']")??[]);
    const first=items[0],last=items[items.length-1];
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  }
  const point=(x:number,y:number,target:EventTarget)=>{
    // The header stays outside the scroll area. Pull it down at any reading position.
    const header=(kind==="details"||kind==="checkout")&&target instanceof Element&&!!target.closest(".p1b-details-header");
    start.current={x,y,canDismiss:header||(scroll.current?.scrollTop??0)<=0};
  };
  const end=(x:number,y:number)=>{const p=start.current;start.current=null;if(p?.canDismiss&&sheetSwipe(x-p.x,y-p.y,"down"))onClose();};
  function touchStart(event:TouchEvent){if(event.touches.length===1)point(event.touches[0].clientX,event.touches[0].clientY,event.target);else start.current=null;}
  function touchEnd(event:TouchEvent){if(event.changedTouches.length===1)end(event.changedTouches[0].clientX,event.changedTouches[0].clientY);}
  const handle=<button type="button" className="p1b-handle" aria-label="Close sheet" data-testid="p1b-handle" onClick={onClose}><span/></button>;
  return <div className="p1b-layer" data-testid="p1b-layer">
    <div className="p1b-backdrop" data-testid="p1b-backdrop" aria-hidden="true" onClick={onClose}/>
    <div className="p1b-sheet" ref={panel} role="dialog" aria-modal="true" aria-label={kind==="checkout"?"Checkout":kind==="location"?"Change location":kind==="restaurants"?"Choose a restaurant":kind==="details"?"Drop details":kind==="about"?"About HelloDrop":"Change area"} data-testid={"p1b-"+kind+"-sheet"} onKeyDown={keys}
      onTouchStart={touchStart} onTouchEnd={touchEnd} onTouchCancel={()=>{start.current=null;}}
      onPointerDown={e=>{if(e.pointerType==="mouse")point(e.clientX,e.clientY,e.target);}}
      onPointerUp={e=>{if(e.pointerType==="mouse")end(e.clientX,e.clientY);}}
      onPointerCancel={e=>{if(e.pointerType==="mouse")start.current=null;}}>
      {kind==="details"||kind==="checkout"?<div className="p1b-details-header">
        <SheetLogo/>
        {handle}
        <button type="button" className="p1b-close-details" onClick={onClose} aria-label={kind==="checkout"?"Close checkout":"Close details"}>
          Close <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 3l10 10M13 3L3 13"/></svg>
        </button>
      </div>:handle}
      {ribbon?<div className="shared-drop-sheet" data-testid="p1b-details-content">
        {ribbon}
        <div ref={scroll} className="p1b-scroll" data-testid="p1b-scroll">{children}</div>
        <div className="drop-fixed-action">{action}</div>
      </div>:<div ref={scroll} className="p1b-scroll" data-testid="p1b-scroll">{children}</div>}
      {(kind==="details"||kind==="checkout")&&<button type="button" className="p1b-return" onClick={onClose}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m3 6 6 6 6-6"/></svg>
        Back to videos
      </button>}
    </div>
  </div>;
}
function Share({title,path}:{title:string;path:string}){
  const [status,setStatus]=useState("");
  return <div className="p1b-share">
    <button className="p1b-outline" type="button" aria-label="Share" onClick={async()=>{
      setStatus("");
      const result=await shareCurrent(window.location.pathname==="/nearby"?new URL(path+window.location.search,window.location.origin).href:window.location.href,title,navigator);
      if(result==="copied")setStatus("Drop link copied.");
      if(result==="unavailable")setStatus("Sharing is unavailable on this device.");
    }}><svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V3m-4 4 4-4 4 4M5 11v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8"/></svg>Share</button>
    {status&&<p role="status" className="p1b-feedback">{status}</p>}
  </div>;
}
function Details({slide,entry,now,settings,customer}:{slide:RestaurantSlide;entry:SlideDrop;now:number;settings:FaceSettings;customer:FaceCustomer}){
  const tray=useTray(entry);
  const face=presentFace(entry.run,now,slide.area.time_zone,settings,customer);
  return <div className="p1b-details" data-testid="p1b-details-content">
    {entry.run.occasion&&<span className="drop-occasion">{entry.run.occasion}</span>}
    <h2 className="p1b-title" data-testid="p1b-name">{entry.run.name}</h2>
    {showClaimClock(face.action,!!tray,settings.trial==="marco")&&<DropClock key={entry.run.id} entry={entry} settings={settings} zone={slide.area.time_zone}/>}
    <p className="p1b-muted" data-testid="p1b-description">{entry.run.description}</p>
    <section data-testid="p1b-includes"><h3>What you get</h3><ul>{entry.run.includes.map((s,i)=><li key={i}>{s}</li>)}</ul></section>
    <section data-testid="p1b-allergens"><h3>Contains</h3><ul>{entry.run.allergens.map(s=><li key={s}>{s}</li>)}</ul><p className="p1b-muted">Ask the restaurant about other allergies</p></section>
    <dl className="p1b-rows" data-testid="p1b-facts">{sheetFacts(slide,entry,now).map(row=><div key={row.label}><dt>{row.label}</dt><dd>{tray&&row.label==="When"?tray.pickup:row.value}</dd></div>)}{tray&&<div><dt>Available</dt><dd>{tray.stock}</dd></div>}</dl>
    {previewSummary(entry.run)&&slide.restaurant.lat!==null&&slide.restaurant.lng!==null&&
      <div className="drive-preview">
        <a target="_blank" rel="noopener noreferrer" href={"https://www.google.com/maps/dir/?api=1&travelmode=driving&destination="+slide.restaurant.lat+"%2C"+slide.restaurant.lng}>
          Preview drive in Google Maps ↗
        </a>
        <small>Sample pickup point for testing only</small>
      </div>}
    { !entry.run.studioPreview && <Share title={dropTitle(entry.run)} path={dropPath(slide,entry)}/>}
    {tray?<Reserve details/>:settings.trial==="invite"&&face.state==="live"?<TestInvite entry={entry} slide={slide} settings={settings}/>:settings.trial==="marco"?<TestAction key={entry.drop.id} entry={entry} slide={slide} settings={settings} sheet/>:face.plainStatus?<p className="p1b-status" data-testid="p1b-action">{face.action}</p>:<button type="button" className="p1b-action" data-testid="p1b-action" disabled>{face.action}</button>}
  </div>;
}
// Both Studio and the real staging customer page use this same presentation.
function SharedDetails({slide,entry,now,settings,customer,onClose}:{slide:RestaurantSlide;entry:SlideDrop;now:number;settings:FaceSettings;customer:FaceCustomer;onClose:()=>void}){
  const tray=useTray(entry);
  const run=entry.run;
  const face=presentFace(run,now,slide.area.time_zone,settings,customer);
  const preview=!!run.studioPreview;
  const end=Date.parse(run.closes_at);
  const live=preview&&settings.previewAsLive&&face.state==="live";
  const facts=sheetFacts(slide,entry,now);
  const pickup=tray?.pickup??facts.find(row=>row.label==="When")?.value??"";
  const address=tray?.offer?.details?.address??slide.restaurant.address;
  const availability=tray?.stock??face.fact.split(" · closes in ")[0];
  // Studio may preview a Drop before it opens. The deadline shown stays the real one.
  const clock=preview?(live?<ClockReading full={settings.customerRehearsal} zone={slide.area.time_zone} reading={{end,ms:end-Math.min(now,Date.now())}}/>:null):
    showClaimClock(face.action,!!tray,settings.trial==="marco")?<DropClock key={run.id} entry={entry} settings={settings} zone={slide.area.time_zone}/>:null;
  const ribbon=<div className="drop-ribbon shared-ribbon" data-rehearsal={settings.customerRehearsal||undefined}>
    {clock}
    <span className="drop-ribbon-inactive">{preview?(run.format==="dine_in"?"DINE IN":"PICKUP"):tray?.offer?.closed?"Back soon":tray?.offer?.soldOut?"Sold out":tray?.offer?.free===0?"All being claimed":face.fact}</span>
  </div>;
  const action=preview?<button type="button" className={"p1b-action"+(live?" preview-claim":"")} disabled={!live||!settings.studioTest} onClick={settings.studioTest?.open} data-testid="p1b-action">{settings.studioTest?.paid?"View my pass":live?"Claim for "+face.price:face.action}</button>:
    tray?<Reserve details/>:settings.trial==="invite"&&face.state==="live"?<TestInvite entry={entry} slide={slide} settings={settings}/>:
    settings.trial==="marco"?<TestAction key={entry.drop.id} entry={entry} slide={slide} settings={settings} sheet/>:
    face.plainStatus?<p className="p1b-status" data-testid="p1b-action">{face.action}</p>:
    <button type="button" className="p1b-action" disabled data-testid="p1b-action">{face.action}</button>;
  return <SheetFrame kind="details" onClose={onClose} ribbon={ribbon} action={action}>
    <div className="p1b-details drop-sections">
      <div className="drop-headline">
        {preview&&<p className="p1b-muted"><strong>PREVIEW · Not for sale</strong></p>}
        <p className="p1b-muted">{slide.restaurant.name} · {slide.area.name}</p>
        {run.occasion&&<span className="drop-occasion">{run.occasion}</span>}
        <h2 className="p1b-title" data-testid="p1b-name">{run.name}</h2>
        <p data-testid="p1b-description">{run.description}</p>
        <strong className="drop-detail-price">{face.price}</strong>
      </div>
      <dl className="p1b-rows drop-visible-facts">
        <div><dt>Where</dt><dd>{slide.restaurant.name} · {slide.area.name}</dd></div>
        <div><dt>{serving(run.format==="dine_in").window}</dt><dd>{pickup}</dd></div>
        {run.format==="dine_in"&&<div><dt>Seating</dt><dd>{seatingLine}</dd></div>}
        <div><dt>Available</dt><dd>{availability}</dd></div>
      </dl>
      <details><summary><span>What you get<small>{run.includes[0]}</small></span></summary>
        <ul data-testid="p1b-includes">{run.includes.map((line,i)=><li key={i}>{line}</li>)}</ul>
      </details>
      <section className="drop-allergens"><h3>Allergens</h3>
        <p data-testid="p1b-allergens">{run.allergens.join(", ")}</p>
        <p className="p1b-muted">Ask the restaurant about other allergies.</p>
      </section>
      <details><summary><span>{run.format==="dine_in"?"Dine-in":"Pickup"} details<small>{pickup}</small></span></summary>
        <p>{address}</p>
        <p>{pickup}</p>
      </details>
      <details><summary><span>Price and claim limit<small>{face.price}</small></span></summary>
        <dl className="p1b-rows" data-testid="p1b-facts">{facts.slice(3).map(row=>
          <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
          {tray&&<div><dt>Available</dt><dd>{tray.stock}</dd></div>}
        </dl>
      </details>
      {preview&&run.occasion&&<details><summary>Sharing preview</summary>
        <h3>Link preview</h3><p>{dropTitle(run)} at {slide.restaurant.name}</p>
        <h3><span style={{display:"inline-flex",alignItems:"center",gap:6}}><LogoIcon size={24}/>New-Drop text · Preview only</span></h3><p>{newDropText(run.name,run.occasion,"[Drop link]")}{run.format==="dine_in"&&" Dine in. "+run.description+" "+seatingLine}</p>
      </details>}
      {!preview&&<div className="drop-detail-links">
        {tray?.offer?.details&&<a className="p1b-outline" target="_blank" rel="noreferrer" href={"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(address)}>Directions (test)</a>}
        <Share title={dropTitle(run)} path={dropPath(slide,entry)}/>
      </div>}
    </div>
  </SheetFrame>;
}
function About({area,onChange}:{area:string;onChange:()=>void}){
  return <div className="p1b-about" data-testid="p1b-about-content">
    <div className="p1b-logo"><SheetLogo/></div>
    <h2 className="p1b-title">How drops work</h2>
    <ol className="p1b-steps">{HOW_DROPS_WORK.map(s=><li key={s}>{s}</li>)}</ol>
    <div className="p1b-area-row"><div><span className="p1b-muted">Your area</span><strong data-testid="p1b-current-area">{area}</strong></div><button className="p1b-small" type="button" onClick={onChange}>Change</button></div>
    <nav className="p1b-links" aria-label="HelloDrop information"><a href="/for-restaurants">For restaurants</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a></nav>
  </div>;
}
function AreaChooser({current}:{current:string}){
  return <div className="p1b-area-choices"><h2 className="p1b-title">Change area</h2>
    <form method="post" action="/p1a-preview/area" className="p1b-area-form">
      {fixtureTables.areas.map(a=><button key={a.id} type="submit" name="area" value={a.slug} className="p1b-area-option" aria-current={current===a.slug?"true":undefined}>{a.name}{current===a.slug&&<span aria-hidden="true">✓</span>}</button>)}
    </form>
  </div>;
}
export function FeedSheet({kind,onClose,onChange,slide,entry,area,now,settings,customer}:{kind:SheetKind;onClose:()=>void;onChange:()=>void;slide?:RestaurantSlide;entry?:SlideDrop;area:Area;now:number;settings:FaceSettings;customer:FaceCustomer}){
  if(kind==="details"&&slide&&entry&&(settings.customerRehearsal||entry.run.studioPreview))return <SharedDetails key={entry.run.id} slide={slide} entry={entry} now={now} settings={settings} customer={customer} onClose={onClose}/>;
  return <SheetFrame key={kind} kind={kind} onClose={onClose}>{kind==="checkout"?<Checkout/>:kind==="details"&&slide&&entry?<Details slide={slide} entry={entry} now={now} settings={settings} customer={customer}/>:kind==="about"?<About area={area.name} onChange={onChange}/>:<AreaChooser current={area.slug}/>}</SheetFrame>;
}
