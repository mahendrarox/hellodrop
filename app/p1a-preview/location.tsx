import { useEffect,useState,useRef,type FormEvent } from "react";
import { browseSlides } from "../../lib/feed/fixtures";
import { cities,devicePlace,metroOf,metros,miles,nearby,ranges,states,type City,type Place,type Range } from "../../lib/feed/locations";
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

// Only invoked by a deliberate tap. Never persist or send the device fix.
function requestLocation(radius:Range,success:(place:Place)=>void,fail:()=>void){
  try{
    if(!navigator.geolocation){fail();return;}
    navigator.geolocation.getCurrentPosition(({coords})=>{
      const result=devicePlace(coords,radius);
      if(result)success(result);
      else fail();
    },fail,{enableHighAccuracy:true,maximumAge:30000,timeout:7000});
  }catch{fail();}
}

// Both explicit entry points save only the range and optional city.
export async function saveSearch(range:Range,city?:City){
  const body=new URLSearchParams({mode:city?"browse":"follow",range});
  if(city)body.set("area",city.slug);
  const response=await fetch("/p1a-preview/area",{method:"POST",body});
  if(response.status!==204)throw Error();
}

export function PickupDistance({label,viewer,onPrecise}:{label:string;viewer:Place;onPrecise:(place:Place)=>Promise<void>}){
  const [status,setStatus]=useState<"idle"|"finding"|"failed">("idle");
  const pending=status==="finding";
  const alive=useRef(false);
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
  useEffect(()=>{
    if(status!=="failed")return;
    const timer=setTimeout(()=>setStatus("idle"),4000);
    return ()=>clearTimeout(timer);
  },[status]);
  function refine(){
    if(pending)return;
    setStatus("finding");
    requestLocation(viewer.range,async place=>{
      if(!alive.current)return;
      try{
        await onPrecise(place);
        setStatus("idle");
      }catch{setStatus("failed");}
    },()=>setStatus("failed"));
  }
  return <>
    <button type="button" className="pickup-distance" onClick={refine}
      aria-label={label+". "+(viewer.source==="device"?"Refresh":"Use")+" precise location"}
      aria-busy={pending} aria-disabled={pending}>
      <span>{label}</span>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3" fill="currentColor"/>
        <path d="M12 1v3m0 16v3M1 12h3m16 0h3"/>
      </svg>
    </button>
    {status!=="idle"&&<span className="distance-status" role="status">
      {pending?"Finding your location…":"Precise location unavailable. Showing estimate."}
    </span>}
  </>;
}

export function LocationSheet({initial,place,now,onClose,onOrigin,viewer:initialViewer}:{viewer?:Place;onOrigin:(place:Place)=>void;initial:City;place?:Place;now:number;onClose:()=>void}){
  const [viewer,setViewer]=useState(initialViewer);
  const [city,setSelected]=useState(initial);
  const [originPlace,setOriginPlace]=useState(place?.source==="saved"||place?.source==="default"?undefined:place);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const attempt=useRef(0);
  function setCity(c:City){
    attempt.current++;setSelected(c);setOriginPlace(undefined);setMessage("");setBusy(false);
  }
  function locate(){
    const id=++attempt.current;
    setBusy(true);setMessage("Finding your location…");
    function fail(){
      if(attempt.current!==id)return;
      setMessage("Couldn't confirm your precise location. You can keep browsing.");setBusy(false);
    }
    requestLocation(radius,result=>{
      if(attempt.current!==id)return;
      setViewer(result);setSelected(result.city);setOriginPlace(result);
      setMessage("");setBusy(false);
    },fail);
  }
  const [radius,setRadius]=useState<Range>(place?.range??"10");
  const metro=metroOf(city);
  const state=states.find(s=>s.id===metro.state)!;
  const inventory=browseSlides(now);
  const choice:Place=originPlace?{...originPlace,range:radius}:{city,range:radius,source:"saved"};
  const matches=nearby(inventory,choice);
  const count=matches.reduce((n,s)=>n+s.drops.length,0);
  const origin=metro.id===initial.metro?initial:cities.find(c=>c.slug===metro.hub)!;
  const options=cities.filter(c=>c.metro===metro.id).sort((a,b)=>miles(origin,a)-miles(origin,b));
  const hint=viewer?.source==="device"?"Device location":viewer?.source==="estimate"?
    (viewer.point?"Estimated area":"Estimated city"):"Location unknown";
  const wider=radius==="5"&&nearby(inventory,{...choice,range:"10"}).length?"10":"metro";
  async function apply(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const range=count?radius:wider;
    const id=++attempt.current;
    setBusy(true);
    try{
      await saveSearch(range,originPlace?undefined:city);
      if(id===attempt.current)onOrigin({...choice,range});
    }catch{
      if(id===attempt.current){setBusy(false);setMessage("Couldn't save this range. Try again.");}
    }
  }
  return <SheetFrame kind="location" onClose={onClose}>
    <div className="location-title">
      <h2 className="p1b-title">Where to pick up?</h2>
      <button type="button" aria-label="Close location" onClick={onClose}>×</button>
    </div>
    <div className="location-auto">
      <div><Pin/><span>{hint}{viewer&&viewer.source!=="default"&&" · "+viewer.city.name}</span></div>
      <button type="button" onClick={locate} disabled={busy}>{viewer?.source==="device"?"Refresh":"Use precise location"}</button>
    </div>
    {message&&<p className="location-note" role="status">{message}</p>}
    <form method="post" action="/p1a-preview/area" className="location-form" onSubmit={apply}>
      <input type="hidden" name="area" value={originPlace?"":city.slug}/>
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
        {viewer&&viewer.source!=="default"&&<button type="button" aria-pressed={!!originPlace}
          onClick={()=>{setCity(viewer.city);setOriginPlace(viewer);if(radius==="metro")setRadius("10");}}>Near me</button>}
        {options.map(c=><button key={c.slug} type="button" aria-pressed={!originPlace&&city.slug===c.slug}
          onClick={()=>{setCity(c);if(radius==="metro")setRadius("10");}}>
          {!originPlace&&city.slug===c.slug&&<span aria-hidden="true">✓ </span>}{c.name}
        </button>)}
      </div>
      <h3>Pickup distance</h3>
      <div className="range-options" role="group" aria-label="Pickup distance">
        {ranges.map(r=><button type="button" key={r} aria-pressed={r===radius} onClick={()=>setRadius(r)}>
          {r==="metro"?"Whole metro":r+" miles"}
        </button>)}
      </div>
      <p className="location-note" aria-live="polite">
        {count>0&&matches.length+" restaurant"+(matches.length===1?"":"s")+" · "}
        {!count?"No Drops within "+radius+" miles. ":null}
        {radius==="metro"?"All pickup cities in "+metro.name+".":originPlace?.source==="device"?"Straight-line distance from your location.":originPlace?.point?"Straight-line distance from your estimated area.":"Search within "+radius+" miles of central "+city.name+"."}</p>
      <div className="location-footer">
        <button type="submit" className="location-apply" disabled={busy}>
          {count?"Show "+count+(count===1?" Drop":" Drops"):wider==="10"?"Expand to 10 miles":"Browse "+metro.name}
        </button>
      </div>
    </form>
    {(!place||place.source==="saved")&&(!viewer||viewer.source==="default")&&<form className="location-reset" method="post" action="/p1a-preview/area">
      <button type="submit" name="mode" value="auto">Reset to nearby Drops</button>
    </form>}
  </SheetFrame>;
}
