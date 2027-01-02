import {instant,type Draft} from "../drops/setup";
import {pickupSlotText} from "../feed/face";
import type {publications} from "./publications";
import {testPhone,type Input} from "./run";

type Entry=Awaited<ReturnType<typeof publications>>[number];
type Window={terms:Pick<Draft,"date"|"start"|"end">;cancelled?:number};
export function pickupDirectorySlot(terms:Window["terms"]){
  const start=instant(terms.date,terms.start),end=instant(terms.date,terms.end);
  return start!=null&&end!=null&&end>start?pickupSlotText(start,end,"America/Chicago"):"Pickup time unavailable";
}
export function upcomingPickups<T extends Window>(rows:T[],now:number){
  // Studio pickup dates and times are Central. Claim cutoff and sales
  // pauses must not hide paid orders before their pickup ends.
  return rows.filter(({terms:t,cancelled})=>!cancelled&&(instant(t.date,t.end)??0)>now)
    .sort((a,b)=>a.terms.date.localeCompare(b.terms.date)||a.terms.start.localeCompare(b.terms.start));
}

// The private pilot has one workspace. Never infer a location from
// a client-supplied restaurant label, or join two branches by name alone.
export function sameCounter(a:Draft,b:Draft){
  return a.restaurant===b.restaurant&&a.city===b.city&&a.address===b.address;
}

export async function pickupDirectory(entries:Entry[],now=Date.now()){
  const rows=await Promise.all(entries.map(async entry=>{
    const {terms,state}=await entry.source.read();
    return {entry,terms,cancelled:state.cancelled,orders:state.orders,misses:state.misses};
  }));
  return upcomingPickups(rows,now);
}

export async function pickupLookup(entries:Entry[],input:Input,now=Date.now()){
  const rows=await pickupDirectory(entries,now);
  const anchor=rows.find(row=>row.entry.version===input.version);
  if(!anchor)return;
  const counter=rows.filter(row=>sameCounter(row.terms,anchor.terms));
  // Count misses across methods. Never probe each Drop via a separate
  // failed check. run() records one miss and rechecks the chosen order.
  const misses=counter.reduce((n,row)=>n+(row.misses?.filter(t=>t>now-60000).length??0),0);
  if(misses>=5)return "rate";
  if(input.method==="phone"){
    const phone=testPhone(input.phone,true);
    if(!phone)return anchor.entry;
    const hits=counter.filter(row=>row.orders?.some(o=>o.paid&&o.code&&o.phone===phone));
    // A miss must be counted once, against the anchor. Return every hit so
    // that a family can choose between several orders at the same counter.
    return hits.length?hits.map(row=>row.entry):anchor.entry;
  }
  if(typeof input.code!=="string"||!input.code)return anchor.entry;
  const keypad=input.method==="code";
  if(keypad?!/^\d{4}$/.test(input.code):input.method!=="scan"&&input.method!=="legacy")return anchor.entry;
  const hits=counter.filter(row=>row.orders?.some(o=>o.paid&&
    (keypad?o.pickupCode:o.code)===input.code));
  if(hits.length>1)return "ambiguous";
  return (hits[0]??anchor).entry;
}
