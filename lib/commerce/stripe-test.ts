// Offline/test-mode integration candidate. Not imported by any route.
// DealsPro app/api/checkout/route.ts and app/api/webhook/stripe/route.ts
// supply the hosted checkout and raw signed-event pattern. This implementation
// deliberately replaces the old post-payment inventory check.
import { createHmac, timingSafeEqual } from "node:crypto";
import { assertStripeKeyMode, type EnvLike } from "../env/guards";
import type { Binding, CheckoutClaim, Resolution } from "./checkout-store";

const API="https://api.stripe.com/v1";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Dict=Record<string,unknown>;
function obj(x:unknown):Dict {
  if(!x || typeof x!=="object" || Array.isArray(x))throw new Error("Invalid Stripe object");
  return x as Dict;
}
function ref(x:unknown,prefix:string):string{
  if(typeof x!=="string"||!x.startsWith(prefix)||! /^[A-Za-z0-9_]+$/.test(x))throw new Error("Invalid Stripe reference");
  return x;
}
function id(x:unknown):string{
  if(typeof x!=="string"||!UUID.test(x))throw new Error("Invalid claim metadata");
  return x;
}
export type Session={binding:Binding;status:"open"|"complete"|"expired";paymentStatus:"paid"|"unpaid";url:string|null;paymentId:string|null;paymentIntentStatus:string|null};

export function decodeSession(raw:unknown):Session {
  const s=obj(raw), m=obj(s.metadata);
  if(s.object!=="checkout.session"||s.livemode!==false||s.mode!=="payment"||s.currency!=="usd"||
    !Number.isSafeInteger(s.amount_total)||Number(s.amount_total)<=0||
    !["open","complete","expired"].includes(String(s.status))||!["paid","unpaid"].includes(String(s.payment_status)))
    throw new Error("Unexpected Stripe checkout session");
  const pi=s.payment_intent===null?null:typeof s.payment_intent==="string"?{id:s.payment_intent}:obj(s.payment_intent);
  let url:string|null=null;
  if(s.url!==null && s.url!==undefined){
    if(typeof s.url!=="string")throw new Error("Invalid checkout URL");
    const u=new URL(s.url);
    if(u.origin!=="https://checkout.stripe.com"||u.username||u.password)throw new Error("Invalid checkout URL");
    url=s.url;
  }
  const claimId=id(m.hellodrop_claim_id);
  if(s.client_reference_id!==claimId)throw new Error("Provider client reference mismatch");
  return {binding:{claimId,runId:id(m.hellodrop_run_id),offerVersion:id(m.hellodrop_offer_version),
    sessionId:ref(s.id,"cs_test_"),amount:Number(s.amount_total)},
    status:s.status as Session["status"],paymentStatus:s.payment_status as Session["paymentStatus"],
    url,paymentId:pi===null?null:ref(pi.id,"pi_"),paymentIntentStatus:pi && typeof pi.status==="string"?pi.status:null};
}
type Event={type:string;created:number;data:{object:unknown}};
function decodeEvent(raw:unknown):Event{
  const e=obj(raw);
  if(e.object!=="event"||e.livemode!==false||typeof e.type!=="string"||!Number.isSafeInteger(e.created)||Number(e.created)<=0)
    throw new Error("Unexpected Stripe event");
  ref(e.id,"evt_");
  return {type:e.type,created:Number(e.created),data:{object:obj(e.data).object}};
}
export function verifyStripeEvent(raw:Buffer,signature:string,secret:string,now=Date.now()):Event{
  // Exact raw bytes, bounded time skew (Stripe retries sign anew), any valid v1
  // during secret rotation header format. Never accept a parsed/re-encoded body.
  if(!secret.startsWith("whsec_")||raw.length>1024*1024||signature.length>4096)
    throw new Error("Invalid webhook envelope");
  const fields=signature.split(",").map(x=>x.split("="));
  const timestamps=fields.filter(x=>x[0]==="t");
  if(timestamps.length!==1||!/^\d+$/.test(timestamps[0][1]??""))throw new Error("Invalid timestamp");
  const ts=Number(timestamps[0][1]);
  if(!Number.isSafeInteger(ts)||Math.abs(now-ts*1000)>300_000)throw new Error("Stale Stripe signature");
  const expected=createHmac("sha256",secret).update(timestamps[0][1]+".").update(raw).digest();
  const valid=fields.some(([k,v])=>k==="v1"&&/^[a-f0-9]{64}$/i.test(v??"")&&timingSafeEqual(expected,Buffer.from(v,"hex")));
  if(!valid)throw new Error("Invalid Stripe signature");
  return decodeEvent(JSON.parse(raw.toString("utf8")));
}
export function paymentEvent(e:Event):Resolution|null{
  if(e.type!=="checkout.session.completed"&&e.type!=="checkout.session.expired")return null;
  const s=decodeSession(e.data.object);
  if(e.type==="checkout.session.completed"){
    if(s.status!=="complete"||s.paymentStatus!=="paid"||!s.paymentId)throw new Error("Checkout completion not paid");
    return {...s.binding,outcome:"paid",paymentId:s.paymentId,completedAt:new Date(e.created*1000)};
  }
  // Expiry notices are hints: current session AND expanded PI must be checked.
  return null;
}
export interface TestStripe {
  create(c:CheckoutClaim):Promise<Session>;
  retrieve(id:string):Promise<Session>;
  expire(id:string):Promise<void>;
  completion(s:Session,created:Date|string):Promise<Resolution|null>;
}
export function createTestStripe(env:EnvLike,transport:typeof fetch=fetch):TestStripe {
  if(assertStripeKeyMode(env)!=="staging"||env.HELLODROP_ENABLE_TEST_CHECKOUT!=="true")
    throw new Error("Test checkout adapter disabled");
  const key=env.STRIPE_SECRET_KEY!;
  const origin=new URL(env.HELLODROP_CHECKOUT_ORIGIN??"");
  if(origin.protocol!=="https:"||origin.pathname!=="/"||origin.search||origin.hash||origin.username||origin.password)
    throw new Error("Invalid configured checkout origin");
  async function call(path:string,params?:URLSearchParams,idem?:string):Promise<unknown>{
    const headers:Record<string,string>={Authorization:"Bearer "+key};
    if(params)headers["Content-Type"]="application/x-www-form-urlencoded";
    if(idem)headers["Idempotency-Key"]=idem;
    const response=await transport(API+path,{method:params?"POST":"GET",headers,body:params,redirect:"error",cache:"no-store",
      signal:AbortSignal.timeout(15_000)});
    // Never log provider response bodies, metadata, phone, redirect URL or keys.
    if(!response.ok)throw new Error("Stripe request failed ("+response.status+")");
    return response.json();
  }
  return {
    async create(c){
      const fields=new URLSearchParams({
        mode:"payment","payment_method_types[0]":"card",
        client_reference_id:c.id,
        "line_items[0][price_data][currency]":"usd",
        "line_items[0][price_data][unit_amount]":String(c.unit_amount_cents),
        "line_items[0][price_data][product_data][name]":c.title,
        "line_items[0][quantity]":String(c.units),
        "metadata[hellodrop_claim_id]":c.id,"metadata[hellodrop_run_id]":c.run_id,"metadata[hellodrop_offer_version]":c.offer_version,
        success_url:origin.origin+"/checkout/result",
        cancel_url:origin.origin+"/checkout/cancel"
      });
      if(c.attributed_creator_id&&c.visit_id&&c.attribution_source){
        fields.set("metadata[hellodrop_creator_id]",id(c.attributed_creator_id));
        fields.set("metadata[hellodrop_visit_id]",id(c.visit_id));
        fields.set("metadata[hellodrop_attribution_source]",c.attribution_source);
      }
      // Never import attribution from provider callbacks. The locked local
      // claim is authoritative, including after a missing create response.
      // Hold duration is 5 minutes, whereas Stripe expires_at is >=30 min.
      // The reconciliation worker explicitly expires the session; a local
      // timer is NEVER evidence of release. Keep every retry parameter stable.
      return decodeSession(await call("/checkout/sessions",fields,c.id));
    },
    async retrieve(sessionId){
      return decodeSession(await call("/checkout/sessions/"+ref(sessionId,"cs_test_")+"?expand%5B%5D=payment_intent"));
    },
    async expire(sessionId){await call("/checkout/sessions/"+ref(sessionId,"cs_test_")+"/expire",new URLSearchParams());},
    async completion(s,created) {
      // A retrieved session lacks completed_at. Recover the actual Stripe
      // completion event; never substitute the webhook arrival or current time.
      if(s.status!=="complete"||s.paymentStatus!=="paid"||!s.paymentId)return null;
      let cursor:string|undefined;
      for(let page=0;page<10;page++){
        const p=new URLSearchParams({type:"checkout.session.completed","created[gte]":String(Math.floor(new Date(created).getTime()/1000)),limit:"100"});
        if(cursor)p.set("starting_after",cursor);
        const list=obj(await call("/events?"+p));
        if(!Array.isArray(list.data)||typeof list.has_more!=="boolean")throw new Error("Invalid Stripe event list");
        for(const raw of list.data){
          const e=decodeEvent(raw), o=obj(e.data.object);
          if(o.id!==s.binding.sessionId)continue;
          const result=paymentEvent(e);
          if(result?.outcome==="paid"&&result.paymentId===s.paymentId)return result;
          throw new Error("Conflicting Stripe completion evidence");
        }
        if(!list.has_more)return null;
        const last=list.data.at(-1);if(!last)throw new Error("Invalid Stripe event pagination");
        cursor=ref(obj(last).id,"evt_");
      }
      return null; // escalation / reconciliation; no guessed timestamp
    }
  };
}

export function normalizeUSPhone(raw:string):string{
  if(typeof raw!=="string"||raw.length>40||!/^[+0-9().\s-]+$/.test(raw))throw new Error("Invalid US phone");
  let digits=raw.replace(/\D/g,"");
  if(digits.length===10)digits="1"+digits;
  if(!/^1[2-9]\d{2}[2-9]\d{6}$/.test(digits))throw new Error("Invalid US phone");
  return "+"+digits;
}
