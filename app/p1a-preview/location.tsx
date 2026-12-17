import { useState } from "react";
import { browseSlides } from "../../lib/feed/fixtures";
import { cities,metroOf,metros,miles,nearby,ranges,states,type City,type Place,type Range } from "../../lib/feed/locations";
import { SheetFrame } from "./sheets";
import "./location.css";

function Pin(){
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.8"/>
  </svg>;
}
export function LocationButton({city,place,onOpen}:{city:City;place?:Place;onOpen:()=>void}){
  const label=place?.range==="metro"?metroOf(city).name:city.name;
  return <button type="button" className="location-trigger" onClick={onOpen} aria-haspopup="dialog"
    aria-label={"Change location, "+label+(place&&place.range!=="metro"?", "+place.range+" miles":"")}>
    <Pin/><strong>{place?.range==="metro"&&city.metro==="dfw"?"DFW metro":label}</strong>
    {place&&place.range!=="metro"&&<span>· {place.range} mi</span>}
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m3 6 5 5 5-5"/></svg>
  </button>;
}

export function LocationSheet({initial,place,now,onClose}:{initial:City;place?:Place;now:number;onClose:()=>void}){
  const [city,setCity]=useState(initial);
  const [radius,setRadius]=useState<Range>(place?.range??"10");
  const metro=metroOf(city);
  const state=states.find(s=>s.id===metro.state)!;
  const inventory=browseSlides(now);
  const choice:Place={city,range:radius,source:"saved"};
  const count=nearby(inventory,choice).reduce((n,s)=>n+s.drops.length,0);
  const origin=metro.id===initial.metro?initial:cities.find(c=>c.slug===metro.hub)!;
  const options=cities.filter(c=>c.metro===metro.id).sort((a,b)=>miles(origin,a)-miles(origin,b));
  const hint=place?.source==="estimate"?"Estimated city":place?.source==="default"?"Default city":place?.source==="device"?"Device location":place?"Saved location":"Browsing";
  const wider=radius==="5"&&nearby(inventory,{...choice,range:"10"}).length?"10":"metro";
  return <SheetFrame kind="location" onClose={onClose}>
    <div className="location-title">
      <h2 className="p1b-title">Where to pick up?</h2>
      <button type="button" aria-label="Close location" onClick={onClose}>×</button>
    </div>
    <form method="post" action="/p1a-preview/area" className="location-auto">
      <div><Pin/><span>{hint} · {initial.name}</span></div>
      <button type="submit" name="mode" value="auto">Auto-detect</button>
    </form>
    <form method="post" action="/p1a-preview/area" className="location-form">
      <input type="hidden" name="area" value={city.slug}/>
      <input type="hidden" name="range" value={count?radius:wider}/>
      <label htmlFor="metro">Metro in {state.name}</label>
      <div className="metro-select">
        <select id="metro" value={metro.id} onChange={e=>{
          const target=metros.find(m=>m.id===e.target.value)!;
          setCity(cities.find(c=>c.slug===target.hub)!);
        }}>
          {metros.filter(m=>m.state===state.id).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m3 6 5 5 5-5"/></svg>
      </div>
      <h3>City</h3>
      <div className="city-grid" role="group" aria-label="Cities">
        {options.map(c=><button key={c.slug} type="button" aria-pressed={city.slug===c.slug}
          onClick={()=>{setCity(c);if(radius==="metro")setRadius("10");}}>
          {city.slug===c.slug&&<span aria-hidden="true">✓ </span>}{c.name}
        </button>)}
      </div>
      <h3>Pickup distance</h3>
      <div className="range-options" role="group" aria-label="Pickup distance">
        {ranges.map(r=><button type="button" key={r} aria-pressed={r===radius} onClick={()=>setRadius(r)}>
          {r==="metro"?"Whole metro":r+" miles"}
        </button>)}
      </div>
      <p className="location-note" aria-live="polite">{!count?"No Drops within "+radius+" miles. ":null}
        {radius==="metro"?"All pickup cities in "+metro.name+".":"Straight-line distance from central "+city.name+"."}</p>
      <div className="location-footer">
        <button type="submit" className="location-apply">
          {count?"Show "+count+(count===1?" Drop":" Drops"):wider==="10"?"Expand to 10 miles":"Browse "+metro.name}
        </button>
      </div>
    </form>
  </SheetFrame>;
}
