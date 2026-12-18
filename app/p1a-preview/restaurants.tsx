import {useState} from "react";
import {distanceLabel,type Place} from "../../lib/feed/locations";
import type { RestaurantScope } from "../../lib/feed/cuisines";
import { presentFace, quietWhen, type FaceSettings, type FaceCustomer } from "../../lib/feed/face";
import type { RestaurantSlide } from "../../lib/feed/model";
import { selectedEntry } from "../../lib/feed/navigation";
import { SheetFrame } from "./sheets";
import "./restaurants.css";

type Choices = {
  viewer?:Place;
  current: string;
  selection: Record<string,string>;
  now: number;
};

export function RestaurantPicker({scope,current,selection,now,onOpen}: Choices & {scope:RestaurantScope;onOpen:()=>void}) {
  const {restaurants}=scope;
  const position=restaurants.findIndex(s=>s.restaurant.id===current)+1;
  return <div className="restaurant-bar">
    <button className="restaurant-picker" type="button" aria-haspopup="dialog"
      aria-label={restaurants.length+" "+(scope.kind==="cuisine"?scope.label:"restaurants")} onClick={onOpen}>
      <span className="restaurant-stack" aria-hidden="true">
        {restaurants.slice(0,3).map(s=><img key={s.restaurant.id} src={selectedEntry(s,selection,now).run.poster_url} alt=""/>)}
      </span>
      {restaurants.length} restaurants
      <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m3 6 5 5 5-5"/></svg>
    </button>
    <span className="restaurant-position" aria-live="polite" aria-atomic="true">{position} / {restaurants.length}</span>
  </div>;
}

export function RestaurantSheet({scopes,viewer,current,selection,now,settings,customer,onClose,onPick}:Choices & {
  scopes:RestaurantScope[]; settings:FaceSettings; customer:FaceCustomer; onClose:()=>void; onPick:(s:RestaurantSlide,scope:RestaurantScope["kind"])=>void;
}) {
  const [kind,setKind]=useState(scopes[0].kind);
  const scope=scopes.find(s=>s.kind===kind)??scopes[0];
  return <SheetFrame kind="restaurants" onClose={onClose}>
    <div className="restaurant-heading">
      <h2 className="p1b-title">{scope.label}</h2>
      <button type="button" aria-label="Close restaurants" onClick={onClose}>
        <svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m5 5 10 10M5 15 15 5"/></svg>
      </button>
    </div>
    {scopes.length>1&&<div className="restaurant-scope" role="group" aria-label="Restaurant list scope">
      {scopes.map(s=><button type="button" key={s.kind} aria-pressed={scope.kind===s.kind} onClick={()=>setKind(s.kind)}>{s.label}</button>)}
    </div>}
    {viewer&&<p className="distance-key">Straight-line miles from {viewer.point?
      (viewer.source==="device"?"your location":"your estimated area"):"central "+viewer.city.name}</p>}
    <div className="restaurant-list">
      {scope.restaurants.map(s=>{
        const {run}=selectedEntry(s,selection,now);
        const face=presentFace(run,now,s.area.time_zone,settings,customer);
        const selected=s.restaurant.id===current;
        const distance=viewer?distanceLabel(s,viewer,true):"";
        return <button key={s.restaurant.id} type="button" aria-current={selected} onClick={()=>onPick(s,scope.kind)}>
          <img alt="" src={run.poster_url} loading="lazy"/>
          <span className="restaurant-info">
            <strong>{s.restaurant.name}{selected&&<span aria-hidden="true"> ✓</span>}</strong>
            <span>{run.name}</span>
            <small>{s.area.name}{distance?" · "+distance:""} · {quietWhen(run,now,s.area.time_zone)}</small>
          </span>
          <span className="restaurant-offer">
            <strong>{face.price}</strong>
            <small>{face.fact}</small>
            {s.drops.length>1&&<small>{s.drops.length} Drops</small>}
          </span>
        </button>;
      })}
    </div>
  </SheetFrame>;
}
