import {shortName} from "../creators/short-link";
import {testLinks} from "./source-links";
import type {Batch} from "./run";

type Choice={path:string;name:string;opens:number;closes:number};
// Server input only. Rebuild the signed destination on every visit so a
// stopped creator cannot regain eligibility from an old short link.
export function creatorChoice(raw:string,offers:{batch:Batch;city:string}[],now:number,sign:(data:string)=>string){
  const name=shortName(raw);
  const home={kind:"redirect",path:"/"} as const;
  if(!name||!Number.isFinite(now))return home;
  const current:Choice[]=[],future:Choice[]=[];
  let ended=false;
  for(const {batch,city} of offers){
    if(!batch.practice||batch.mode||batch.cancelled||batch.paused||!batch.opened||!batch.pickupSlot||
      !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}:[1-9]\d{0,8}$/.test(batch.version))continue;
    const link=testLinks(batch,city,now,sign).find(l=>l.source.kind==="influencer"&&l.source.creatorId===name);
    if(!link)continue;
    const closes=batch.pickupSlot.start-(batch.leadMinutes??240)*60000;
    if(!Number.isFinite(closes)||!Number.isFinite(batch.opened)||closes<=batch.opened)continue;
    if(now>=closes){ended=true;continue;}
    // Match the non-card run's live allocation rule: a paid order or an
    // unexpired hold occupies stock until refunded. Never send a short link
    // to a sold-out or fully held run when an eligible sibling is available.
    const occupied=batch.orders.reduce((units,order)=>units+(!order.refund&&(order.paid||order.stripe||order.expires>now)?order.units:0),0);
    if(!Number.isSafeInteger(batch.quantity)||batch.quantity<1||occupied>=batch.quantity){
      ended=true;
      continue;
    }
    const list=now<batch.opened?future:current;
    if(!list.some(c=>c.path===link.path))list.push({path:link.path,name:batch.practice.name,opens:batch.opened,closes});
  }
  if(current.length>1)return {kind:"list",items:current.sort((a,b)=>a.closes-b.closes)} as const;
  const chosen=current[0]??future.sort((a,b)=>a.opens-b.opens)[0];
  return {kind:"redirect",path:chosen?.path??(ended?"/alerts":"/")} as const;
}
