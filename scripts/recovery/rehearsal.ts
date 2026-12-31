import {artwork,bubble} from "../../app/brand-art";
import {randomBytes} from "node:crypto";
import {passState,passToken} from "../../lib/pilot/saved-pass";
import {type Batch,type Order} from "../../lib/pilot/run";

// Offline fixtures only. There is no transport, server action, provider
// lookup or write to a Studio order. All effects belong to this rehearsal.
type Role="founder"|"customer"|"cashier";
type Actor={role:Role;id:string;restaurant?:string};
type Contact={orderId:string;email:string};
type Kind="pass"|"cancelled"|"refund";
type Notice=Kind|"change";
type Attempt={first:number;last:number;count:number;email:boolean;done:boolean;unknown?:{id:string;email:boolean}};
type ProviderStatus="accepted"|"not_accepted"|"unknown";
const retryMinutes=[0,2,5,10];
const plain=(s:string)=>s.normalize("NFKD").replace(/\p{M}/gu,"").replace(/[\u2018\u2019]/g,"'").replace(/[\u201c\u201d]/g,'"').replace(/[\u2013\u2014]/g,"-").replace(/\u00d7/g,"x").replace(/\u00b7/g,"-").replace(/\s+/g," ").trim();
const ascii=(s:string)=>/^[\x20-\x7e]+$/.test(s)&&!s.includes("`");
function shortPickup(start:number,end:number){
  const day=(t:number)=>new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",weekday:"short",month:"short",day:"numeric"}).format(t).replace(/,/g,"");
  const time=(t:number)=>plain(new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",hour:"numeric",minute:"2-digit"}).format(t)).replace(/:00(?= )/,"");
  const a=time(start),b=time(end);
  return day(start)===day(end)?day(start)+", "+(a.slice(-2)===b.slice(-2)?a.slice(0,-3):a)+"-"+b+" CT":day(start)+", "+a+" - "+day(end)+", "+b+" CT";
}
type Sheet={title:string;window:string;version:string;restaurant:string;printedAt:number;unconfirmed:number;rows:{code:string;units:number}[]};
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
  const attempts=new Map<string,Attempt>();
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
  function currentNotice(o:Order,event:Notice,now:number){
    const current=kind(o,now);
    return event==="change"?current==="pass"&&changed.has(o.id):current===event;
  }
  function settle(job:Attempt,event:Notice,email:boolean,failed:boolean){
    job.done=!failed||email;
    job.email=failed&&(event!=="pass"||job.count===4);
  }
  function nextAt(job:Attempt,now:number){
    return job.done||job.unknown?undefined:job.email?now:Math.max(now,job.first+retryMinutes[job.count]*60000);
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
    // Unknown means the provider might already have accepted this attempt.
    // Block every repeat (even STOP/elapsed retries) until its specific status is checked.
    orderMessage(a:Actor,ref:string,event:Notice,now:number,outcome:"failed"|"delivered"|"unknown"){
      const o=founder(a)?find(ref):undefined;
      if(!o||!Number.isSafeInteger(now)||!["failed","delivered","unknown"].includes(outcome)||!currentNotice(o,event,now))return;
      const key=o.id+":"+event;
      const job:Attempt=attempts.get(key)??{first:now,last:now,count:0,email:false,done:false};
      if(job.done||job.unknown||now<job.last)return;
      if(event==="pass"&&!/^\d{4}$/.test(o.pickupCode??""))return;
      const subject={pass:"Your pickup pass",refund:"Refund confirmed",
        cancelled:"Drop cancelled",change:"Order update"}[event];
      const detail={
        pass:"You're set! Code "+o.pickupCode+". "+o.units+" x "+offer.name+" from "+offer.seller+". Pickup "+shortPickup(slot.start,slot.end)+", "+offer.address+".",
        refund:"Your refund is confirmed. This pass can no longer be used.",
        cancelled:"This Drop was cancelled. Please do not travel to the restaurant. Refund confirmation is separate.",
        change:"The restaurant reported a count issue with your order. Contact HelloDrop before pickup."
      }[event];
      const link=event==="pass"?"https://"+host+"/saved-pass#"+passToken(signing,host,run.version,o):undefined;
      const message="HelloDrop test: "+(link?detail+" Show your code or open your pass (keep it private): "+link:"Order "+ref+". "+detail);
      // A dish or address that plain text cannot carry goes by email, unchanged.
      const unsupported=!ascii(plain(message));
      const email=job.email||stopped.has(o.phone)||unsupported;
      const due=job.first+retryMinutes[job.count]*60000;
      if(!email&&now<due)return;
      const body=email?message:plain(message);
      const recipient=email?box.get(o.id):o.phone;
      const failed=!recipient||outcome==="failed";
      job.last=now;
      if(!email)job.count++;
      if(recipient&&outcome==="unknown"){
        job.unknown={id:randomBytes(16).toString("hex"),email};
      }else settle(job,event,email,failed);
      attempts.set(key,job);
      return {sending:false as const,channel:email?"email":"sms",to:recipient,
        previewLogo:email?artwork.src:bubble.src,
        subject:email?"HelloDrop test - "+subject:undefined,body:recipient?body:undefined,
        needsHelp:email&&(failed||unsupported),nextAt:nextAt(job,now),statusCheck:job.unknown?.id};
    },
    // Offline provider lookup result, bound to the exact ambiguous attempt.
    // A timeout or unresolved lookup is NOT evidence that it was never accepted.
    // No send preview is produced by reconciliation; fresh attempts use orderMessage.
    reconcileOrderMessage(a:Actor,ref:string,event:Notice,attemptId:string,now:number,status:ProviderStatus){
      const o=founder(a)?find(ref):undefined;
      if(!o||!Number.isSafeInteger(now)||!["accepted","not_accepted","unknown"].includes(status))return;
      const job=attempts.get(o.id+":"+event);
      if(!job?.unknown||job.unknown.id!==attemptId||now<job.last)return;
      job.last=now;
      if(!currentNotice(o,event,now)){job.unknown=undefined;job.done=true;return {state:"obsolete" as const,needsHelp:false,nextAt:undefined};}
      if(status==="unknown")return {state:"unknown" as const,needsHelp:true,nextAt:undefined};
      const email=job.unknown.email;
      job.unknown=undefined;
      settle(job,event,email,status==="not_accepted");
      return {state:status,needsHelp:email&&status==="not_accepted",nextAt:nextAt(job,now)};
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
      if(job.kind==="pass"&&!/^\d{4}$/.test(o.pickupCode??""))return;
      const ref=reference(o),what=o.units+" × "+offer.name+" at "+offer.seller;
      const subject=job.kind==="refund"?"Refund confirmed":job.kind==="cancelled"?"Drop cancelled":"Your HelloDrop pickup pass";
      const body=job.kind==="refund"?"Your refund has been confirmed. This pass can no longer be used.":
        job.kind==="cancelled"?"This Drop was cancelled. Please do not travel to the restaurant. We’ll confirm your refund separately.":
        "Code "+o.pickupCode+". Pickup "+window+" at "+offer.address+". Show your code or open your pass. Keep it private.";
      job.state=result;job.attempts++;
      return {to:box.get(o.id),subject,previewLogo:artwork.src,body:"Order "+ref+" · "+what+"\n"+body,
        ...(job.kind==="pass"?{link:"https://"+host+"/saved-pass#"+passToken(signing,host,run.version,o)}:{}),
        needsHelp:result==="failed"};
    },
    print(a:Actor,now:number):Sheet|undefined{
      if(!staff(a)||!Number.isFinite(now)||now<cutoff||now>=slot.end||run.cancelled)return;
      // One unfinished checkout must not hide every paid order. Count it instead.
      const unconfirmed=run.orders.filter(o=>!o.paid&&(o.expires>now||!!o.stripe&&!o.stripe.failed)).length;
      const codes=new Map<string,string>();
      const rows=[];
      for(const o of run.orders){
        if(kind(o,now)!=="pass")continue;
        if(!o.pickupCode||!/^\d{4}$/.test(o.pickupCode)||codes.has(o.pickupCode))return;
        codes.set(o.pickupCode,o.id);rows.push({code:o.pickupCode,units:o.units});
      }
      const sheet=Object.freeze({version:run.version,restaurant,printedAt:now,unconfirmed,rows,title:offer.seller+" · "+offer.name,window});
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
    ...(sheet.unconfirmed?[sheet.unconfirmed+" checkout"+(sheet.unconfirmed===1?" was":"s were")+" not confirmed as paid at printing, so not listed. Contact HelloDrop before handing over a code that is not here."]:[]),
    "Check the code, mark one collection and enter its time. Reconcile when online.",
    "Pickup code    Quantity    Collected    Time (CT)",
    ...sheet.rows.map(row=>row.code+"           "+row.units+"           [ ]          __:__")].join("\n");
}
