import {paymentLine} from "../money/payment-line";
import {quote,type Tax} from "../money/calculator";
import {stagingEnabled} from "../env/staging-switch";
import {enabled} from "./verify";
import {stripeTestProvider,type HeldClaim} from "../commerce/test-checkout-candidate";
import {verifyCheckoutSignal,testPaymentHistory,type CheckoutSignal} from "../commerce/payment-pass-candidate";
import {assertStripeKeyMode,type EnvLike} from "../env/guards";
import {pickupEnd,acceptPayment,needsRefundReview,type Batch,type Order,type Store} from "./run";


const origin="https://staging-site.hellodrop.ai";
export function ready(env:EnvLike){
  try{return stagingEnabled(env)&&env.HD_STRIPE_TEST==="1"&&env.HELLODROP_ENV==="staging"&&env.LIVE_PAYMENTS==="off"&&
    (env.HELLODROP_ALLOW_SMS==="false"||enabled(env))&&env.HD_PILOT==="1"&&
    /^whsec_[A-Za-z0-9_]{16,}$/.test(env.HD_TEST_WEBHOOK??"")&&assertStripeKeyMode(env)==="staging";
  }catch{return false;}
}
type FrozenMenu={name:string;price:number;tax:Tax;limit:number;version:string};
function amount(o:Order,menu?:FrozenMenu){
  if(!menu)return o.units*3200;
  if(o.visit||o.units>menu.limit)throw Error("Unsupported rehearsal order");
  return quote(menu.price,o.units,menu.tax).total;
}
function claim(o:Order,menu?:FrozenMenu):HeldClaim{
  // Order-level tax can split unevenly across units. A single line for
  // the full named bundle keeps the exact cent total and visible quantity.
  const line=menu?{name:o.units+" × "+menu.name,unitCents:amount(o,menu),units:1,
    paymentLine:paymentLine(o.units,menu.price,menu.tax.mode,quote(menu.price,o.units,menu.tax))}:
    {name:"Biryani Family Tray",unitCents:3200,units:o.units};
  return {id:o.id,...line,
    createdAt:new Date(o.expires-300000).toISOString(),expiresAt:new Date(o.expires).toISOString(),
    sessionId:o.stripe!.session??null,url:null,
    referral:o.visit?{visit_id:o.visit.id.split(".")[1],attributed_creator_id:o.visit.creator,
      attribution_source:"dfw",fee_new:"150",fee_repeat:"75"}:undefined};
}

// All provider side effects use a stable key. Retry the database transition
// against fresh state after every network call and every competing write.
export function gateway(db:Store,env:EnvLike,request:typeof fetch=fetch,clock=Date.now){
  if(env.HD_STUDIO_STRIPE_RUN!==undefined)throw Error("Wrong test scope");
  return buildGateway(db,env,request,clock);
}

// A Studio checkout must use the pinned version read from private storage.
// The browser supplies no amounts, currency, tax or provider identifiers.
export async function studioTestGateway(db:Store,env:EnvLike,request:typeof fetch,clock=Date.now){
  const {batch}=await db.load();
  const p=batch.practice;
  if(!ready(env)||!p||batch.mode!=="test"||env.HD_STUDIO_STRIPE_RUN!==batch.version||
    env.HD_CUSTOMER_REHEARSAL_V2!==undefined||env.HD_STUDIO_RUN!==undefined||
    env.HELLODROP_ALLOW_SMS!=="false"||env.HD_VERIFY_PILOT!==undefined)throw Error("Wrong test scope");
  return buildGateway(db,env,request,clock,{name:p.name,price:p.price,tax:{...p.tax},limit:p.limit,version:batch.version});
}
function buildGateway(db:Store,env:EnvLike,request:typeof fetch,clock:()=>number,menu?:FrozenMenu){
  if(!ready(env))throw Error("Test account unavailable");
  const provider=stripeTestProvider(env,origin,request,env.HD_CATALOG_TEST==="1"?menu?.version:undefined);
  async function update(id:string,change:(o:Order,b:Batch)=>void){
    for(let n=0;n<12;n++){
      const {batch,revision}=await db.load();
      if(menu?batch.version!==menu.version:!!batch.practice)throw Error("Different order revision");
      const order=batch.orders.find(o=>o.id===id);
      if(!order?.stripe||batch.mode!=="test")return;
      const before=JSON.stringify(batch);
      change(order,batch);
      if(before===JSON.stringify(batch)||await db.save(batch,revision))return;
    }
    throw Error("Retry");
  }
  async function refund(o:Order){
    const intent=o.stripe?.intent;
    if(!intent||!/^pi_[A-Za-z0-9_]+$/.test(intent)||!ready(env)||!o.paid||o.refund||o.used||!o.stripe?.refundDue)throw Error("Refund pending");
    if(o.stripe?.failed)return;
    const prior=o.stripe?.refundId,attempt=o.stripe?.attempt??0;
    if(prior&&!/^re_[a-zA-Z0-9]+$/.test(prior))throw Error("Invalid refund");
    const recover=!prior&&needsRefundReview(o,clock());
    const headers={Authorization:"Bearer "+env.STRIPE_SECRET_KEY,"Stripe-Version":"2025-03-31.basil"};
    const api="https://api.stripe.com/v1/refunds";
    const query=new URLSearchParams({payment_intent:intent,limit:"100","expand[]":"data.payment_intent"});
    const r=prior||recover?await request(api+(prior?"/"+prior:"?"+query),{
      method:"GET",headers,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(9000)
    }):await request(api,{method:"POST",redirect:"error",
      headers:{...headers,"Content-Type":"application/x-www-form-urlencoded",
        "Idempotency-Key":"hd-refund-"+o.id+(attempt?"-"+attempt:"")},
      body:new URLSearchParams({payment_intent:intent,amount:String(amount(o,menu))}),signal:AbortSignal.timeout(9000)});
    if(!r.ok)throw Error("Refund pending");
    const body=await r.json();
    const failed=o.stripe.failedRefunds??[];
    const terminal=(status:string)=>["failed","canceled","cancelled"].includes(status);
    let data=body;
    if(recover){
      const start=o.stripe.refundRequestedAt,now=clock();
      const previous=new Set(failed);
      if(!start||!Number.isSafeInteger(start)||start<o.paid||!Number.isSafeInteger(now)||now<start||
        previous.size!==attempt||body?.object!=="list"||body.has_more!==false||
        !Array.isArray(body.data)||body.data.length!==attempt+1)throw Error("Review refund history");
      data=undefined;
      for(const row of body.data){
        // Stripe exposes livemode on the expanded PaymentIntent. Never
        // infer test mode from the absence of a field on the Refund.
        const pi=row?.payment_intent;
        if(pi?.object!=="payment_intent"||pi.id!==intent||pi.livemode!==false||
          pi.amount!==amount(o,menu)||pi.currency!=="usd"||row.object!=="refund"||
          row.amount!==pi.amount||row.currency!=="usd"||row.livemode!==undefined&&row.livemode!==false||
          !Number.isSafeInteger(row.created)||row.created>Math.floor(now/1000)||
          row.created<Math.floor(o.paid/1000))throw Error("Review refund evidence");
        if(previous.delete(row.id)){
          if(!terminal(row.status))throw Error("Conflicting refund history");
          continue;
        }
        if(data||row.created<Math.floor(start/1000))throw Error("Ambiguous refund history");
        data={...row,payment_intent:pi.id};
      }
      if(previous.size||!data)throw Error("Incomplete refund history");
    }
    if(data?.object!=="refund"||(data.livemode!==undefined&&data.livemode!==false)||
      data.payment_intent!==intent||data.amount!==amount(o,menu)||data.currency!=="usd"||
      prior&&prior!==data.id||typeof data.id!=="string"||!/^re_[a-zA-Z0-9]+$/.test(data.id)||
      failed.includes(data.id)||!terminal(data.status)&&!["succeeded","pending","requires_action"].includes(data.status))
      throw Error("Refund pending");
    await update(o.id,(current,b)=>{
      if(current.stripe?.intent!==intent||!current.stripe.refundDue||current.used||current.refund)return;
      if((current.stripe.attempt??0)!==attempt||current.stripe.failed||current.units!==o.units||
         current.stripe.refundRequestedAt!==o.stripe?.refundRequestedAt||
         current.stripe.refundId&&current.stripe.refundId!==data.id)return;
      current.stripe.refundId=data.id;
      if(terminal(data.status)){
        current.stripe.failed=true;
        b.audit.push({at:clock(),role:"stripe-test",action:"refund-failed",version:b.version,quantity:b.quantity,order:o.id});
        return;
      }
      if(data.status!=="succeeded")return;
      current.refund=clock();current.stripe.refundDue=false;
      b.audit.push({at:clock(),role:"stripe-test",action:"refund-confirmed",version:b.version,quantity:b.quantity,order:o.id});
    });
  }
  async function sync(id:string,visitor?:string):Promise<string|undefined>{
    if(!ready(env))throw Error("Test account unavailable");
    const {batch}=await db.load();
    const o=batch.orders.find(o=>o.id===id);
    if(!o?.stripe||batch.mode!=="test"||o.refund)return;
    if(menu?batch.version!==menu.version:!!batch.practice)throw Error("Different order revision");
    if(menu&&visitor!==undefined&&visitor!==o.buyer)return;
    if(o.stripe.refundDue){await refund(o);return;}
    if(o.paid)return;
    // A lost creation response may be retried only within provider key retention.
    if(!o.stripe.session&&clock()-o.expires>22*3600000)throw Error("Manual reconciliation required");
    const held=claim(o,menu);
    if(!held.sessionId){
      if(menu&&(batch.paused||batch.cancelled||clock()>=o.expires)&&visitor!==undefined)return;
      const session=await provider.create(held);
      await update(id,current=>{
        if(current.stripe!.session&&current.stripe!.session!==session.id)throw Error("Session mismatch");
        current.stripe!.session=session.id;
      });
      held.sessionId=session.id;
    }
    let session=await provider.retrieve(held);
    const latest=(await db.load()).batch;
    const current=latest.orders.find(c=>c.id===id);
    if(!current||current.paid||current.stripe?.session!==session.id)return;
    if(session.status==="open"&&(latest.cancelled||menu&&latest.paused||clock()>=o.expires)){
      await provider.expire(held);
      session=await provider.retrieve(held);
    }
    if(session.status==="complete"&&session.paymentStatus==="paid"){
      // A paid session does not supply the completion time. Consult event
      // history only on a missing notice. Never infer it from a redirect.
      const events=await testPaymentHistory(env,held,session.id,request);
      const first=events[0];
      if(!first||events.some(e=>e.sessionId!==session.id||e.completedAt!==first.completedAt))
        throw Error("Manual reconciliation required");
      await settle(first);
      return;
    }
    if(session.status==="expired"&&session.paymentStatus==="unpaid"){
      await update(id,(c,b)=>{
        if(!c.paid&&c.stripe?.session===session.id)b.orders=b.orders.filter(r=>r.id!==id);
      });
    }else if(session.status==="open"&&session.paymentStatus==="unpaid"&&session.url&&
      !latest.cancelled&&!(menu&&latest.paused)&&clock()<o.expires&&visitor===o.buyer)return session.url;
    // A successful return URL alone never authorizes a pass.
  }
  async function receive(raw:Buffer,signature:string){
    if(!ready(env))throw Error("Test account unavailable");
    const signal=verifyCheckoutSignal(env,env.HD_TEST_WEBHOOK!,raw,signature,clock());
    if(signal)await settle(signal);
  }
  async function settle(e:CheckoutSignal){
    if(!ready(env))throw Error("Test account unavailable");
    const {batch}=await db.load();
    if(menu?batch.version!==menu.version:!!batch.practice)throw Error("Different order revision");
    const matches=batch.orders.filter(c=>c.stripe?.session===e.sessionId);
    const o=matches[0];
    if(matches.length!==1||!o?.stripe||batch.mode!=="test")throw Error("Unmatched payment");
    // validateSession checks both claim references, test mode, the exact
    // session, currency and the frozen order total using our pinned API.
    const session=await provider.retrieve(claim(o,menu));
    const intent=session.intent;
    if(session.status!=="complete"||session.paymentStatus!=="paid"||!intent||!/^pi_[A-Za-z0-9_]+$/.test(intent))
      throw Error("Unconfirmed");
    if(o.paid){
      if(o.stripe.intent!==intent)throw Error("Different payment");
      if(o.stripe.refundDue)await refund(o);
      return;
    }
    const at=e.completedAt;
    if(!Number.isSafeInteger(at)||at>clock())throw Error("Invalid completion time");
    await update(o.id,(current,b)=>{
      if(current.expires!==o.expires||current.units!==o.units||current.buyer!==o.buyer||
        current.stripe!.session!==session.id||current.stripe!.intent&&current.stripe!.intent!==intent||
        b.orders.some(c=>c.id!==o.id&&c.stripe?.intent===intent))throw Error("Duplicate payment");
      if(current.paid)return;
      current.stripe!.intent=intent;current.stripe!.event=e.id;
      // The test provider reports whole seconds. An overlapping deadline
      // second is treated conservatively as a refund, never as a second pass.
      if(b.cancelled||at+1000>o.expires||at+1000<=o.expires-300000||clock()>=pickupEnd(b)){
        current.paid=at;current.stripe!.refundDue=true;current.stripe!.refundRequestedAt=clock();
      }else acceptPayment(b,current,at);
      b.audit.push({at:clock(),role:"stripe-test",action:"payment-confirmed",order:o.id,quantity:b.quantity,version:b.version});
    });
    const saved=(await db.load()).batch.orders.find(c=>c.id===o.id);
    if(!saved?.paid)throw Error("Not recorded");
    if(saved.stripe?.refundDue)await refund(saved);
  }
  return {sync,receive};
}

// Claim up to three checks before network I/O. Oldest first, including
// failures, with a shared cooldown to avoid retries from simultaneous polls.
export async function sweep(store:Store,sync:(id:string)=>Promise<unknown>,customer:boolean,clock=Date.now){
  for(let tries=0;tries<8;tries++){
    const {batch,revision}=await store.load();
    const now=clock();
    if(batch.mode!=="test"||customer&&batch.lastCustomerSweep&&now-batch.lastCustomerSweep<10000)return false;
    const next=batch.orders.filter(o=>o.stripe&&!o.stripe.failed&&!o.refund&&
      (o.stripe.refundDue||!o.paid&&(batch.cancelled||o.expires<=now))&&
      (!o.stripe.checked||now-o.stripe.checked>=30000))
      .sort((a,b)=>(a.stripe!.checked??0)-(b.stripe!.checked??0)).slice(0,3);
    if(!next.length)return false;
    if(customer)batch.lastCustomerSweep=now;
    for(const o of next)o.stripe!.checked=now;
    if(!await store.save(batch,revision))continue;
    await Promise.allSettled(next.map(o=>sync(o.id)));
    return true;
  }
  return false;
}
