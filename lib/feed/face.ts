import type { LivePayments } from "../env/launch-settings";
import { runState, type DropRun, type RunState } from "./model";

export type Follow = "none" | "pending" | "confirmed";
export type FaceCustomer = { unitsClaimed: number; hasUnusedPass: boolean; reminder: Follow; follow: Follow; ownerAllowed: boolean };
export const anonymous: FaceCustomer = {unitsClaimed:0,hasUnusedPass:false,reminder:"none",follow:"none",ownerAllowed:false};
export type FaceSettings = { livePayments: LivePayments; claimsPaused: boolean; dropListEnabled: boolean };
export type FacePresentation = { state: Exclude<RunState,"cancelled">; price: string; fact: string; action: string; plainStatus: boolean; dimmed: boolean; row: number };
export const wholeDollars = (cents: number): string => {
  if (!Number.isSafeInteger(cents) || cents < 500 || cents > 20000 || cents % 100 !== 0) throw Error("v9 price must be whole dollars, 5–200");
  return "$"+cents/100;
};
function duration(ms:number): string {
  const minutes = Math.max(0, Math.floor(ms/60000));
  if (minutes < 1) return "under 1m";
  const h = Math.floor(minutes/60);
  return h ? h+"h"+(minutes%60 ? " "+minutes%60+"m":"") : minutes+"m";
}
export function countdown(ms:number): string { return "closes in "+duration(ms); }
function soldDuration(ms:number):string {
  const minutes=Math.max(0,Math.floor(ms/60000)), h=Math.floor(minutes/60), m=minutes%60;
  if(!minutes)return "under 1 minute";
  return h ? h+" hour"+(h===1?"":"s") : m+" minute"+(m===1?"":"s");
}
const localParts = (ms:number, zone:string) => Object.fromEntries(new Intl.DateTimeFormat("en-US", {timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(ms).map(p=>[p.type,p.value]));
function dayIndex(ms:number, zone:string) {
  const d = localParts(ms,zone);
  return Date.UTC(Number(d.year), Number(d.month)-1, Number(d.day))/86400000;
}
const localDay = (ms:number, now:number, zone:string) => {
  const distance = dayIndex(ms,zone)-dayIndex(now,zone);
  return new Intl.DateTimeFormat("en-US", {timeZone:zone,...(distance>=0 && distance<=6?{weekday:"short"}:{month:"short",day:"numeric"})}).format(ms);
};
function hour(ms:number,zone:string) {
  return new Intl.DateTimeFormat("en-US",{timeZone:zone,hour:"numeric",minute:"2-digit",hour12:true}).format(ms).replace(/:00(?=\s)/,"").replace(/\u202f/g," ");
}
export function quietWhen(run:DropRun, now:number, zone:string):string {
  const start=Date.parse(run.use_starts_at), end=Date.parse(run.use_ends_at);
  const first=localDay(start,now,zone);
  if (dayIndex(start,zone)!==dayIndex(end,zone)) {
    const endLabel=localDay(end,now,zone), a=localParts(start,zone), b=localParts(end,zone);
    return first+"–"+(a.year===b.year&&a.month===b.month&&/^\w{3} \d+$/.test(first)&&/^\w{3} \d+$/.test(endLabel)?Number(b.day):endLabel);
  }
  const a=hour(start,zone), b=hour(end,zone);
  return first+", "+(a.slice(-2)===b.slice(-2)?a.slice(0,-3):a)+"–"+b;
}
/** v9 D-17/18/45. State and fact are from counters/clock, never stored state. */
export function presentFace(run:DropRun, now:number, zone:string, settings:FaceSettings, customer:FaceCustomer=anonymous):FacePresentation {
  const state=runState(run,now);
  if (state==="cancelled") throw Error("Cancelled runs are not faces");
  const price=wholeDollars(run.price_cents);
  const n=run.quantity-run.paid_units-run.held_units;
  if (n<0) throw Error("Invalid fixture inventory");
  const allHeld=state==="live" && n===0;
  const left=n+" left";
  const remaining=Date.parse(run.closes_at)-now;
  const liveFact=allHeld?"All being claimed":left+(remaining<=86400000 && customer.unitsClaimed<run.max_units_per_phone?" · "+countdown(remaining):"");
  const fact=state==="live"?liveFact:state==="scheduled"?"Opens "+localDay(Date.parse(run.opens_at),now,zone)+" "+hour(Date.parse(run.opens_at),zone):state==="closed"?"Closed":run.first_sold_out_at?"Sold out in "+soldDuration(Date.parse(run.first_sold_out_at)-Date.parse(run.opens_at)):"Sold out";
  const base={state,price,fact,dimmed:state==="closed"||state==="sold_out"||settings.claimsPaused};
  const row=(row:number,action:string,plainStatus=false):FacePresentation=>({...base,row,action,plainStatus});
  // First matching state table row wins. A follow never displaces purchase.
  if(settings.claimsPaused||settings.livePayments==="off"||(settings.livePayments==="owner_only"&&!customer.ownerAllowed))return row(1,"Back soon");
  if(state==="live") {
    if(n>0 && customer.unitsClaimed<run.max_units_per_phone)return row(2,"Claim for "+price);
    if(n>0)return row(3,"Show my pass");
    if(customer.hasUnusedPass)return row(4,"Show my pass");
    return row(5,"Check again");
  }
  if(state==="scheduled") {
    if(!settings.dropListEnabled)return row(8,fact,true);
    if(customer.reminder==="confirmed")return row(6,"You're on the list");
    if(customer.reminder==="pending")return row(7,"Check your texts to confirm");
    return row(8,"Remind me");
  }
  if(customer.hasUnusedPass)return row(9,"Show my pass");
  if(!settings.dropListEnabled)return row(12,state==="sold_out"?"Sold out":"Closed",true);
  if(customer.follow==="confirmed")return row(10,"You're on the list");
  if(customer.follow==="pending")return row(11,"Check your texts to confirm");
  return row(12,"Tell me next time");
}
export function refreshDelay(face:FacePresentation) {return face.fact==="All being claimed"?10000:30000;}

/** v9 discovery amendment: a status cue is based on the resolved run and
 * claim gate, not a video playing or a manually set "live" badge.
 * A fixture clearly identifies its simulated live state as a preview. */
export type AvailabilityCue = {kind:"live"|"preview"|"upcoming"|"paused";label:string;pulse:boolean};
export function availabilityCue(face:FacePresentation,settings:FaceSettings,fixture=false):AvailabilityCue|null {
  if(face.state==="scheduled")return {kind:"upcoming",label:"Coming soon",pulse:false};
  if(face.state!=="live")return null; // Existing sold-out/closed fact is sufficient.
  if(settings.claimsPaused)return {kind:"paused",label:"Paused",pulse:false};
  if(face.row===1){
    if(fixture&&settings.livePayments==="off")return {kind:"preview",label:"Live preview",pulse:face.fact!=="All being claimed"};
    return null; // Never advertise claimability when owner-only/off blocks it.
  }
  return {kind:"live",label:"Live",pulse:face.row===2};
}
