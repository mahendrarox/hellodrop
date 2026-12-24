// One private, synthetic DFW run. No production grants, SMS or real money.
import {randomBytes,randomUUID} from "node:crypto";
import {fixturePhone} from "../commerce/direct-checkout";
export const creators=["maya","leo"] as const;
export type Creator=typeof creators[number];
export const isCreator=(v:unknown):v is Creator=>creators.some(x=>x===v);
export const newId=()=>randomBytes(16).toString("hex");
export const day=86400000;
type Visit={id:string;at:number;creator:Creator;review:boolean};
export type Order={
  id:string;buyer:string;phone:string;units:number;expires:number;visit?:Visit;
  stripe?:{failed?:boolean;attempt?:number;checked?:number;session?:string;intent?:string;refundDue?:boolean;event?:string;refundId?:string};
  paid?:number;code?:string;used?:number;refund?:number;fee?:number;
  reason?:"suspended"|"duplicate"|"self"|"review";verified?:number;settled?:number;
};
type Audit={at:number;role:string;action:string;version:string;quantity:number;order?:string};
export type Batch={
  leadMinutes?:number;
  pickupSlot?:{start:number;end:number};
  pickupUntil?:number;lastCustomerSweep?:number;mode?:"test";version:string;quantity:number;confirmed?:number;opened?:number;paused?:boolean;cancelled?:number;
  auth?:import("./verify").AuthState;
  distribution?:Partial<Record<Creator,{approved:number;suspended?:number;opens:number}>>;
  history?:Batch[];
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
export type Input={action:string;version?:string;quantity?:unknown;leadMinutes?:unknown;units?:unknown;phone?:unknown;
  id?:string;previous?:string;code?:string;creator?:unknown;ticket?:string};
export type Actor={role:"customer"|"restaurant"|"studio"|Creator;buyer:string;paused?:boolean;stripe?:boolean};
const iso=(t:number)=>new Date(t).toISOString();
const fail=(error:string)=>({error});
const sum=(orders:Order[])=>orders.reduce((s,c)=>s+c.units,0);
const cents=3200;
// Leave room for completed orders and pickup even if an operator keeps
// editing a draft. Archived visits need no replay state after the run closes.
const maxVisits=96,maxOrders=50,maxAdmin=64,maxArchives=5;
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
  const gross=sum(paid)*cents,refunds=sum(paid.filter(o=>o.refund))*cents;
  return {...info,creators:{maya:stats(b,"maya"),leo:stats(b,"leo")},gross,refunds,restaurant:(gross-refunds)*85/100,
    orders:paid.map(o=>({id:o.id,units:o.units,used:o.used,refund:o.refund,refunding:o.stripe?.refundDue,failed:o.stripe?.failed,attempt:o.stripe?.attempt??0,creator:o.visit?.creator,
      amount:o.fee??0,state:o.visit?earnings(o,now,end):undefined,reason:o.reason})),audit:b.audit.length};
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
function apply(b:Batch,a:Actor,x:Input,now:number){
  const {role,buyer}=a;
  const {action}=x;
  const mismatch=!!b.quantity&&!!b.mode!==!!a.stripe;
  if(mismatch&&["hold","complete","publish","retry-refund"].includes(action))return fail("mode");
  const end=pickupEnd(b);
  const closesAt=claimCutoff(b);
  const open=!!b.opened&&!b.cancelled&&now>=b.opened&&now<closesAt;
  const closed=mismatch||!open||a.paused||b.paused||false;
  const record=(order?:Order)=>b.audit.push({at:now,role,action,version:b.version,quantity:b.quantity,order:order?.id});
  if(action==="report"&&role!=="customer")return summary(b,now,role);
  if(action==="staff"&&role==="restaurant")return {staff:true};
  if(isCreator(role))return fail("access");
  if(role==="studio"||action==="confirm"){
    if(x.version!==b.version)return fail("stale");
    if(action==="restart"&&!b.orders.some(o=>o.stripe&&(!o.paid||o.stripe.refundDue))&&role==="studio"&&b.opened&&(b.cancelled||now>=end)&&
       !b.orders.some(o=>o.used&&o.visit&&["held","cleared"].includes(earnings(o,now,end)))){
      const {history=[],auth,...snapshot}=b;
      if(history.length>=maxArchives)return fail("limit");
      snapshot.visits={};
      Object.assign(b,initial(),{history:[...history,snapshot],version:newId(),distribution:undefined,auth,leadMinutes:undefined,pickupSlot:undefined,pickupUntil:undefined,mode:undefined,confirmed:undefined,opened:undefined,paused:false,cancelled:undefined});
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
        if(o.stripe){if(o.paid&&!o.refund)o.stripe.refundDue=true;}
        else o.refund??=now;
      }
    }else{
      const o=b.orders.find(o=>o.id===x.id&&o.paid);
      if(!o||o.refund)return fail("stale");
      if(action==="retry-refund"&&o.stripe?.failed&&o.stripe.refundDue&&
        x.previous===String(o.stripe.attempt??0)&&(o.stripe.attempt??0)<3){
        o.stripe.attempt=(o.stripe.attempt??0)+1;
        o.stripe.failed=false;delete o.stripe.refundId;delete o.stripe.checked;
      }else if(action==="refund"&&!o.used&&!o.stripe?.refundDue){
        if(o.stripe)o.stripe.refundDue=true;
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
  if(!["offer","hold","complete","visit"].includes(action))return fail("access");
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
  b.orders=b.orders.filter(o=>o.paid||o.stripe||o.expires>now);
  let mine=b.orders.slice().reverse().find(o=>o.buyer===buyer&&!o.refund);
  const active=b.orders.filter(o=>!o.refund);
  if(action==="hold"&&(!mine||mine.used)){
    if(closed)return fail("paused");
    if(b.orders.length>=maxOrders)return fail("limit");
    if(x.version!==b.version||x.previous!==mine?.code)return fail("expired");
    const phone=fixturePhone(x.phone),units=x.units;
    if(!phone||typeof units!=="number"||!Number.isInteger(units)||units<1||units>4)return fail("input");
    const same=active.filter(o=>o.phone===phone);
    if(same.some(o=>!o.paid))return fail("wait");
    if(sum(same)+units>4)return fail("limit");
    if(sum(active)+units>b.quantity)return fail("capacity");
    const visit=v&&sharing(b,v.creator,now)&&now>=v.at&&now<v.at+day&&!b.orders.some(o=>o.visit?.id===v.id)?v:undefined;
    mine={id:randomUUID(),stripe:a.stripe?{}:undefined,buyer,phone,units,expires:now+300000,visit};
    b.orders.push(mine);active.push(mine);
  }
  if(action==="complete"){
    if(!mine||mine.id!==x.id||b.cancelled)return fail("expired");
    if(!mine.paid){
      if(mine.stripe)return fail("provider");
      acceptPayment(b,mine,now);record(mine);
    }
  }
  const start=b.opened?pickupStart(b):now;
  return {claimWindow:closed?undefined:{asOf:now,closesAt},stripe:!!b.mode,name:"Biryani Family Tray",seller:"Saffron Table",address:"Prosper",zone:"America/Chicago",
    pickupStart:iso(start),pickupEnd:iso(b.opened?end:start+day),version:b.opened?b.version:undefined,
    limit:4,cents,closed,free:b.opened&&!b.cancelled?b.quantity-sum(active):0,
    soldOut:!!b.opened&&!b.cancelled&&sum(active.filter(o=>o.paid))===b.quantity,
    own:mine&&!mine.paid?{id:mine.id,units:mine.units,expiresAt:iso(mine.expires),pending:mismatch||!!mine.stripe&&now>=mine.expires}:null,
    receipt:mine?.paid&&!mine.stripe?.refundDue&&(now<end||mine.used)?{units:mine.units,code:mine.code!,used:mine.used?iso(mine.used):null}:null};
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
