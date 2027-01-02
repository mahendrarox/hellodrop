"use client";

import {createContext,useEffect,useState} from "react";
import type {SlideDrop} from "../../lib/feed/model";
import type {FaceSettings} from "../../lib/feed/face";
import {openingRemaining,remaining,runWindow,localClaimDeadline,type OpeningWindow} from "../../lib/feed/window";
import {withDate} from "../../lib/feed/near-date";
import {FIXTURE_NOW} from "../../lib/feed/fixtures";
import {available,receiptKey,testNow} from "../../lib/rehearsal/offers";
import {stockFact} from "../../lib/rehearsal/stock";
import {useTray} from "./reservation";
import "./drop-clock.css";

export const PreviewClock=createContext<()=>number>(()=>NaN);
const units=["HR","MIN","SEC"];
const spoken=["hour","minute","second"];
const horizon=48*3600000;
type Reading={end:number;ms:number};

export function showClaimClock(action:string,managed:boolean,trialAction:boolean){
  return managed||trialAction||action!=="Back soon";
}

export function DropClock({entry,settings,zone,compact=false}:{entry:SlideDrop;settings:FaceSettings;zone:string;compact?:boolean}){
  const tray=useTray(entry);
  const managed=!!tray,offer=tray?.offer;
  const [reading,setReading]=useState<Reading|null>(null);
  useEffect(()=>{
    const read=():Reading|null=>{
      if(settings.claimsPaused)return null;
      if(managed){
        if(!offer?.claimWindow||offer.closed||offer.soldOut||!offer.free||offer.sampledAt===undefined)return null;
        if(!settings.customerRehearsal&&(offer.own||offer.receipt||offer.problem))return null;
        return {end:offer.claimWindow.closesAt,ms:remaining(offer.claimWindow,performance.now()-offer.sampledAt)};
      }
      if(settings.trial==="marco"){
        try{
          const receipt=localStorage.getItem(receiptKey(entry.drop.id))??"";
          const max=entry.run.quantity-entry.run.paid_units-entry.run.held_units;
          if(!stockFact(receipt,max,"available").match(/^(available|\d+ left)$/))return null;
          const window=runWindow(entry.run,testNow());
          if(window?.label!=="Closes in"||!available(entry.run,FIXTURE_NOW))return null;
          return {end:Date.parse(entry.run.closes_at),ms:window.ms};
        }catch{return null;}
      }
      return null;
    };
    let timer:number|undefined;
    function sync(){
      clearTimeout(timer);
      if(document.hidden)return;
      const next=read();
      setReading(next);
      if(next&&next.ms>0)timer=window.setTimeout(sync,next.ms>=horizon?Math.min(2147483647,next.ms-horizon+1):Math.max(1,next.ms%1000||1000));
    }
    sync();
    window.addEventListener("pageshow",sync);
    window.addEventListener("storage",sync);
    document.addEventListener("visibilitychange",sync);
    return ()=>{
      clearTimeout(timer);window.removeEventListener("pageshow",sync);
      window.removeEventListener("storage",sync);document.removeEventListener("visibilitychange",sync);
    };
  },[entry,settings.claimsPaused,settings.trial,settings.customerRehearsal,managed,offer]);
  return <ClockReading reading={reading} zone={offer?.zone??zone} full={settings.customerRehearsal} compact={compact}/>;
}

export function ClockReading({reading,zone,full=false,compact=false}:{reading:Reading|null;zone:string;full?:boolean;compact?:boolean}){
  if(!reading||!Number.isFinite(reading.ms)||reading.ms<=0)return null;
  const live=<span className="drop-live-slot"><span className="drop-live-space" aria-hidden="true">LIVE</span><span className="drop-live">LIVE</span></span>;
  if(reading.ms>=horizon){
    const close=withDate(localClaimDeadline(reading.end,zone),reading.end,reading.end-reading.ms,zone);
    return <div className="drop-clock" role="status" aria-label={"Live. Closes "+close}><span className="drop-clock-label">{live}</span><strong>Closes {close}</strong></div>;
  }
  const seconds=Math.min(48*3600-1,Math.ceil(reading.ms/1000));
  const values=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,"0"));
  if(compact)return <div role="timer" className="drop-clock" data-testid="drop-clock" aria-live="off" aria-label={"Live. Closes in "+values.join(":")}><span className="drop-clock-label">{live}</span><span className="drop-compact-text">Closes in {values.join(":")}</span></div>;
  const label="Live. Closes in";
  const first=full?0:values.findIndex(value=>Number(value)>0);
  const visible=values.slice(first).map((value,index)=>({
    value,unit:units[first+index],name:spoken[first+index]
  }));
  const duration=visible.map(({value,name})=>Number(value)+" "+name+(Number(value)===1?"":"s")).join(" ");
  return <div role="timer" className="drop-clock" data-testid="drop-clock" aria-live="off"
    aria-label={label+" "+duration}>
    <span className="drop-clock-label">{live}<span className="drop-close-label">Closes in</span></span>
    <span className="drop-clock-digits" aria-hidden="true">
      {visible.map(({value,unit})=><span className="drop-clock-unit" key={unit}>
        <b>{value}</b><small>{unit}</small>
      </span>)}
    </span>
  </div>;
}

// The practice opening count is based on server time and monotonic elapsed
// time. Zero never grants Claim; the reservation poll confirms availability.
export function OpeningClock({evidence,sampledAt,zone}:{evidence:OpeningWindow;sampledAt?:number;zone:string}){
  const [ms,setMs]=useState<number|null>(null);
  useEffect(()=>{
    const startedAt=sampledAt??performance.now();
    let timer:number|undefined;
    const sync=()=>{
      clearTimeout(timer);
      if(document.hidden)return;
      const value=openingRemaining(evidence,Math.max(0,performance.now()-startedAt));
      setMs(value);
      if(value!==null&&value>0)timer=window.setTimeout(sync,value>=horizon?Math.min(value-horizon+1,2147483647):Math.max(1,value%1000||1000));
    };
    sync();window.addEventListener("pageshow",sync);document.addEventListener("visibilitychange",sync);
    return ()=>{clearTimeout(timer);window.removeEventListener("pageshow",sync);document.removeEventListener("visibilitychange",sync);};
  },[evidence,sampledAt]);
  if(openingRemaining(evidence,0)===null)return null;
  const date=new Intl.DateTimeFormat("en-US",{timeZone:zone,weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}).format(evidence.opensAt).replace(/, (?=\d{1,2}:\d{2})/," at ").replace(/:00(?=\s)/,"").replace(/[\u202f\u00a0]/g," ");
  const seconds=ms===null?0:Math.ceil(ms/1000);
  const digits=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,"0"));
  return <div className="drop-clock" data-testid="opening-clock"><span>Opens {date}</span>
    {ms!==null&&ms>0&&ms<horizon&&<strong role="timer" aria-live="off">Opens in {digits.join(":")}</strong>}
    {ms===0&&<span role="status">Checking opening…</span>}
  </div>;
}
