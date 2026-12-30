import {randomBytes} from "node:crypto";
import {passState,passToken} from "../../lib/pilot/saved-pass";
import {type Batch,type Order} from "../../lib/pilot/run";

// Offline fixtures only. There is no transport, server action, provider
// lookup or write to a Studio order. All effects belong to this rehearsal.
type Role="founder"|"customer"|"cashier";
type Actor={role:Role;id:string;restaurant?:string};
type Contact={orderId:string;email:string};
type Kind="pass"|"cancelled"|"refund";
type Sheet={title:string;window:string;version:string;restaurant:string;printedAt:number;rows:{code:string;units:number}[]};
export const lostTitle="Lost your pass?";
export const lostResponse="If the details match an active pass, we’ll send it to the original email address. You can also ask at the restaurant.";
const reference=(o:Order)=>o.id.slice(-8);
const clean=(s:string)=>s.trim().toLowerCase();
export function rehearseRecovery(source:Batch,restaurant:string,contacts:Contact[]){
  if(!restaurant||!source.pickupSlot||!source.practice||!source.opened||
    source.orders.some(o=>!/^\+1(202|214)55501\d\d$/.test(o.phone)))throw Error("Synthetic Studio offer required");
  const box=new Map<string,string>();
  for(const entry of contacts){
    if(!/^[a-z0-9._-]+@example\.invalid$/.test(entry.email)||box.has(entry.orderId)||
       !source.orders.some(o=>o.id===entry.orderId))throw Error("Expected one fixture address per order");
    box.set(entry.orderId,entry.email);
  }
  const run=structuredClone(source),slot=run.pickupSlot!,offer=run.practice!;
  const ct=(t:number)=>new Date(t).toLocaleString("en-US",{timeZone:"America/Chicago",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
  const window=ct(slot.start)+" – "+ct(slot.end)+" CT";
  const cutoff=slot.start-(run.leadMinutes??240)*60000;
  const signing=randomBytes(32).toString("hex"),host="preview.invalid";
  const jobs=new Map<string,{order:string;kind:Kind;attempts:number;state:"queued"|"failed"|"delivered"|"obsolete"}>();
  const requests=new Map<string,number[]>(),marks=new Map<string,{by:string;at:number;recorded:number}>();
  const lostByOrder=new Map<string,number[]>();
  const stopped=new Set<string>(),changed=new Set<string>();
  const attempts=new Map<string,{first:number;last:number;count:number;email:boolean;done:boolean}>();
  const printed=new WeakMap<Sheet,Map<string,string>>();
  const incidents=new Set<string>();
  const staff=(a:Actor)=>a.role==="cashier"&&!!a.id&&a.restaurant===restaurant;
  const founder=(a:Actor)=>a.role==="founder"&&!!a.id;
  function find(ref:string){
    if(!/^[a-f0-9]{8}$/.test(ref))return;
    const matches=run.orders.filter(o=>reference(o)===ref);
    return matches.length===1?matches[0]:undefined;
  }
  function kind(o:Order,now:number):Kind|undefined{
    if(!Number.isFinite(now)||!o.paid||o.paid>now)return;
    if(o.refund)return "refund";
    if(o.used)return;
    if(run.cancelled)return "cancelled";
    if(passState(run,o,now)?.status==="Paid")return "pass";
  }
  function queue(o:Order,now:number,request:string){
    const k=kind(o,now);
    if(!k||!box.has(o.id))return;
    const id=[o.id,k,request].join(":");
    if(!jobs.has(id))jobs.set(id,{order:o.id,kind:k,state:"queued",attempts:0});
    return id;
  }
  return {
    // Only the synthetic founder can change fixture state. STOP is number-wide,
    // independent of marketing preferences and independent of the pass itself.
    stopTexts(a:Actor,ref:string){
      const o=founder(a)?find(ref):undefined;
      if(o)stopped.add(o.phone);
    },
    markCountIssue(a:Actor,ref:string){
      const o=founder(a)?find(ref):undefined;
      if(o)changed.add(o.id);
    },
    // One simulated outcome per attempt. No DB, network, provider or send switch.
    orderMessage(a:Actor,ref:string,event:Kind|"change",now:number,outcome:"failed"|"delivered"){
      const o=founder(a)?find(ref):undefined;
      if(!o||!Number.isSafeInteger(now)||!["failed","delivered"].includes(outcome))return;
      const current=kind(o,now);
      if(!current)return;
      if(event==="change"?current!=="pass"||!changed.has(o.id):current!==event)return;
      const key=o.id+":"+event;
      const job=attempts.get(key)??{first:now,last:now,count:0,email:false,done:false};
      if(job.done||now<job.last)return;
      const email=job.email||stopped.has(o.phone);
      // Three further attempts at 2, 5 and 10 minutes after the first failure.
      const due=job.first+[0,2,5,10][job.count]*60000;
      if(!email&&now<due)return;
      const subject={pass:"Your pickup pass",refund:"Refund confirmed",
        cancelled:"Drop cancelled",change:"Order update"}[event];
      const detail={
        pass:"Paid for "+o.units+" × "+offer.name+" at "+offer.seller+". Pickup "+window+" at "+offer.address+".",
        refund:"Your refund is confirmed. This pass can no longer be used.",
        cancelled:"This Drop was cancelled. Please do not travel to the restaurant. Refund confirmation is separate.",
        change:"The restaurant reported a count issue with your order. Contact HelloDrop before pickup."
      }[event];
      const link=event==="pass"?"https://"+host+"/saved-pass#"+passToken(signing,host,run.version,o):undefined;
      const body="HelloDrop test · Order "+ref+" · "+detail+(link?" Anyone with the link can collect. Keep it private. "+link:"");
      const recipient=email?box.get(o.id):o.phone;
      const failed=!recipient||outcome==="failed";
      job.last=now;
      if(!email)job.count++;
      job.done=!failed||email;
      job.email=failed&&(event!=="pass"||job.count===4);
      attempts.set(key,job);
      return {sending:false as const,channel:email?"email":"sms",to:recipient,
        subject:email?"HelloDrop test · "+subject:undefined,body:recipient?body:undefined,
        needsHelp:email&&failed,nextAt:job.done?undefined:job.email?now:job.first+[0,2,5,10][job.count]*60000};
    },
    // Reflect a later state from the synthetic order source, never initiate a refund.
    observe(ref:string,event:"used"|"refund"|"pending"|"cancelled",at:number){
      const o=find(ref);
      if(!o?.paid||at<o.paid||!Number.isFinite(at))return;
      if(event==="cancelled")run.cancelled=at;
      else if(event==="pending")o.stripe={...o.stripe,refundDue:true};
      else o[event]=at;
    },
    pending(a:Actor){
      if(founder(a))return [...jobs].filter(([,j])=>j.state==="queued"||j.state==="failed").map(([id])=>id);
    },
    lookup(a:Actor,ref:string,now:number){
      const o=founder(a)?find(ref):undefined;
      if(!o)return;
      const status=passState(run,o,now)?.status;
      return {reference:ref,units:o.units,status,delivery:[...jobs.values()].filter(j=>j.order===o.id)
        .map(j=>({kind:j.kind,state:j.state,attempts:j.attempts}))};
    },
    prepare(a:Actor,ref:string,now:number){
      const o=founder(a)?find(ref):undefined;
      if(o)return queue(o,now,"event");
    },
    // This response is deliberately identical on a miss, rate limit or match.
    lost(device:string,ref:string,email:string,now:number){
      if(!device||!Number.isFinite(now))return lostResponse;
      const recent=(requests.get(device)??[]).filter(t=>now-t<60000);
      if(recent.length>=3)return lostResponse;
      requests.set(device,[...recent,now]);
      const o=find(ref);
      if(o&&kind(o,now)==="pass"&&box.get(o.id)===clean(email)){
        const times=(lostByOrder.get(o.id)??[]).filter(t=>now-t<3600000);
        if(times.length>=3)return lostResponse;
        const count=jobs.size;
        if(queue(o,now,"lost-"+Math.floor(now/60000))&&jobs.size>count)
          lostByOrder.set(o.id,[...times,now]);
      }
      return lostResponse;
    },
    preview(a:Actor,id:string,now:number,result:"failed"|"delivered"){
      const job=jobs.get(id);
      if(!founder(a)||!job||job.state==="delivered"||job.state==="obsolete")return;
      const o=run.orders.find(row=>row.id===job.order)!;
      if(kind(o,now)!==job.kind){job.state="obsolete";return;}
      const ref=reference(o),what=o.units+" × "+offer.name+" at "+offer.seller;
      const subject=job.kind==="refund"?"Refund confirmed":job.kind==="cancelled"?"Drop cancelled":"Your HelloDrop pickup pass";
      const body=job.kind==="refund"?"Your refund has been confirmed. This pass can no longer be used.":
        job.kind==="cancelled"?"This Drop was cancelled. Please do not travel to the restaurant. We’ll confirm your refund separately.":
        "Pickup "+window+" at "+offer.address+". Show your pass at pickup. Anyone with the link can collect the order. Keep it private.";
      job.state=result;job.attempts++;
      return {to:box.get(o.id),subject,body:"Order "+ref+" · "+what+"\n"+body,
        ...(job.kind==="pass"?{link:"https://"+host+"/saved-pass#"+passToken(signing,host,run.version,o)}:{}),
        needsHelp:result==="failed"};
    },
    print(a:Actor,now:number):Sheet|undefined{
      if(!staff(a)||!Number.isFinite(now)||now<cutoff||now>=slot.end||run.cancelled||
        run.orders.some(o=>!o.paid&&(o.expires>now||o.stripe&&!o.stripe.failed)))return;
      const codes=new Map<string,string>();
      const rows=[];
      for(const o of run.orders){
        if(kind(o,now)!=="pass")continue;
        if(!o.pickupCode||!/^\d{4}$/.test(o.pickupCode)||codes.has(o.pickupCode))return;
        codes.set(o.pickupCode,o.id);rows.push({code:o.pickupCode,units:o.units});
      }
      const sheet=Object.freeze({version:run.version,restaurant,printedAt:now,rows,title:offer.seller+" · "+offer.name,window});
      printed.set(sheet,codes);
      return sheet;
    },
    reconcile(a:Actor,sheet:Sheet,code:string,at:number,now:number){
      const id=printed.get(sheet)?.get(code);
      if(!staff(a)||sheet.version!==run.version||sheet.restaurant!==restaurant||!id||
        !Number.isFinite(at)||!Number.isFinite(now)||at<Math.max(slot.start,sheet.printedAt)||
        at>=slot.end||at>now||now>slot.end+24*3600000)return "refused";
      const o=run.orders.find(row=>row.id===id)!;
      if(marks.has(id)||o.used||o.refund||o.stripe?.refundDue||run.cancelled){
        incidents.add(id);return "incident";
      }
      marks.set(id,{by:a.id,at,recorded:now});o.used=at;
      return "recorded";
    },
    audit(a:Actor){
      if(founder(a))return {entries:[...marks.values()].map(row=>({...row})),incidents:incidents.size};
    },
  };
}

export function paperList(sheet:Sheet){
  return ["HelloDrop · Offline pickup backup",sheet.title,sheet.window,"Keep this list private. Use only when the cashier page is unavailable.",
    "Check the code, mark one collection and enter its time. Reconcile when online.",
    "Pickup code    Quantity    Collected    Time (CT)",
    ...sheet.rows.map(row=>row.code+"           "+row.units+"           [ ]          __:__")].join("\n");
}
