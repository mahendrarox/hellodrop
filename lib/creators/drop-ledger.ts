// Step 5 offline rehearsal. No routes, storage, network calls or transfers.
// One instance represents a serialized, trusted server ledger across Drops.
// The caller supplies approved revisions, verified payment records, verified
// identity keys (never typed numbers), staff pickup and statement evidence.
// A durable adapter must lock claim, visit and customer together before use.
import {randomUUID} from "node:crypto";
import {handle} from "./links";
import {closeTime,decimal,readyOffer,type Draft} from "../drops/setup";
import {previewMoney,settlementTerms} from "../drops/money-preview";
import {calculateDrop,providerDifference,quote,type Order,type Pay} from "../money/calculator";
import type {HeldClaim} from "../commerce/test-checkout-candidate";

type Creator={id:string;handle:string;identity:string};
type Override={founder:string;note:string;budget:number};
type Promotion={version:string;draft:Draft;creators:readonly Creator[];override?:Override};
type Visit={id:string;creator:Creator;at:number;reserved?:string};
type Hold={id:string;version:string;visitor:string;units:number;at:number};
type Payment={intent:string;total:number;stripe:number;identity?:string};
type AttributionReview={intent:string;actor:string;at:number;evidence:string}&(
  {action:"clear";identity:string}|{action:"void"});
type Claim={hold:Hold;checkout:HeldClaim;visit?:Visit;released?:boolean;
  payment?:Payment;kind?:"new"|"returning";voidReason?:"duplicate"|"self"|"suspended"|"review_void";
  outcome?:"pickedUp"|"noShow"|"restaurantRefund"|"customerCancelled";cancelledAt?:number};
type Statement={payments:number;refunds:number;tax:number;stripe:number;restaurant:number;influencer:number;helloDrop:number;dispute:number};
type CreatorPayment={creator:string;cents:number};
type RefundReceipt={intent:string;total:number;reference:string};
type Evidence=Statement & {creatorPayments:readonly CreatorPayment[];refundReceipts?:readonly RefundReceipt[]};
type RecordOfPayment={version:string;reference:string;actor:string;at:number;statement:Evidence};
const day=86400000;
function requireValue(ok:unknown,message:string):asserts ok{
  if(!ok)throw Error(message);
}
const nonempty=(s:string)=>typeof s==="string"&&!!s.trim();
function rate(d:Draft,kind:"new"|"returning"):Pay|undefined{
  const mode=kind==="new"?d.newPay:d.returningPay;
  if(mode==="none")return;
  const value=decimal(kind==="new"?d.newRate:d.returningRate,mode==="fixed"?99999:100);
  requireValue(value!==null,"Invalid rate");
  return mode==="fixed"?{fixed:value}:{percent:value};
}
const encodeRate=(pay?:Pay)=>!pay?"none":"fixed" in pay?"cents:"+pay.fixed:"bps:"+pay.percent;
export function contributionWarning(d:Draft){
  requireValue(readyOffer(d),"Incomplete approval terms");
  const fresh=previewMoney(d,"new")!,repeat=previewMoney(d,"returning")!;
  const worst=Math.min(fresh.one.helloDrop,repeat.one.helloDrop,fresh.batch.helloDrop,repeat.batch.helloDrop);
  return {newClaim:fresh.one.helloDrop,returningClaim:repeat.one.helloDrop,
    lossBudget:Math.max(0,-worst),warning:worst<0?"Projected HelloDrop loss. Record a founder override before publishing.":null};
}

export function rehearsalLedger(previousCustomers:readonly string[]=[]){
  const customers=new Set(previousCustomers);
  const drops=new Map<string,Promotion>();
  const links=new Map<string,{version:string;creator:Creator}>();
  const visits=new Map<string,Visit>();
  const claims=new Map<string,Claim>();
  const intents=new Set<string>(),suspended=new Set<string>();
  const winners=new Set<string>();
  const reviews=new Map<string,AttributionReview>();
  const records=new Map<string,RecordOfPayment>();
  const key=(a:string,b:string)=>JSON.stringify([a,b]);
  function drop(version:string){
    const d=drops.get(version);
    requireValue(d,"Unknown publication");
    return d;
  }
  function mutable(id:string){
    const c=claims.get(id);
    requireValue(c&&!c.released&&!records.has(c.hold.version),"Unavailable or settled claim");
    return c;
  }
  function register(approved:Promotion){
    const p=structuredClone(approved);
    const {version,draft,creators,override}=p;
    requireValue(/^[a-z0-9-]+:[1-9][0-9]*$/.test(version)&&!drops.has(version),"Invalid or duplicate revision");
    const {lossBudget,warning}=contributionWarning(draft);
    if(warning)requireValue(override&&nonempty(override.founder)&&nonempty(override.note)&&
      Number.isSafeInteger(override.budget)&&override.budget>=lossBudget,warning);
    const paths=creators.map(c=>"/@"+handle(c.handle)+"/drop-"+version.replace(":","-"));
    requireValue(new Set(paths).size===paths.length&&new Set(creators.map(c=>c.id)).size===creators.length&&
      creators.every(c=>nonempty(c.id)&&nonempty(c.identity)),"Invalid or duplicate influencer");
    drops.set(version,p);
    paths.forEach((path,i)=>links.set(path,{version,creator:creators[i]}));
    return paths;
  }
  function arrive(path:string,visitor:string,at:number){
    const link=links.get(path);
    if(!link||!nonempty(visitor)||suspended.has(link.creator.id)||!Number.isSafeInteger(at)||at<0)return;
    const scope=key(link.version,visitor);
    if((visits.get(scope)?.at??-1)>at)return;
    const visit={id:randomUUID(),creator:link.creator,at};
    visits.set(scope,visit);
    return visit.id;
  }
  // Observe an accepted inventory hold. Never infer price or creator from a form.
  function reserve(h:Hold){
    const {version,visitor,id,units,at}=h;
    const d=drop(version).draft;
    requireValue(!records.has(version)&&nonempty(id)&&nonempty(visitor)&&Number.isSafeInteger(at)&&at>=0&&
      Number.isInteger(units)&&units>0&&units<=Number(d.limit),"Invalid hold");
    const existing=claims.get(id);
    if(existing){
      const original=existing.hold;
      requireValue(!existing.released&&original.version===version&&original.visitor===visitor&&original.units===units,"Hold mismatch");
      return structuredClone(existing.checkout);
    }
    const latest=visits.get(key(version,visitor));
    const visit=latest&&!latest.reserved&&!suspended.has(latest.creator.id)&&at>=latest.at&&at-latest.at<day?latest:undefined;
    const terms=settlementTerms(d);
    const checkout:HeldClaim={id,name:units+" × "+d.name,units:1,
      unitCents:quote(terms.price,units,terms.tax).total,createdAt:new Date(at).toISOString(),
      expiresAt:new Date(at+300000).toISOString(),sessionId:null,url:null,
      referral:visit?{visit_id:visit.id,attributed_creator_id:visit.creator.id,attribution_source:version,
        fee_new:encodeRate(rate(d,"new")),fee_repeat:encodeRate(rate(d,"returning"))}:undefined};
    if(visit)visit.reserved=id;
    claims.set(id,{hold:{...h},checkout,visit});
    return structuredClone(checkout);
  }
  function terminalUnpaid(id:string){
    const c=mutable(id);
    requireValue(!c.payment,"Payment already accepted");
    c.released=true;
    if(c.visit?.reserved===id)delete c.visit.reserved;
  }
  // The provider event is already verified. Retrying it must not reclassify a customer.
  function accept(id:string,p:Payment){
    const c=claims.get(id);
    requireValue(c,"Unknown claim");
    requireValue(nonempty(p.intent)&&p.total===c.checkout.unitCents&&Number.isSafeInteger(p.stripe)&&p.stripe>=0,
      "Payment mismatch");
    if(c.payment){
      const old=c.payment;
      requireValue(old.intent===p.intent&&old.total===p.total&&old.stripe===p.stripe&&old.identity===p.identity,"Conflicting payment");
      return;
    }
    requireValue(c.released||!records.has(c.hold.version),"Settled claim");
    requireValue(!intents.has(p.intent),"Duplicate payment");
    requireValue(p.identity===undefined||typeof p.identity==="string","Invalid identity");
    intents.add(p.intent);
    c.payment={...p};
    // A released hold can receive late funds even after settlement. It stays
    // released and cannot consume a visit, create a customer or earn anything.
    if(c.released)return;
    if(!p.identity?.trim())return; // Unverified attribution remains held for review.
    classify(c,p.identity);
  }
  function classify(c:Claim,identity:string){
    c.kind=customers.has(identity)?"returning":"new";
    customers.add(identity);
    if(!c.visit)return;
    const owner=key(c.hold.version,identity);
    if(c.visit.creator.identity===identity)c.voidReason="self";
    else if(suspended.has(c.visit.creator.id))c.voidReason="suspended";
    else if(winners.has(owner))c.voidReason="duplicate";
    else winners.add(owner);
  }
  // Trusted offline operator input, never a checkout field. Keep the original
  // payment immutable so exact retries cannot change or reopen the decision.
  function reviewAttribution(id:string,decision:AttributionReview){
    const c=mutable(id);
    requireValue(c.visit&&c.payment&&!c.kind&&!c.voidReason&&!reviews.has(id)&&
      (!c.outcome||c.outcome==="pickedUp"),"No pending attribution");
    requireValue(decision.intent===c.payment.intent,"Wrong payment intent");
    requireValue(nonempty(decision.actor)&&nonempty(decision.evidence)&&Number.isSafeInteger(decision.at)&&
      decision.at>=c.hold.at,"Missing review evidence");
    const audit=structuredClone(decision);
    if(audit.action==="void")c.voidReason="review_void";
    else{
      requireValue(audit.action==="clear"&&nonempty(audit.identity)&&audit.identity.trim()===audit.identity,
        "Verified identity required");
      // Never displace an existing winner or grant a second new-customer bonus.
      classify(c,audit.identity);
    }
    reviews.set(id,audit);
    return structuredClone(audit);
  }
  function reviewRecord(id:string){return structuredClone(reviews.get(id));}
  function finish(id:string,outcome:NonNullable<Claim["outcome"]>,at?:number){
    const c=mutable(id);
    requireValue(c.payment&&["pickedUp","noShow","restaurantRefund","customerCancelled"].includes(outcome)&&
      (!c.outcome||c.outcome===outcome||(outcome==="restaurantRefund"&&c.outcome!=="customerCancelled")),"Invalid outcome");
    if(outcome==="customerCancelled"){
      const close=closeTime(drop(c.hold.version).draft);
      requireValue(close!==null&&at!==undefined&&Number.isSafeInteger(at)&&at>=c.hold.at&&at<close&&
        (c.cancelledAt===undefined||c.cancelledAt===at),"Invalid cancellation time");
      c.cancelledAt=at;
    }
    c.outcome=outcome;
  }
  function suspend(creator:string){
    suspended.add(creator);
    for(const c of claims.values()){
      if(c.visit?.creator.id===creator&&!records.has(c.hold.version))c.voidReason="suspended";
    }
  }
  function statement(version:string){
    const {draft:d}=drop(version);
    const terms=settlementTerms(d),orders:Order[]=[];
    const earnings=[];
    const requiredRefunds=[];
    for(const [id,c] of claims){
      if(c.hold.version!==version)continue;
      if(c.released){
        if(c.payment){
          const {intent,total,stripe}=c.payment;
          requiredRefunds.push({id,intent,total,reason:"latePayment"});
          orders.push({id,units:c.hold.units,outcome:"latePayment",actualStripeFee:stripe});
        }
        continue;
      }
      requireValue(c.payment&&c.outcome,"Resolve payments and pickup outcomes first");
      const outcome=c.outcome;
      const reason=outcome!=="pickedUp"?outcome:c.voidReason;
      let influencer:Pay|undefined;
      if(c.visit&&!reason){
        requireValue(c.kind,"Review unverified attribution");
        influencer=rate(d,c.kind);
      }
      // Both cancellations reverse food and tax. Only a restaurant refund
      // may charge processing to the restaurant under its approved terms.
      if(outcome==="customerCancelled"||outcome==="restaurantRefund"){
        requiredRefunds.push({id,intent:c.payment.intent,total:c.payment.total,reason:outcome,at:c.cancelledAt});
      }
      const order:Order={id,units:c.hold.units,outcome:outcome==="customerCancelled"?"restaurantRefund":outcome,
        influencer,actualStripeFee:c.payment.stripe,restaurantPaysStripe:outcome==="restaurantRefund"&&d.refundStripe==="restaurant"};
      orders.push(order);
      if(c.visit)earnings.push({id,creator:c.visit.creator.id,kind:c.kind,reason,
        cents:calculateDrop(terms,[order],{remitter:d.remitter}).influencer});
    }
    const totals=calculateDrop(terms,orders,{remitter:d.remitter});
    const {payments,refunds,tax,restaurant,influencer,helloDrop,stripe,dispute,difference}=totals;
    const payable=new Map<string,number>();
    for(const row of earnings)if(row.cents>0)payable.set(row.creator,(payable.get(row.creator)??0)+row.cents);
    const creatorPayments=Array.from(payable,([creator,cents])=>({creator,cents}));
    return {expected:{payments,refunds,tax,restaurant,influencer,helloDrop,stripe,dispute},creatorPayments,earnings,difference,requiredRefunds,
      restaurantTransfer:totals.transfer+totals.taxTransfer};
  }
  function reconcile(version:string,observed:Evidence){
    const {expected,creatorPayments,earnings,difference,requiredRefunds}=statement(version);
    const provider=providerDifference(expected,observed);
    const mismatches=(Object.keys(expected) as (keyof Statement)[]).filter(k=>observed[k]!==expected[k]);
    // An aggregate can balance while the wrong recipient gets paid.
    // Require one independent line for each eligible payee, in any order.
    const remaining=new Map(creatorPayments.map(row=>[row.creator,row.cents]));
    const payeesMatch=Array.isArray(observed.creatorPayments)&&observed.creatorPayments.every(row=>
      row&&remaining.get(row.creator)===row.cents&&remaining.delete(row.creator))&&remaining.size===0;
    // Expected refunds are obligations. Matching totals alone cannot prove
    // a late receipt or a cancelled order was refunded to the right intent.
    const due=new Map(requiredRefunds.map(row=>[row.intent,row.total]));
    const refs=new Set<string>(),receipts=observed.refundReceipts??[];
    const refundsMatch=Array.isArray(receipts)&&receipts.every(row=>{
      if(!row||!nonempty(row.reference)||refs.has(row.reference.trim())||
        due.get(row.intent)!==row.total||!due.delete(row.intent))return false;
      refs.add(row.reference.trim());
      return true;
    })&&due.size===0;
    return {mismatches,payeesMatch,refundsMatch,difference,balanced:refundsMatch&&payeesMatch&&provider.balanced&&difference===0&&mismatches.length===0&&
      expected.influencer===earnings.reduce((n,e)=>n+e.cents,0)&&expected.payments>0};
  }
  // Offline audit receipt only. Does not send a payment.
  function markPaid(version:string,observed:Evidence,reference:string,actor:string,at:number){
    requireValue(nonempty(reference)&&nonempty(actor)&&Number.isSafeInteger(at)&&at>0,"Missing transfer evidence");
    reference=reference.trim();
    requireValue(reconcile(version,observed).balanced,"Statement mismatch");
    const existing=records.get(version);
    if(existing){
      requireValue(existing.reference===reference&&existing.actor===actor&&existing.statement.payments===observed.payments,"Already recorded");
      return structuredClone(existing);
    }
    requireValue(![...records.values()].some(r=>r.reference===reference),"Reference already recorded");
    const receipt={version,reference,actor,at,statement:structuredClone(observed)};
    records.set(version,receipt);
    return structuredClone(receipt);
  }
  function paymentRecord(version:string){return structuredClone(records.get(version));}
  return {register,arrive,reserve,terminalUnpaid,accept,reviewAttribution,reviewRecord,finish,suspend,statement,reconcile,markPaid,paymentRecord};
}
