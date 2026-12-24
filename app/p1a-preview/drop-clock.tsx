"use client";

import {createContext,useContext,useEffect,useState} from "react";
import type {SlideDrop} from "../../lib/feed/model";
import type {FaceSettings} from "../../lib/feed/face";
import {remaining,runWindow,timeParts,type WindowLabel} from "../../lib/feed/window";
import {FIXTURE_NOW} from "../../lib/feed/fixtures";
import {available,receiptKey,testNow} from "../../lib/rehearsal/offers";
import {stockFact} from "../../lib/rehearsal/stock";
import {useTray} from "./reservation";
import "./drop-clock.css";

export const PreviewClock=createContext<()=>number>(()=>NaN);
const units=["DAY","HR","MIN","SEC"];
const spoken=["day","hour","minute","second"];
type Reading={label:WindowLabel;ms:number};

export function showClaimClock(action:string,managed:boolean,trialAction:boolean){
  return managed||trialAction||action!=="Back soon";
}

export function DropClock({entry,settings}:{entry:SlideDrop;settings:FaceSettings}){
  const previewNow=useContext(PreviewClock);
  const tray=useTray(entry);
  const managed=!!tray,offer=tray?.offer;
  const [reading,setReading]=useState<Reading|null>(null);
  useEffect(()=>{
    const read=():Reading|null=>{
      if(settings.claimsPaused)return null;
      if(managed){
        if(!offer?.claimWindow||offer.closed||offer.own||offer.receipt||offer.problem||offer.soldOut||!offer.free||offer.sampledAt===undefined)return null;
        return {label:"Closes in",ms:remaining(offer.claimWindow,performance.now()-offer.sampledAt)};
      }
      if(settings.trial==="marco"){
        try{
          const receipt=localStorage.getItem(receiptKey(entry.drop.id))??"";
          const max=entry.run.quantity-entry.run.paid_units-entry.run.held_units;
          if(!stockFact(receipt,max,"available").match(/^(available|\d+ left)$/))return null;
          const window=runWindow(entry.run,testNow());
          if(window?.label==="Closes in"&&!available(entry.run,FIXTURE_NOW))return null;
          return window;
        }catch{return null;}
      }
      return runWindow(entry.run,previewNow());
    };
    let timer:number|undefined;
    function sync(){
      clearTimeout(timer);
      if(document.hidden)return;
      const next=read();
      setReading(next);
      if(next&&next.ms>0)timer=window.setTimeout(sync,Math.max(20,next.ms%1000||1000));
    }
    sync();
    window.addEventListener("pageshow",sync);
    window.addEventListener("storage",sync);
    document.addEventListener("visibilitychange",sync);
    return ()=>{
      clearTimeout(timer);window.removeEventListener("pageshow",sync);
      window.removeEventListener("storage",sync);document.removeEventListener("visibilitychange",sync);
    };
  },[entry,settings.claimsPaused,settings.trial,managed,offer,previewNow]);
  const values=reading&&timeParts(reading.ms);
  if(!reading||!values)return null;
  const label=reading.label==="Opens in"?"Claims open in":"Claims close in";
  const first=values.findIndex(value=>Number(value)>0);
  const visible=values.slice(first).map((value,index)=>({
    value,unit:units[first+index],name:spoken[first+index]
  }));
  const duration=visible.map(({value,name})=>Number(value)+" "+name+(Number(value)===1?"":"s")).join(" ");
  return <div role="timer" className="drop-clock" data-testid="drop-clock" aria-live="off"
    aria-label={label+" "+duration}>
    <span className="drop-clock-label">{label}</span>
    <span className="drop-clock-digits" aria-hidden="true">
      {visible.map(({value,unit})=><span className="drop-clock-unit" key={unit}>
        <b>{value}</b><small>{unit}</small>
      </span>)}
    </span>
  </div>;
}
