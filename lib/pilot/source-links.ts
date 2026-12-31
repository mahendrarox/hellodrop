import {createHash,timingSafeEqual} from "node:crypto";
import {placements,type ReportingArrival,type TaggedSource} from "../creators/reporting-source";
import {privatePath} from "../drops/private-path";
import type {Batch,Creator,Order} from "./run";

type Sign=(data:string)=>string;
export type AttributionPolicy={
  version:string;
  // Provisioned only by the synthetic fixture owner. Keys are server-side
  // buyer digests. Neither login nor typing a phone verifies a customer.
  identities?:Record<string,string>;
  priorCustomers?:string[];
  override?:{founder:string;note:string;budget:number};
};
export type Touches={seen:string[];last:ReportingArrival;lastCampaign?:string;credit?:ReportingArrival};
export type SourceContext=Pick<Batch,"version"|"distribution">;
export const handles=["maya","leo"] as const;
export function creatorPath(version:string,id:Creator){
  return "/@"+id+"/drop-"+version.replace(":","-");
}
export function campaigns(b:SourceContext,now:number,sign:Sign){
  const items:{source:TaggedSource;token:string}[]=[];
  function add(source:TaggedSource,key:string){
    items.push({source,token:sign(JSON.stringify(["test-source-v1",b.version,key]))});
  }
  for(const placement of placements)add({kind:"restaurant-social",placement},placement);
  add({kind:"hellodrop"},"hellodrop");
  for(const id of handles){
    const profile=b.distribution?.[id];
    if(profile&&Number.isSafeInteger(profile.approved)&&profile.approved>0&&profile.approved<=now&&profile.suspended===undefined)
      add({kind:"influencer",creatorId:id},creatorPath(b.version,id)+":"+profile.approved);
  }
  return items;
}
export function testLinks(b:Batch,city:string,now:number,sign:Sign){
  const [id,rev]=b.version.split(":");
  const path=privatePath(city,id,Number(rev)).path;
  return campaigns(b,now,sign).map(({source,token})=>({source,path:path+"?hdsrc="+token}));
}
export function validateCampaign(b:SourceContext,value:unknown,now:number,sign:Sign){
  if(typeof value!=="string"||!/^[a-f0-9]{64}$/.test(value))return;
  const match=campaigns(b,now,sign).find(c=>timingSafeEqual(Buffer.from(value),Buffer.from(c.token)));
  if(match)return {version:b.version,eventId:value,at:now,source:match.source};
}
export function rememberArrival(b:Batch,buyer:string,touch:ReportingArrival,now:number){
  if(touch.version!==b.version||touch.at>now||now-touch.at>=90000||!/^[a-f0-9]{64}$/.test(touch.eventId))return;
  const old=b.sourceVisits?.[buyer];
  // Campaign tokens identify links, not individual visits. Ignore a repeat
  // of the current link inside its original window (including consumed or
  // reserved credit); a later deliberate opening can start a new visit.
  // Exact replay retains the original event identity across storage retries.
  const campaign=touch.eventId;
  const eventId=createHash("sha256").update(JSON.stringify([campaign,touch.at])).digest("hex");
  if(old&&(old.seen.includes(eventId)||old.last.at>touch.at||
    ((old.lastCampaign??old.last.eventId)===campaign&&touch.at-old.last.at<86400000)))return;
  if(!old&&Object.keys(b.sourceVisits??{}).length>=256)return;
  if(touch.source.kind==="influencer"){
    const name=touch.source.creatorId;
    const creator=handles.find(id=>id===name);
    const d=creator&&b.distribution?.[creator];
    if(!d||d.suspended!==undefined||d.approved>touch.at)return;
  }
  const arrival={...touch,eventId};
  const row:Touches={seen:[...(old?.seen??[]),eventId],last:arrival,lastCampaign:campaign,
    credit:touch.source.kind==="influencer"?arrival:old?.credit};
  (b.sourceVisits??={})[buyer]=row;
}
export function heldCredit(b:Batch,buyer:string,now:number){
  const visit=b.sourceVisits?.[buyer]?.credit;
  if(!visit||visit.version!==b.version||visit.source.kind!=="influencer"||visit.at>now||now-visit.at>=86400000)return;
  const creator=visit.source.creatorId;
  if(creator!=="maya"&&creator!=="leo")return;
  const profile=b.distribution?.[creator];
  if(!profile||profile.approved>visit.at||profile.suspended!==undefined||
    b.orders.some(o=>o.buyer===buyer&&o.testCredit?.eventId===visit.eventId))return;
  return {creator:creator as Creator,eventId:visit.eventId,at:visit.at};
}
export function verifiedCustomer(b:Batch,o:Order){
  const policy=b.attributionPolicy;
  const id=policy?.version===b.version?policy.identities?.[o.buyer]:undefined;
  return typeof id==="string"&&/^test:[a-z0-9_-]{1,64}$/.test(id)?id:undefined;
}
