import {maxStockUnits} from "../drops/limits";
import {nextDropCopy,nextDropWordingVersion} from "./next-drop";
import {reportingSourceAtHold,type ReportingArrival,type ReportingSource} from "../creators/reporting-source";
import {rememberArrival,heldCredit,verifiedCustomer,type AttributionPolicy,type Touches} from "./source-links";
// One private, synthetic DFW run. No production grants, SMS or real money.
import {randomBytes,randomUUID} from "node:crypto";
import {quote,type Tax} from "../money/calculator";
import {fixturePhone} from "../commerce/direct-checkout";
import {allocatePickupCode,checkPickupCode} from "./pickup-code";
export const creators=["maya","leo"] as const;
export type Creator=typeof creators[number];
export const isCreator=(v:unknown):v is Creator=>creators.some(x=>x===v);
export const newId=()=>randomBytes(16).toString("hex");
export const day=86400000;
const practiceHoldMs=5*60*1000;
type Visit={id:string;at:number;creator:Creator;review:boolean};
export type Order={
  // Immutable reporting source, separate from creator commission eligibility.
  reportingSource?:ReportingSource;
  testCredit?:{creator:Creator;eventId:string;at:number};
  verifiedCustomer?:string;
  nextDrop?:{version:string;wording:string;at:number};
  /** Completed synthetic self-service refund. Original tax and cents are retained. */
  customerRefund?:{at:number;total:number;tax:number};
  id:string;buyer:string;phone:string;units:number;expires:number;visit?:Visit;
  stripe?:{failedRefunds?:string[];failed?:boolean;attempt?:number;checked?:number;session?:string;intent?:string;refundDue?:boolean;refundRequestedAt?:number;event?:string;refundId?:string};
  paid?:number;code?:string;pickupCode?:string;used?:number;refund?:number;fee?:number;
  reason?:"suspended"|"duplicate"|"self"|"review";verified?:number;settled?:number;
};
// The original operation's clock must survive process restarts, polling
// and cancellation. Unknown legacy timestamps never authorize a fresh POST.
export function needsRefundReview(o:Order,now:number){
  const start=o.stripe?.refundRequestedAt;
  return !!o.stripe?.refundDue&&!o.refund&&!o.stripe.failed&&
    (start===undefined||!Number.isSafeInteger(start)||!Number.isSafeInteger(now)||now<start||now-start>=22*3600000);
}
type Audit={at:number;role:string;action:string;version:string;quantity:number;order?:string};
import {buyerPreview,kitchenPreview,type MessageTerms} from "./message-preview";
export type Batch={
  messageTerms?:MessageTerms;
  sourceVisits?:Record<string,Touches>;
  attributionPolicy?:AttributionPolicy;
  // Immutable approved Studio terms from the server-side snapshot only.
  practice?:{price:number;tax:Tax;limit:number;name:string;seller:string;address:string;unit:string;plural:string;feeds:number;
    contents:string;contains:string[];poster:string;video:string;occasion?:string;dineIn?:true};
  leadMinutes?:number;
  pickupSlot?:{start:number;end:number};
  pickupUntil?:number;lastCustomerSweep?:number;mode?:"test";version:string;quantity:number;confirmed?:number;opened?:number;paused?:boolean;cancelled?:number;
  auth?:import("./verify").AuthState;
  distribution?:Partial<Record<Creator,{approved:number;suspended?:number;opens:number}>>;
  history?:Batch[];
  rehearsalReset?:Record<string,string>;
  visits:Record<string,Visit>;orders:Order[];misses:number[];audit:Audit[];
};
const batchEnd=(b:Batch)=>
  b.pickupUntil??(b.opened??0)+day;
export const pickupEnd=(b:Batch)=>b.pickupSlot?.end??batchEnd(b);
const pickupStart=(b:Batch)=>b.pickupSlot?.start??(pickupEnd(b)-2*3600000);
const claimCutoff=(b:Batch)=>pickupStart(b)-(b.leadMinutes??240)*60000;
export type Store={load():Promise<{batch:Batch;revision:number}>;
  save(batch:Batch,revision:number):Promise<boolean>};
export function initial():Batch{
  return {version:"empty",quantity:0,visits:{},orders:[],misses:[],audit:[]};
}
export type Input={action:string;sourceToken?:unknown;alertRequest?:unknown;website?:unknown;nextDrop?:unknown;nextDropVersion?:unknown;version?:string;quantity?:unknown;leadMinutes?:unknown;units?:unknown;phone?:unknown;
  id?:string;previous?:string;code?:string;creator?:unknown;ticket?:string;method?:"code"|"scan"|"legacy"|"phone";selection?:string;simulatePickup?:boolean;historyPage?:unknown;checkReturn?:boolean};
export type Actor={reportingArrival?:ReportingArrival;customerCancellation?:boolean;messagePreview?:boolean;studioRun?:boolean;role:"customer"|"restaurant"|"studio"|Creator;buyer:string;paused?:boolean;stripe?:boolean;rehearsal?:boolean;handover?:boolean;fixtureBootstrapVersion?:string};
const iso=(t:number)=>new Date(t).toISOString();
const fail=(error:string)=>({error});
const sum=(orders:Order[])=>orders.reduce((s,c)=>s+c.units,0);
const cents=3200;
// Leave room for completed orders and pickup even if an operator keeps
// editing a draft. Archived visits need no replay state after the run closes.
const maxVisits=96,maxOrders=50,maxAdmin=64,maxArchives=5;
const hour=3600000;
const allRuns=(b:Batch)=>[...(b.history??[]),b];
const reserved=(o:Order,now:number)=>!!(o.paid||o.stripe||o.expires>now);
const liveOrders=(b:Batch,now:number)=>b.orders.filter(o=>!o.refund&&reserved(o,now));
const codeLookupOpen=(r:Batch,now:number)=>r.opened!==undefined&&now>=r.opened&&now<pickupEnd(r)+day;
const expiredUnpaidHold=(o:Order,now:number)=>!o.paid&&!o.stripe&&!o.code&&!o.used&&!o.refund&&o.expires<=now;
const storageLimit=800000;
const fixtureCreated=(b:Batch)=>b.audit.some(e=>e.role==="staging_fixture"&&e.action==="synthetic-renewal"&&e.version===b.version);
type RenewalBlock="earnings"|"storage"|"codes";
const bufferedOverlap=(a:Batch,b:Batch)=>pickupStart(a)-2*hour<pickupEnd(b)+day&&pickupStart(b)-2*hour<pickupEnd(a)+day;
function reservationCode(b:Batch,now:number,studio=false){
  // Completed customer cancellations release live allocation quota, but all
  // previously issued codes stay reserved in the used set below.
  const allocated=b.orders.filter(o=>o.pickupCode&&reserved(o,now)&&!o.customerRefund).length;
  if(allocated>=Math.ceil(b.quantity*1.2))return undefined;
  const used=new Set(allRuns(b).filter(r=>studio||bufferedOverlap(b,r)||codeLookupOpen(r,now)).flatMap(r=>
    r.orders.filter(o=>o.pickupCode&&reserved(o,now)).map(o=>o.pickupCode!)));
  return allocatePickupCode(used,studio);
}
// Only the explicitly authorized private synthetic fixture is renewed.
// Archive the original batch, including every existing order and pass, rather
// than extend its promise. Empty windows need no archived order storage.
// Pausing/cancelling through Studio always wins. Fail closed before the row's
// storage constraint; never delete old orders to keep the test available.
function renewFixture(b:Batch,a:Actor,now:number):RenewalBlock|undefined{
  if(!a.rehearsal||a.stripe||a.paused||b.paused||b.cancelled||b.mode||
    b.orders.some(o=>o.stripe)||b.history?.some(r=>r.orders.some(o=>o.stripe)))return;
  if(b.opened&&claimCutoff(b)-now>=day&&sum(liveOrders(b,now))<b.quantity&&b.orders.length<maxOrders)return;
  // A pristine seed may be initialized, but a Studio restart or draft
  // reserves the next version for the operator, even when its quantity is zero.
  const pristine=b.version==="empty"&&!b.quantity&&!b.audit.length&&!b.orders.length&&!b.history?.length&&!Object.keys(b.visits).length;
  if(!b.opened&&!pristine)return;
  // Only a run created by this fixture is eligible for early renewal.
  // An explicitly pinned legacy synthetic seed may be adopted only after its
  // entire pickup window ends. It cannot overwrite a later Studio version.
  const fixture=fixtureCreated(b);
  const endedSeed=b.opened&&now>=pickupEnd(b)&&a.fixtureBootstrapVersion===b.version;
  if(b.opened&&!fixture&&!endedSeed)return;
  if(b.orders.some(o=>!o.paid&&o.expires>now))return; // five-minute hold
  if(b.orders.some(o=>o.visit&&o.paid&&!o.refund&&!o.settled&&earnings(o,now,pickupEnd(b))!=="void"))return "earnings";
  const {history=[],auth,rehearsalReset,...snapshot}=b;
  // A wholly unused synthetic fixture need not retain an empty run.
  // Preserve every paid/used/refunded order, visit and non-fixture audit.
  const material=snapshot.orders.length||Object.keys(snapshot.visits).length||
    snapshot.audit.some(e=>e.role!=="staging_fixture"||e.action!=="synthetic-renewal");
  const archive=b.opened&&material?[...history,snapshot]:history;
  const version=newId();
  // Choose the first 6 PM Central pickup whose cutoff is at least a day
  // away; scan UTC hours so daylight saving transitions stay correct.
  const localHour=new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",hour:"numeric",hourCycle:"h23"});
  let start=Math.ceil((now+day+4*hour)/hour)*hour;
  while(localHour.format(start)!=="18")start+=hour;
  const next:Batch={...initial(),version,quantity:25,confirmed:now,opened:now,leadMinutes:240,
    pickupSlot:{start,end:start+2*hour},history:archive,auth,rehearsalReset,distribution:b.distribution?structuredClone(b.distribution):undefined,
    misses:b.misses.filter(t=>t>now-60000),
    audit:[{at:now,role:"staging_fixture",action:"synthetic-renewal",version,quantity:25}]};
  // Capacity reservations are counts, and actual code assignments remain
  // unique across the buffered windows of all retained runs.
  const capacity=archive.filter(r=>bufferedOverlap(next,r)).reduce((n,r)=>n+Math.max(
    Math.ceil(r.quantity*1.2),r.orders.filter(o=>o.pickupCode&&reserved(o,now)).length),0);
  if(capacity+Math.ceil(next.quantity*1.2)>1000)return "codes";
  if(Buffer.byteLength(JSON.stringify(next))>storageLimit)return "storage";
  // No old order is deleted even when the new run has no orders.
  Object.keys(b).forEach(key=>delete (b as unknown as Record<string,unknown>)[key]);
  Object.assign(b,next);
}
type Located={run:Batch;order:Order};
const located=(b:Batch):Located[]=>allRuns(b).flatMap(run=>run.orders.map(order=>({run,order})));
function item(run:Batch,units:number){
  const p=run.practice;
  if(!p)return {};
  return {name:p.name,seller:p.seller,address:p.address,contents:p.contents,contains:[...p.contains],
    unit:units===1?p.unit:p.plural,feeds:units*p.feeds,dineIn:p.dineIn,total:quote(p.price,units,p.tax).total};
}
function staffOrder(row:Located,now:number,simulate:boolean){
  const {run,order:o}=row;
  if(o.refund)return fail("refunded");
  if(o.stripe?.refundDue)return fail("refunding");
  if(o.used)return {error:"used",used:iso(o.used)};
  if(run.cancelled)return fail("cancelled");
  if(!run.opened||now<run.opened||now>=pickupEnd(run)||(!simulate&&now<pickupStart(run)))return fail("window");
  return {id:o.id,units:o.units,total:o.units*cents,...item(run,o.units),pickupCode:o.pickupCode,
    lastFour:o.phone.slice(-4),pickupStart:iso(pickupStart(run)),pickupEnd:iso(pickupEnd(run)),used:null};
}
// A second block of 100 fictional numbers lets a one-per-phone
// Studio window exhaust its stock. Other pilots retain their old scope.
export function testPhone(phone:unknown,flexible:boolean){
  const existing=fixturePhone(phone);
  if(existing||!flexible||typeof phone!=="string"||phone.length>24)return existing;
  const digits=phone.replace(/[(). -]/g,"");
  if(/^(?:[+]?1)?(?:214|972)55501[0-9]{2}$/.test(digits))return "+1"+digits.slice(-10);
}
function rehearsalStaff(b:Batch,a:Actor,x:Input,now:number){
  if(x.action!=="check"&&x.action!=="redeem")return fail("access");
  b.misses=b.misses.filter(t=>t>now-60000);
  if(b.misses.length>=5)return fail("rate");
  const wrong=()=>{b.misses.push(now);return fail("invalid");};
  const simulate=x.simulatePickup===true||(!x.method&&!x.selection);
  const paid=located(b).filter(({order:o})=>o.paid&&o.code);
  if(x.action==="redeem"&&a.handover){
    const row=paid.find(({order:o})=>o.id===x.id);
    if(!row)return wrong();
    const result=staffOrder(row,now,simulate);
    if("error" in result)return result;
    row.order.used=now;
    row.run.audit.push({at:now,role:"restaurant",action:simulate?"simulated-redeem":"redeem",
      version:row.run.version,quantity:row.run.quantity,order:row.order.id});
    return {...result,used:iso(now)};
  }
  // Legacy viewers may still use their original QR and code. The new staff
  // UI uses check + signed selection exclusively; no four-digit direct redeem.
  if(x.action==="redeem"){
    if(x.method||!x.code)return fail("access");
    const row=paid.find(({order:o})=>!o.pickupCode&&o.code===x.code);
    if(!row)return wrong();
    // Preserve the previously supported legacy rehearsal scanner behavior.
    const result=staffOrder(row,now,true);
    if("error" in result)return result;
    row.order.used=now;
    row.run.audit.push({at:now,role:"restaurant",action:"legacy-redeem",version:row.run.version,quantity:row.run.quantity,order:row.order.id});
    return {units:row.order.units,total:row.order.units*cents,used:iso(now)};
  }
  if(x.method==="phone"){
    const phone=testPhone(x.phone,!!b.practice);
    if(!phone)return wrong();
    const matches=paid.filter(row=>row.order.phone===phone&&now<pickupEnd(row.run)&&now>=row.run.opened!);
    if(!matches.length)return wrong();
    const orders=matches.map(row=>staffOrder(row,now,simulate)).filter(v=>!("error" in v));
    return orders.length?{matches:orders}:staffOrder(matches[0],now,simulate);
  }
  if(x.method==="code"&&(!x.code||!checkPickupCode(x.code,a.studioRun)))return wrong();
  const rows=paid.filter(({run,order:o})=>x.method==="code"?
    o.pickupCode===x.code&&codeLookupOpen(run,now):o.code===x.code);
  if(!x.code||rows.length!==1)return wrong();
  return staffOrder(rows[0],now,simulate);
}
// Keep a reset marker while its referenced receipt can still become the
// buyer's foreground pass. A newer unpaid hold may expire; do not revive a
// pass the buyer already reset. Used receipts can still be shown after pickup.
function pruneResetMarkers(b:Batch,now:number){
  if(!b.rehearsalReset)return;
  const rows=new Map(located(b).map(row=>[row.order.id,row]));
  for(const [buyer,id] of Object.entries(b.rehearsalReset)){
    const row=rows.get(id);
    if(!row||row.order.buyer!==buyer||!receiptFor(row,now)||(!row.order.used&&now>=pickupEnd(row.run)))delete b.rehearsalReset[buyer];
  }
  if(!Object.keys(b.rehearsalReset).length)delete b.rehearsalReset;
}
// The current Drop revision owns the allowance. All browser sessions use the
// normalized order phone. Preserve the original paid row and codes for audit.
function customerRefunded(o:Order){
  return !!o.paid&&!o.stripe&&!!o.customerRefund&&o.customerRefund.at===o.refund;
}
function cancellationLimit(b:Batch,phone:string){
  const cancelled=new Set<string>();
  for(const o of b.orders){
    if(o.phone===phone&&customerRefunded(o))cancelled.add(o.id);
    if(cancelled.size===2)return true;
  }
  return false;
}
function receiptFor(row:Located,now:number,allowCancel=false){
  const {run,order:o}=row;
  const cutoff=claimCutoff(run);
  const eligible=allowCancel&&run.practice&&!run.mode&&!run.cancelled&&run.opened&&o.paid&&o.code&&!o.used&&!o.refund&&!o.stripe&&testPhone(o.phone,true);
  const limited=eligible&&now<cutoff&&cancellationLimit(run,o.phone);
  const cancel=eligible&&!limited&&run.practice&&run.opened&&now>=run.opened&&now<cutoff
    ?{id:o.id,version:run.version,closesAt:cutoff,...quote(run.practice.price,o.units,run.practice.tax)}:undefined;
  return o.paid&&!o.refund&&!o.stripe?.refundDue&&o.code?
    {...item(run,o.units),...(cancel?{customerCancel:cancel}:limited?{customerCancellationLimited:true}:eligible?{customerCancellationClosed:true}:{}),lastFour:o.phone.slice(-4),alertTicked:!!o.nextDrop,units:o.units,code:o.code,pickupCode:o.pickupCode,used:o.used?iso(o.used):null,pickupStart:iso(pickupStart(run)),
      pickupEnd:iso(pickupEnd(run)),expired:now>=pickupEnd(run)&&!o.used,version:run.version,reference:o.id.slice(-8)}:null;
}
// Read without creating a hold, sweeping payments or mutating a past run.
export function buyerReceipts(batch:Batch,buyer:string,now:number){
  if(!buyer||batch.cancelled)return [];
  return batch.orders.filter(o=>o.buyer===buyer)
    .flatMap(order=>{
      const receipt=receiptFor({run:batch,order},now);
      return receipt?[receipt]:[];
    }).reverse();
}
function earnings(o:Order,now:number,end:number){
  if(o.reason==="suspended"||o.stripe?.refundDue||o.refund||o.reason==="self"||o.reason==="duplicate"||(!o.used&&now>=end+day))return "void";
  if(o.settled)return "recorded";
  if(!o.used)return "pending";
  // All identities are fictional. No typed number alone authorizes an earning.
  return !o.verified?"held":"cleared";
}
export function sharing(b:Batch,c:Creator,now:number){
  const d=b.distribution?.[c];
  return !!d&&!d.suspended&&!!b.opened&&!b.cancelled&&!b.paused&&now>=b.opened&&now<claimCutoff(b);
}
function stats(b:Batch,c:Creator){
  const d=b.distribution?.[c];
  const claims=b.orders.filter(o=>o.visit?.creator===c&&o.paid&&o.code);
  return {status:!d?"pending":d.suspended?"suspended":"approved",opens:d?.opens??0,
    claims:claims.length,pickups:claims.filter(o=>o.used).length,refunds:claims.filter(o=>o.refund).length,
    first:claims.filter(o=>o.fee===150).length,returning:claims.filter(o=>o.fee===75).length,
    recorded:claims.reduce((sum,o)=>sum+(o.settled?o.fee??0:0),0)};
}
function summary(b:Batch,now:number,role:Actor["role"]){
  const paid=b.orders.filter(o=>o.paid);
  const end=pickupEnd(b);
  const income=(creator:Creator)=>paid.filter(o=>o.visit?.creator===creator).map(o=>({
    amount:o.fee??0,state:earnings(o,now,end)
  }));
  if(isCreator(role))return {creator:role,earnings:income(role),stats:stats(b,role),active:sharing(b,role,now)};
  const info={leadMinutes:b.leadMinutes??240,closesAt:b.opened?claimCutoff(b):undefined,stripe:!!b.mode,pending:b.orders.filter(o=>o.stripe&&(!o.paid||o.stripe.refundDue)).length,version:b.version,quantity:b.quantity,confirmed:b.confirmed,opened:b.opened,
    paused:b.paused,cancelled:b.cancelled,ended:!!b.opened&&now>=end};
  if(role==="restaurant")return info;
  const proceeds=(orders:Order[])=>orders.reduce((sum,o)=>sum+(b.practice?
    quote(b.practice.price,o.units,b.practice.tax).total:o.units*cents),0);
  const gross=proceeds(paid),refunds=proceeds(paid.filter(o=>o.refund));
  return {...info,creators:{maya:stats(b,"maya"),leo:stats(b,"leo")},gross,refunds,restaurant:(gross-refunds)*85/100,
    orders:paid.map(o=>({id:o.id,units:o.units,used:o.used,refund:o.refund,refunding:o.stripe?.refundDue,reviewRefund:needsRefundReview(o,now),failed:o.stripe?.failed,attempt:o.stripe?.attempt??0,creator:o.visit?.creator,
      ...(b.practice?{total:proceeds([o]),dish:b.practice.name}:{}),amount:o.fee??0,state:o.visit?earnings(o,now,end):undefined,reason:o.reason})),audit:b.audit.length};
}
export function acceptPayment(b:Batch,mine:Order,now:number){
  if(mine.paid)return;
  // A-13: money received too late never created a pass. A subsequent
  // refund of an accepted claim, however, cannot restore its premium.
  const accepted=(o:Order)=>o.phone===mine.phone&&!!o.paid&&!!o.code;
  const same=b.orders.filter(accepted);
  if(mine.visit){
    mine.fee=same.length||b.history?.some(p=>p.orders.some(accepted))?75:150;
    if(!b.distribution?.[mine.visit.creator]||b.distribution[mine.visit.creator]?.suspended)mine.reason="suspended";
    else if(same.some(o=>o.visit))mine.reason="duplicate";
    else if(mine.phone===(mine.visit.creator==="maya"?"+12025550198":"+12025550199"))mine.reason="self";
    else if(mine.visit.review)mine.reason="review";
  }
  do{mine.code=randomBytes(6).toString("hex").toUpperCase();}
  while(b.orders.some(o=>o!==mine&&o.code===mine.code));
  mine.paid=now;
}
// #518: This command is deliberately restricted to the simulated Studio run.
// It must never call a Stripe provider or apply to an archived/unknown-price order.
// The Store CAS serializes it with a competing handover or another cancellation.
function customerCancellation(b:Batch,a:Actor,x:Input,now:number){
  if(a.role!=="customer"||!a.studioRun||!a.rehearsal||a.stripe||b.mode||!a.buyer||
     !b.practice||!b.opened||!Number.isSafeInteger(now)||x.version!==b.version||
     typeof x.id!=="string"||!x.id)return fail("access");
  const rows=b.orders.filter(o=>o.id===x.id&&o.buyer===a.buyer);
  if(rows.length!==1)return fail("unavailable");
  const o=rows[0];
  if(o.stripe||!o.paid||!o.code||o.used||!testPhone(o.phone,true))return fail("unavailable");
  // The same owned order can recover its completed result after a response
  // is lost, even after cutoff. This branch never makes another write.
  if(o.refund!==undefined){
    if(o.customerRefund&&o.customerRefund.at===o.refund)
      return {customerCancellation:{reference:o.id.slice(-8),...o.customerRefund}};
    return fail("unavailable");
  }
  const cutoff=claimCutoff(b);
  if(b.cancelled||!Number.isSafeInteger(cutoff)||now<b.opened||now>=cutoff||
     !Number.isSafeInteger(o.paid)||o.paid>now||o.paid<b.opened)return fail("cancellation-closed");
  if(cancellationLimit(b,o.phone))return fail("cancellation-limit");
  let price:ReturnType<typeof quote>;
  try{price=quote(b.practice.price,o.units,b.practice.tax);}catch{return fail("unavailable");}
  o.customerRefund={at:now,total:price.total,tax:price.tax};
  o.refund=now;
  b.audit.push({at:now,role:a.role,action:"customer-cancel",version:b.version,quantity:b.quantity,order:o.id});
  return {customerCancellation:{reference:o.id.slice(-8),...o.customerRefund}};
}
function apply(b:Batch,a:Actor,x:Input,now:number){
  if(x.action==="customer-cancel")return customerCancellation(b,a,x,now);
  const {role,buyer}=a;
  const practice=a.studioRun?b.practice:undefined;
  const limit=practice?.limit??(a.studioRun?2:4);
  if(a.studioRun){
    const card=!!a.stripe&&!!practice&&b.mode==="test";
    if(!a.rehearsal||!!a.stripe!==card||(b.mode==="test")!==card||
       !(role==="customer"?(card?["offer","hold"]:["offer","hold","complete","reset"]):
       role==="restaurant"?["staff","check","redeem"]:card&&role==="studio"?["report","refund","retry-refund"]:[]).includes(x.action))return fail("access");
    if(x.action==="check"&&(!x.method||!["code","scan","phone","legacy"].includes(x.method)))return fail("input");
    if(x.action==="redeem"&&!a.handover)return fail("selection");
    // Refuse purchases before cleanup can turn a closed claim into a write.
    if((x.action==="hold"||x.action==="complete")&&
       (a.paused||b.paused||!b.opened||b.cancelled||now<b.opened||now>=claimCutoff(b)))return fail("paused");
    if(x.action==="complete"&&x.version!==b.version)return fail("paused");
  }
  const {action}=x;
  // Expired uncharged holds never became orders or passes. Retain all
  // paid, refunded, used and provider records, including archived passes.
  if(role==="customer"&&a.rehearsal&&!a.stripe&&["offer","hold","complete","reset"].includes(action))
    b.orders=b.orders.filter(o=>!expiredUnpaidHold(o,now));
  if(role==="customer"&&a.rehearsal&&!a.stripe&&["offer","hold","complete","reset"].includes(action))pruneResetMarkers(b,now);
  // Renew only through an authenticated buyer's availability request.
  const renewalBlock=role==="customer"&&action==="offer"&&!a.studioRun?renewFixture(b,a,now):undefined;
  const storageFull=role==="customer"&&a.rehearsal&&!a.stripe&&Buffer.byteLength(JSON.stringify(practice?{...b,history:undefined}:b))>storageLimit;
  const mismatch=!!b.quantity&&!!b.mode!==!!a.stripe;
  if(mismatch&&["hold","complete","publish","retry-refund"].includes(action))return fail("mode");
  const end=pickupEnd(b);
  const closesAt=claimCutoff(b);
  const open=!!b.opened&&!b.cancelled&&now>=b.opened&&now<closesAt;
  const closed=mismatch||!open||a.paused||b.paused||storageFull;
  if(!closed&&role==="customer"&&action==="offer"&&practice&&a.rehearsal&&!a.stripe&&!b.mode&&
     x.version===b.version&&a.reportingArrival&&Buffer.byteLength(JSON.stringify(b.sourceVisits??{}))<120000)
    rememberArrival(b,buyer,a.reportingArrival,now);
  const record=(order?:Order)=>b.audit.push({at:now,role,action,version:b.version,quantity:b.quantity,order:order?.id});
  if(action==="report"&&role!=="customer")return summary(b,now,role);
  if(action==="staff"&&role==="restaurant")return {staff:true,...(a.rehearsal?{...(a.studioRun?{kitchenSms:a.messagePreview?kitchenPreview(b,now,closesAt):undefined,pending:located(b).filter(({run,order:o})=>o.paid&&!o.used&&!o.refund&&!o.stripe?.refundDue&&!run.cancelled&&now<pickupEnd(run)).map(({run,order:o})=>({...(run.practice?{name:run.practice.name}:{}),units:o.units,reference:o.id.slice(-8)}))}:{}),pendingCount:located(b).filter(({run,order:o})=>o.paid&&!o.used&&!o.refund&&!o.stripe?.refundDue&&!run.cancelled&&now<pickupEnd(run)).length}:{})};
  if(isCreator(role))return fail("access");
  if(role==="studio"||action==="confirm"){
    if(x.version!==b.version)return fail("stale");
    if(action==="restart"&&!b.orders.some(o=>o.stripe&&(!o.paid||o.stripe.refundDue))&&role==="studio"&&b.opened&&(b.cancelled||now>=end)&&
       !b.orders.some(o=>o.used&&o.visit&&["held","cleared"].includes(earnings(o,now,end)))){
      const {history=[],auth,rehearsalReset,...snapshot}=b;
      // Fixture renewal must not spend the operator's five restart slots.
      // The former cap still applies to non-fixture archives; fixture history
      // is instead bounded by the same conservative row budget as renewal.
      if(!fixtureCreated(b)&&history.filter(r=>!fixtureCreated(r)).length>=maxArchives)return fail("limit");
      snapshot.visits={};
      const next:Batch={...initial(),history:[...history,snapshot],version:newId(),auth,rehearsalReset};
      if((fixtureCreated(b)||history.some(fixtureCreated))&&Buffer.byteLength(JSON.stringify(next))>storageLimit)return fail("fixture-storage");
      Object.keys(b).forEach(key=>delete (b as unknown as Record<string,unknown>)[key]);
      Object.assign(b,next);
      record();
      return summary(b,now,role);
    }
    if(role==="studio"&&isCreator(x.id)&&["approve","suspend"].includes(action)){
      if(!b.opened||b.cancelled)return fail("stale");
      const roster=b.distribution??={};
      const profile=roster[x.id];
      if(action==="approve"&&!profile&&open){
        roster[x.id]={approved:now,opens:0};
      }else if(action==="suspend"&&profile&&!profile.suspended){
        profile.suspended=now;
        for(const o of b.orders)if(o.visit?.creator===x.id&&!o.settled)o.reason="suspended";
      }else return fail("stale");
      b.audit.push({at:now,role,action:action+"-"+x.id,version:b.version,quantity:b.quantity});
      return summary(b,now,role);
    }
    if(role==="studio"&&b.opened&&((action==="pause"&&b.paused)||(action==="resume"&&!b.paused)))return summary(b,now,role);
    if((action==="draft"||action==="resume")&&
      b.audit.filter(e=>["draft","pause","resume"].includes(e.action)).length>=maxAdmin)return fail("limit");
    if(role==="restaurant"&&action==="confirm"&&b.quantity&&!b.confirmed&&!b.opened)b.confirmed=now;
    else if(role!=="studio")return fail("access");
    else if(action==="draft"&&!b.opened){
      const q=x.quantity;
      if(typeof q!=="number"||!Number.isInteger(q)||q<11||q>25)return fail("input");
      const lead=x.leadMinutes===undefined?240:x.leadMinutes;
      if(typeof lead!=="number"||!Number.isInteger(lead)||lead<75||lead>10080)return fail("lead"); // Biryani: 60 minutes prep plus 15 minutes for final count.
      if(claimCutoff({...b,opened:now,leadMinutes:lead})<=now)return fail("cutoff");
      b.leadMinutes=lead;
      b.mode=a.stripe?"test":undefined;b.quantity=q;b.confirmed=undefined;b.version=newId();
    }else if(action==="publish"&&b.confirmed&&!b.opened){
      if(claimCutoff({...b,opened:now})<=now)return fail("cutoff");
      b.opened=now;
    }
    else if((action==="pause"||action==="resume")&&b.opened&&!b.cancelled)b.paused=action==="pause";
    else if(action==="cancel"&&b.opened&&!b.cancelled&&!b.orders.some(o=>o.used)){
      b.cancelled=now;
      b.orders=b.orders.filter(o=>o.paid||o.stripe);
      for(const o of b.orders){
        if(o.stripe){
          if(o.paid&&!o.refund&&!o.stripe.refundDue){
            o.stripe.refundDue=true;o.stripe.refundRequestedAt=now;
          }
        }
        else o.refund??=now;
      }
    }else{
      const o=b.orders.find(o=>o.id===x.id&&o.paid);
      if(!o||o.refund)return fail("stale");
      if(action==="retry-refund"&&o.stripe?.failed&&o.stripe.refundDue&&
        o.stripe.refundId&&x.previous===String(o.stripe.attempt??0)&&(o.stripe.attempt??0)<3){
        (o.stripe.failedRefunds??=[]).push(o.stripe.refundId);
        o.stripe.attempt=(o.stripe.attempt??0)+1;
        o.stripe.refundRequestedAt=now;o.stripe.failed=false;delete o.stripe.refundId;delete o.stripe.checked;
      }else if(action==="refund"&&!o.used&&!o.stripe?.refundDue){
        if(o.stripe){o.stripe.refundDue=true;o.stripe.refundRequestedAt=now;}
        else o.refund=now;
      }
      else if(action==="verify"&&o.visit&&earnings(o,now,end)==="held")o.verified=now;
      else if(action==="record"&&o.visit&&earnings(o,now,end)==="cleared")o.settled=now;
      else return fail("stale");
      record(o);
      return summary(b,now,role);
    }
    record();
    return summary(b,now,role);
  }
  if(role==="restaurant"){
    if(a.rehearsal&&(!a.stripe||a.studioRun&&practice&&b.mode==="test"))return rehearsalStaff(b,a,x,now);
    if(action!=="check"&&action!=="redeem")return fail("access");
    if(!b.opened||now>=end||now<b.opened||b.cancelled)return fail("window");
    b.misses=b.misses.filter(t=>t>now-60000);
    if(b.misses.length>=5)return fail("rate");
    const o=b.orders.find(o=>o.paid&&o.code&&o.code===x.code);
    if(!o){b.misses.push(now);return fail("invalid");}
    if(o.refund)return fail("refunded");
    if(o.stripe?.refundDue)return fail("refunding");
    if(o.used)return {error:"used",used:iso(o.used)};
    if(action==="redeem"){o.used=now;record(o);}
    return {units:o.units,total:o.units*cents,used:o.used?iso(o.used):null};
  }
  if(!["offer","hold","complete","visit",...(a.rehearsal&&!a.stripe?["reset"]:[])].includes(action))return fail("access");
  const v=b.visits[buyer];
  if(action==="visit"){
    if(!isCreator(x.creator)||!x.ticket||closed||!sharing(b,x.creator,now))return fail("expired");
    const profile=b.distribution![x.creator]!;
    if(Number(x.ticket.split(".")[0])<profile.approved)return fail("stale");
    // The same creator cannot re-arm an earlier visit on reload, even
    // with a fresh landing ticket. Keep consumed visits as tombstones
    // until expiry so an older creator can never become eligible again.
    if(v?.id===x.ticket||v?.creator===x.creator)return {accepted:true};
    for(const [key,item] of Object.entries(b.visits))if(now>=item.at+day)delete b.visits[key];
    if(!v&&Object.keys(b.visits).length>=maxVisits)return fail("limit");
    if(Object.values(b.visits).some(other=>other.id===x.ticket)||Number(x.ticket.split(".")[0])<b.opened!)return fail("stale");
    // Ticket timestamps are issued and validated on the server. Never let
    // a replay replace a newer visit, including one already consumed.
    if(v&&Number(v.id.split(".")[0])>=Number(x.ticket.split(".")[0]))return fail("stale");
    profile.opens++;
    b.visits[buyer]={id:x.ticket,creator:x.creator,at:now,review:!!v&&
      (v.creator!==x.creator||v.review)&&now-v.at<600000};
    return {accepted:true};
  }
  // The legacy flow also releases expired unpaid holds.
  if(!a.rehearsal)b.orders=b.orders.filter(o=>reserved(o,now));
  const ownRows=(a.rehearsal?located(b):b.orders.map(order=>({run:b,order}))).reverse()
    .filter(({order:o})=>o.buyer===buyer&&!o.refund&&reserved(o,now))
    .sort((x,y)=>y.order.expires-x.order.expires);
  // A picked-up receipt from an earlier Studio date belongs in previous
  // passes. It must not take over the next Drop's Claim button.
  let selected:Located|undefined=a.studioRun?ownRows.find(row=>row.run===b):ownRows[0];
  if(a.rehearsal&&selected&&(b.rehearsalReset?.[buyer]===selected.order.id||selected.order.paid&&(!receiptFor(selected,now)||now>=pickupEnd(selected.run)&&!selected.order.used)))selected=undefined;
  let mine:Order|undefined=selected?.order;
  if(action==="reset"){
    if(mine&&!mine.paid)return fail("wait");
    if(mine&&mine.paid){
      // The only lasting marker points at a retained paid order; a fixed
      // lifetime buyer count would permanently disable reset. Bound storage
      // without affecting the receipt or changing any historical order.
      const resets={...b.rehearsalReset,[buyer]:mine.id};
      const audit=[...b.audit,{at:now,role,action,version:b.version,quantity:b.quantity}];
      if(Buffer.byteLength(JSON.stringify({...b,rehearsalReset:resets,audit}))>storageLimit)return fail("fixture-reset-storage");
      b.rehearsalReset=resets;b.audit=audit;mine=undefined;selected=undefined;
    }
  }
  const active=liveOrders(b,now);
  const synthetic=!!(practice&&a.studioRun&&a.rehearsal&&!a.stripe&&!b.mode);
  const orderCount=()=>synthetic?b.orders.filter(o=>!customerRefunded(o)).length:b.orders.length;
  if(action==="hold"&&(!mine||mine.used)){
    if(storageFull)return fail("fixture-storage");
    if(closed)return fail("paused");
    // Keep the original pilot cap. The flexible Studio path uses its
    // approved stock ceiling, code pool and serialized-state budget.
    if(orderCount()>=(practice?maxStockUnits:maxOrders))return fail("limit");
    if(x.version!==b.version||x.previous!==mine?.code)return fail("expired");
    const phone=testPhone(x.phone,!!practice),units=x.units;
    if(!phone||typeof units!=="number"||!Number.isInteger(units)||units<1||units>limit)return fail("input");
    if(synthetic&&cancellationLimit(b,phone))return fail("cancellation-limit");
    const same=active.filter(o=>o.phone===phone);
    if(same.some(o=>!o.paid))return fail("wait");
    if(sum(same)+units>limit)return fail("limit");
    if(sum(active)+units>b.quantity)return fail("capacity");
    const pickupCode=a.rehearsal?reservationCode(b,now,a.studioRun):undefined;
    if(a.rehearsal&&!pickupCode)return fail("capacity");
    const visit=!synthetic&&v&&sharing(b,v.creator,now)&&now>=v.at&&now<v.at+day&&!b.orders.some(o=>o.visit?.id===v.id)?v:undefined;
    mine={id:randomUUID(),stripe:a.stripe?{}:undefined,buyer,phone,units,expires:now+practiceHoldMs,visit,pickupCode,
      ...(synthetic?{
        reportingSource:reportingSourceAtHold(b.version,b.sourceVisits?.[buyer]?.last,now),
        testCredit:heldCredit(b,buyer,now)
      }:{})};
    // Bind pending consent to the newly accepted hold only. Never trust
    // client-supplied timestamps, text or a second phone number.
    if(a.studioRun&&a.rehearsal&&x.nextDrop===true&&x.nextDropVersion===nextDropWordingVersion)
      mine.nextDrop={version:nextDropWordingVersion,wording:nextDropCopy,at:now};
    selected={run:b,order:mine};
    b.orders.push(mine);active.push(mine);
  }
  if(action==="complete"){
    if(!mine||mine.id!==x.id||selected?.run.cancelled||!selected)return fail("expired");
    if(!mine.paid){
      if(mine.stripe)return fail("provider");
      if(synthetic&&cancellationLimit(selected.run,mine.phone))return fail("cancellation-limit");
      if(now>=mine.expires)return fail("expired");
      if(synthetic)mine.verifiedCustomer=verifiedCustomer(selected.run,mine);
      acceptPayment(selected.run,mine,now);
      selected.run.audit.push({at:now,role,action,version:selected.run.version,quantity:selected.run.quantity,order:mine.id});
    }
  }
  const allowCancel=!!(a.customerCancellation&&a.studioRun&&a.rehearsal&&!a.stripe&&!b.mode);
  const customerCancellations=allowCancel?located(b).filter(({order:o})=>o.buyer===buyer&&o.customerRefund&&o.refund===o.customerRefund.at)
    .map(({order:o})=>({reference:o.id.slice(-8),...o.customerRefund!})):undefined;
  const pageSize=5;
  const prior=a.rehearsal?ownRows.filter(row=>row.order!==mine).map(row=>receiptFor(row,now,allowCancel&&row.run===b)).filter(row=>row!==null):[];
  const requestedPage=typeof x.historyPage==="number"&&Number.isSafeInteger(x.historyPage)&&x.historyPage>=0?x.historyPage:0;
  const previousPage=Math.min(requestedPage,Math.max(0,Math.ceil(prior.length/pageSize)-1));
  const start=b.opened?pickupStart(b):now;
  const passSms=a.studioRun&&a.messagePreview&&a.rehearsal&&mine&&selected?.run===b
    ?buyerPreview(b,mine,buyer,now):undefined;
  // Only a current approved Studio snapshot may advertise a future opening.
  // This is display evidence, never permission to hold or pay.
  const openingWindow=practice&&a.studioRun&&a.rehearsal&&role==="customer"&&action==="offer"&&
    x.version===b.version&&!!b.confirmed&&!mismatch&&!a.paused&&!b.paused&&!b.cancelled&&!storageFull&&
    b.opened!==undefined&&Number.isSafeInteger(now)&&Number.isSafeInteger(b.opened)&&
    now<b.opened&&b.opened<closesAt&&sum(active)<b.quantity
      ?{asOf:now,opensAt:b.opened}:undefined;
  return {...(openingWindow?{openingWindow}:{}),...(passSms?{passSms}:{}),...(customerCancellations?{customerCancellations}:{}),claimWindow:closed?undefined:{asOf:now,closesAt},stripe:!!b.mode,name:practice?.name??(a.studioRun?"Biryani Test Tray":"Biryani Family Tray"),
    seller:practice?.seller??"Saffron Table",address:practice?.address??"Prosper",zone:"America/Chicago",
    pickupStart:iso(start),pickupEnd:iso(b.opened?end:start+day),version:b.opened?b.version:undefined,
    ...(practice?{taxMode:practice.tax.mode,quantity:b.quantity,unit:practice.unit,plural:practice.plural,feeds:practice.feeds,holdMinutes:practiceHoldMs/60000,
      contents:practice.contents,contains:[...practice.contains],poster:practice.poster,video:practice.video,occasion:practice.occasion,...(practice.dineIn?{dineIn:true as const}:{}),
      prices:Array.from({length:limit},(_,i)=>quote(practice.price,i+1,practice.tax))}:{}),
    limit,cents:practice?.price??cents,closed,...(a.paused||b.paused?{stopped:true}:{}),free:b.opened&&!b.cancelled&&!storageFull&&(!practice||orderCount()<maxStockUnits)?b.quantity-sum(active):0,
    soldOut:!!b.opened&&!b.cancelled&&sum(active.filter(o=>o.paid))===b.quantity,
    own:mine&&!mine.paid&&!(a.studioRun&&closed)?{id:mine.id,units:mine.units,expiresAt:iso(mine.expires),pending:mismatch||!!mine.stripe&&now>=mine.expires}:null,
    receipt:a.rehearsal?(selected?receiptFor(selected,now,allowCancel&&selected.run===b):null):mine?.paid&&!mine.stripe?.refundDue&&(now<end||mine.used)?{units:mine.units,code:mine.code!,used:mine.used?iso(mine.used):null}:null,
    ...(a.rehearsal?{rehearsal:true,renewalBlocked:storageFull?"storage":renewalBlock,previousPasses:prior.slice(previousPage*pageSize,(previousPage+1)*pageSize),previousPage,previousHasMore:(previousPage+1)*pageSize<prior.length}:{})};
}
export async function run(store:Store,actor:Actor,input:Input,clock=Date.now){
  for(let attempt=0;attempt<32;attempt++){
    const {batch,revision}=await store.load();
    const before=JSON.stringify(batch);
    const result=apply(batch,actor,input,clock());
    if(before===JSON.stringify(batch)||await store.save(batch,revision))return result;
  }
  throw Error("Busy");
}
