"use client";
import {useState,type ReactNode} from "react";
import type {DropRun,RestaurantSlide} from "../../lib/feed/model";
import {fulfillment} from "../../lib/alerts/placement";
import {seatingLine} from "../../lib/drops/dine-in";
import {perPerson} from "../../lib/drops/story";
import {miles} from "../../lib/feed/locations";

// Only a computed, approximate distance lives in this module's memory.
// No location coordinates, cookies, storage, network call or tracking.
const distances=new Map<string,string>();
export function Distance({restaurant}:{restaurant:Pick<RestaurantSlide["restaurant"],"address"|"lat"|"lng">}){
  const key=JSON.stringify([restaurant.address,restaurant.lat,restaurant.lng]);
  const [distance,setDistance]=useState(()=>distances.get(key));
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const {lat,lng}=restaurant;
  // A restaurant without a verified pin offers only its address link.
  if(lat==null||lng==null||!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)return null;
  const check=()=>{
    setError("");
    if(!navigator.geolocation){setError("Location is unavailable. Open Maps instead.");return;}
    setBusy(true);
    navigator.geolocation.getCurrentPosition(({coords})=>{
      const value=miles({lat:coords.latitude,lng:coords.longitude},{lat,lng});
      if(Number.isFinite(value)){
        const label="~"+value.toFixed(1)+" mi away";
        distances.set(key,label);setDistance(label);
      }else setError("Distance is unavailable. Open Maps instead.");
      setBusy(false);
    },()=>{setBusy(false);setError("Couldn’t check distance. Open Maps instead.");},{timeout:8000,maximumAge:0,enableHighAccuracy:false});
  };
  return <div className="more-distance">
    {distance?<p role="status"><strong>{distance}</strong><small>Straight-line distance</small></p>:
      <button type="button" disabled={busy} onClick={check}> {busy?"Checking…":"Check distance"}</button>}
    {error&&<p role="status">{error}</p>}
  </div>;
}
export function MoreInfoBody({run,restaurant,area,pickup,stock,feeds,children,preview=false}:{
  run:DropRun;restaurant:RestaurantSlide["restaurant"];area:string;pickup:string;stock:string;feeds?:number;children?:ReactNode;preview?:boolean;
}){
  const serves=run.packFeeds??feeds??Number(run.studioPreview?.summary.match(/^Serves (\d+)/)?.[1]);
  const estimate=perPerson(run.price_cents,serves);
  return <div className="more-info-body p1b-details">
    <div className="more-info-title">
      {preview&&<p><strong>PREVIEW · Not for sale</strong></p>}
      {run.occasion&&<p className="drop-occasion">{run.occasion}</p>}
      <h1 className="p1b-title" data-testid="p1b-name">{run.name}</h1>
      <p>{restaurant.name} · {area}</p>
    </div>
    <div className="more-info-facts drop-visible-facts" data-estimate={!!estimate}>
      <section><strong>{Number.isFinite(serves)&&serves>0?serves:"—"}</strong><span>Feeds</span></section>
      {estimate&&<section data-testid="per-person"><strong>~${estimate}</strong><span>per person{run.taxAdded&&<><br/>before tax</>}</span></section>}
      <section><strong data-long={stock.length>8}>{stock}</strong><span>Available</span></section>
    </div>
    {run.story?.trim()&&<section className="more-info-card dish-story"><h2>The story</h2><p>{run.story}</p></section>}
    <section className="more-info-card">
      <h2>What you get</h2><p data-testid="p1b-description">{run.description}</p>
      <ul data-testid="p1b-includes">{run.includes.map((s,i)=><li key={i}>{s}</li>)}</ul>
      <h3>Allergens</h3><p data-testid="p1b-allergens">{run.allergens.join(", ")||"Ask the restaurant"}</p>
      <p className="p1b-muted">Ask the restaurant about other allergies.</p>
    </section>
    <section className="more-info-card">
      <h2>{fulfillment(run.format).window}</h2><p>{pickup}</p>
      {run.format==="dine_in"&&<p>{seatingLine}</p>}
      <div className="more-info-location"><a target="_blank" rel="noreferrer" href={"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(restaurant.address)}> {restaurant.address}</a>
      <Distance restaurant={restaurant}/></div>
    </section>
    {children}
  </div>;
}
export function MoreInfoPhoto({src,clock}:{src:string;clock?:ReactNode}){
  return <div className="more-info-photo"><img src={src} alt=""/><div className="more-info-clock">{clock}</div></div>;
}
export function MoreInfoTotal({total,limit}:{total?:string;limit?:number}){
  return <p className="more-info-total">{total&&<span>{total}</span>}{limit&&<span>Limit {limit} per phone</span>}</p>;
}
