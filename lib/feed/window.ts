import {runState,type DropRun} from "./model";

export type ClaimWindow={asOf:number;closesAt:number};
export type WindowLabel="Opens in"|"Closes in";

export function timeParts(ms:number){
  if(!Number.isFinite(ms)||ms<=0)return null;
  const total=Math.ceil(ms/1000);
  return [Math.floor(total/86400),Math.floor(total/3600)%24,Math.floor(total/60)%60,total%60]
    .map(n=>String(n).padStart(2,"0"));
}

export function runWindow(run:DropRun,now:number){
  const start=Date.parse(run.opens_at),end=Date.parse(run.closes_at);
  if(!run.approved_at||!run.approved_by||!(start<end)||!Number.isFinite(now)||
     run.paid_units+run.held_units>=run.quantity)return null;
  const state=runState(run,now);
  if(state==="scheduled")return {label:"Opens in" as const,ms:start-now};
  if(state==="live")return {label:"Closes in" as const,ms:end-now};
  return null;
}

// Display only. Never substitute pickupEnd, a buyer's hold expiry or a fixture
// deadline for missing timing evidence from checkout.
export function remaining(window:ClaimWindow,elapsed:number){
  return window.closesAt-window.asOf-Math.max(0,elapsed);
}

export function localClaimDeadline(end:number,zone:string){
  return new Intl.DateTimeFormat("en-US",{timeZone:zone,weekday:"short",hour:"numeric",minute:"2-digit"})
    .format(end).replace(",","").replace(/:00(?=\s)/,"").replace(/[\u202f\u00a0]/g," ");
}

// The device may count down from trusted server evidence using monotonic
// elapsed time. Reaching zero is only a cue to fetch again, never to enable Pay.
export type OpeningWindow={asOf:number;opensAt:number};
export function openingRemaining(window:OpeningWindow,elapsed:number){
  if(!Number.isSafeInteger(window.asOf)||!Number.isSafeInteger(window.opensAt)||
    window.opensAt<=window.asOf||!Number.isFinite(elapsed)||elapsed<0)return null;
  return Math.max(0,window.opensAt-window.asOf-elapsed);
}

// Keep the ordinary poll cadence, but ask the server as soon as a scheduled
// opening is due. A zero countdown still does not open the offer. Clamp to
// a small retry floor if a timer fires late, or if the server repeats a sample.
export function openingPollDelay(window:OpeningWindow|undefined,elapsed:number,normalDelay:number){
  if(!window)return normalDelay;
  const ms=openingRemaining(window,elapsed);
  return ms===null?normalDelay:Math.min(normalDelay,Math.max(250,Math.ceil(ms)));
}
