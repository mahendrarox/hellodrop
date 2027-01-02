import {useRef,useState} from "react";
import {pickupSlotText} from "../../lib/feed/face";
import {AREA_COOKIE} from "../../lib/feed/sheets";
import {cities} from "../../lib/feed/locations";
import {rank} from "../../lib/feed/directory";
import {marketCardKey,type MarketCard} from "../../lib/feed/market-packs";
import {HomeMark} from "../alerts/forms";
import "./directory.css";

export function closing(t:number,now=Date.now()){
  if(!Number.isFinite(t))return "Unavailable";
  if(t<=now)return "Closed";
  // Round down: never promise more time than is left.
  const min=Math.floor((t-now)/60000),days=Math.floor(min/1440);
  return "Closes in "+(min<1?"under 1 min":min<60?min+" min":days<1?Math.floor(min/60)+" hr":days===1?"1 day":days+" days");
}
export function DirectoryHeader({sample,city,visible,index,tags,tag,move,passes}:{sample?:boolean;city:string;visible:MarketCard[];index:number;tags:string[];tag:string;move:(i:number,t?:string)=>void;passes:React.ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  const [places,setPlaces]=useState(false);
  function open(place:boolean){setPlaces(place);ref.current?.showModal();}
  const near=visible.some(c=>c.area.name!==city);
  return <>
    <div className="market-toolbar directory">
      <div className="dir-line"><HomeMark size={56}/>
        <button disabled={sample} className="dir-city" aria-haspopup="dialog" onClick={()=>open(true)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
          <span>{city}</span>⌄</button>
        {visible.length>1&&<button className="dir-count" aria-haspopup="dialog" onClick={()=>open(false)}>{index+1}/{visible.length} restaurants ⌄</button>}
      </div>
      <div className="dir-line">{tags.length>1&&<nav aria-label="Cuisines">{["All",...tags].map(t=>
        <button key={t} aria-pressed={tag===t} onClick={()=>move(0,t)}>{t}</button>)}</nav>}{passes}</div>
    </div>
    <dialog ref={ref} className="dir-sheet" aria-label={places?"Choose city":"Restaurants"} onPointerDown={e=>e.stopPropagation()}>
      <div className="dir-heading"><strong>{places?"Choose city":visible.length+" restaurants "+(near?"near ":"in ")+city}</strong>
        <button aria-label="Close" onClick={()=>ref.current?.close()}>×</button></div>
      {places?cities.map(c=><a key={c.slug} href={"/"+c.slug} onClick={()=>{document.cookie=AREA_COOKIE+"="+c.slug+"; Path=/; Max-Age=2592000; SameSite=Lax";}}>{c.name}</a>):visible.map((card,i)=>{
        const entry=card.drops.find(d=>d.run.id===card.selectedRun)??card.drops[0];
        const date=Date.parse(entry.run.use_starts_at);
        const end=Date.parse(entry.run.use_ends_at);
        const day=Number.isFinite(date)&&Number.isFinite(end)?pickupSlotText(date,end,card.area.time_zone):"";
        return <button key={marketCardKey(card)} aria-current={index===i} onClick={()=>{ref.current?.close();move(i);}}>
          <img alt="" src={entry.run.poster_url}/><span><strong>{card.restaurant.name}{card.area.name!==city?" · "+card.area.name:""}</strong>
          <span>{card.drops.map(d=>(d.run.short_name||d.run.name)+" $"+(d.run.price_cents/100).toFixed(d.run.price_cents%100?2:0)).join(" · ")}</span>
          <small>{entry.run.format==="dine_in"?"Dine in":"Pickup"} {day} · <b>{closing(rank(entry))}</b></small></span>
        </button>;
      })}
    </dialog>
  </>;
}
