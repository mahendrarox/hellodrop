// Private synthetic order-source reporting, independent of creator eligibility.
// Only a server-validated deliberate arrival may supply a ReportingArrival.
export const placements=["instagram-post","instagram-story","instagram-reel","facebook-post","facebook-story","facebook-reel"] as const;
export type Placement=typeof placements[number];
export type TaggedSource={kind:"restaurant-social";placement:Placement}|{kind:"influencer";creatorId:string}|{kind:"hellodrop"};
export type ReportingSource=TaggedSource|{kind:"direct-unknown"};
export type ReportingArrival={version:string;eventId:string;at:number;source:TaggedSource};
const day=86400000;
export const unknownSource=():ReportingSource=>({kind:"direct-unknown"});
const validId=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const validTime=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
export const isPlacement=(p:unknown):p is Placement=>placements.some(v=>v===p);
export function normalizeSource(value:unknown):ReportingSource{
  if(!value||typeof value!=="object")return unknownSource();
  const s=value as Record<string,unknown>;
  if(s.kind==="restaurant-social"&&isPlacement(s.placement))return {kind:s.kind,placement:s.placement};
  if(s.kind==="influencer"&&validId(s.creatorId))return {kind:s.kind,creatorId:s.creatorId};
  if(s.kind==="hellodrop")return {kind:s.kind};
  return unknownSource();
}
function validArrival(version:string,event:ReportingArrival|undefined){
  return !!event&&!!version&&event.version===version&&validId(event.eventId)&&validTime(event.at)&&
    normalizeSource(event.source).kind!=="direct-unknown";
}
// The trusted caller scopes the previous arrival to the same visitor and
// publication. Retries use the original event ID and issuance time; a later
// direct visit is not an event. A deterministic ID tie-break handles equal
// server timestamps. This does not grant, reserve or consume creator credit.
export function latestReportingArrival(version:string,previous:ReportingArrival|undefined,incoming:ReportingArrival|undefined){
  const prior=validArrival(version,previous)?previous:undefined;
  if(!validArrival(version,incoming)||!incoming)return prior;
  if(prior&&(prior.eventId===incoming.eventId||prior.at>incoming.at||
    (prior.at===incoming.at&&prior.eventId>=incoming.eventId)))return prior;
  return structuredClone(incoming);
}
export function reportingSourceAtHold(version:string,event:ReportingArrival|undefined,now:number):ReportingSource{
  if(!validArrival(version,event)||!event||!validTime(now)||now<event.at||now-event.at>=day)return unknownSource();
  return normalizeSource(event.source);
}
export type PaidSourceOrder={
  id:string;version:string;source?:unknown;
  // These values come from accepted payment and outcome evidence, not clicks.
  grossCents:number;refundCents:number;redeemed:boolean;
};
export type SourceTotals={paidOrders:number;grossCents:number;refundCents:number;redemptions:number};
type SourceKind=ReportingSource["kind"];
const kinds=["restaurant-social","influencer","hellodrop","direct-unknown"] as const;
const zero=():SourceTotals=>({paidOrders:0,grossCents:0,refundCents:0,redemptions:0});
function exactAdd(a:number,b:number){
  const n=a+b;
  if(!Number.isSafeInteger(n))throw RangeError("Source report exceeds exact integer range");
  return n;
}
function add(t:SourceTotals,row:PaidSourceOrder){
  t.paidOrders=exactAdd(t.paidOrders,1);t.grossCents=exactAdd(t.grossCents,row.grossCents);
  t.refundCents=exactAdd(t.refundCents,row.refundCents);
  t.redemptions=exactAdd(t.redemptions,Number(row.redeemed));
}
export function summarizeOrderSources(version:string,orders:readonly PaidSourceOrder[]){
  if(!version)throw Error("Missing publication");
  const totals=zero(),bySource=Object.fromEntries(kinds.map(k=>[k,zero()])) as Record<SourceKind,SourceTotals>;
  const byPlacement=new Map<Placement,SourceTotals>(),seen=new Map<string,string>();
  for(const order of orders){
    if(order.version!==version)continue;
    if(!validId(order.id)||!validTime(order.grossCents)||order.grossCents===0||!validTime(order.refundCents)||
       order.refundCents>order.grossCents||typeof order.redeemed!=="boolean")throw Error("Invalid accepted order evidence");
    const source=normalizeSource(order.source);
    const proof=JSON.stringify([source,order.grossCents,order.refundCents,order.redeemed]);
    const existing=seen.get(order.id);
    if(existing!==undefined){if(existing!==proof)throw Error("Conflicting accepted order evidence");continue;}
    seen.set(order.id,proof);
    add(totals,order);add(bySource[source.kind],order);
    if(source.kind==="restaurant-social"){
      const row=byPlacement.get(source.placement)??zero();
      add(row,order);byPlacement.set(source.placement,row);
    }
  }
  return {version,totals,bySource,restaurantPlacements:placements.map(placement=>({placement,...(byPlacement.get(placement)??zero())}))};
}
