// #320: trusted-worker candidate; no deployed webhook, scheduler or sender.
import { createHmac, timingSafeEqual, randomInt, randomUUID } from "node:crypto";
import { assertStripeKeyMode, type EnvLike } from "../env/guards";
import { recoverTestCheckout, type CheckoutStore, type HeldClaim, type TestProvider } from "./test-checkout-candidate";
import type { SqlCandidateConnection } from "./sql-checkout-store-candidate";

type Evidence = {id:string;livemode:false;kind:"paid"|"notice"|"incident";claimId?:string|null;sessionId?:string;
  intentId?:string;amountCents?:number;currency?:string;completedAt?:string;email?:string};
const object=(v:unknown):Record<string,unknown>=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function testOnly(env:EnvLike){if(assertStripeKeyMode(env)!=="staging")throw new Error("Test payment worker is staging-only");}
function normalize(raw:unknown):Evidence {
  const e=object(raw);
  if(typeof e.id!=="string"||!/^evt_[A-Za-z0-9_]+$/.test(e.id)||e.livemode!==false)throw new Error("Not a test event");
  const base={id:e.id,livemode:false as const};
  if(!["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.expired"].includes(String(e.type)))return {...base,kind:"notice"};
  const s=object(object(e.data).object);
  if(s.livemode!==false||s.object!=="checkout.session"||s.mode!=="payment")return {...base,kind:"incident"};
  if(s.payment_status!=="paid")return s.payment_status==="unpaid"?{...base,kind:"notice"}:{...base,kind:"incident"};
  if(e.type==="checkout.session.expired"||s.status!=="complete"||typeof s.id!=="string"||!/^cs_test_[A-Za-z0-9]+$/.test(s.id)
    ||typeof s.payment_intent!=="string"||!/^pi_[A-Za-z0-9_]+$/.test(s.payment_intent)
    ||typeof s.amount_total!=="number"||!Number.isSafeInteger(s.amount_total)||s.amount_total<=0||s.amount_total>2147483647
    ||typeof s.currency!=="string"||!/^([a-z]{3})$/.test(s.currency)
    ||typeof e.created!=="number"||!Number.isSafeInteger(e.created)||e.created<=0||e.created>253402300799)return {...base,kind:"incident"};
  const metadata=object(s.metadata), claimId=metadata.claim_id;
  const email=object(s.customer_details).email;
  // Even a paid session with unmatched metadata creates a refund obligation.
  return {...base,kind:"paid",claimId:typeof claimId==="string"&&uuid.test(claimId)&&s.client_reference_id===claimId?claimId:null,
    sessionId:s.id,intentId:s.payment_intent,amountCents:s.amount_total,currency:s.currency,
    completedAt:new Date(e.created*1000).toISOString(),...(typeof email==="string"&&email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?{email}:{})};
}
function signedEvent(env:EnvLike,secret:string,raw:Buffer,header:string,now:number):unknown {
  testOnly(env);
  if(!secret.startsWith("whsec_")||!raw.length||raw.length>1_000_000||header.length>4096)throw new Error("Invalid webhook input");
  const pairs=header.split(",").map(v=>v.trim().split("="));
  const stamps=pairs.filter(([k])=>k==="t");
  const stamp=stamps[0]?.[1];
  if(stamps.length!==1||!stamp||!/^\d{1,12}$/.test(stamp)||!Number.isFinite(now)||Math.abs(now/1000-Number(stamp))>300)throw new Error("Webhook timestamp outside tolerance");
  const expected=createHmac("sha256",secret).update(stamp+".").update(raw).digest();
  if(!pairs.some(([k,v])=>k==="v1"&&typeof v==="string"&&/^[0-9a-f]{64}$/.test(v)&&timingSafeEqual(expected,Buffer.from(v,"hex"))))throw new Error("Invalid webhook signature");
  return JSON.parse(raw.toString("utf8"));
}
export function verifyTestWebhook(env:EnvLike,secret:string,raw:Buffer,header:string,now=Date.now()):Evidence {
  return normalize(signedEvent(env,secret,raw,header,now));
}

// Stripe preserves the event's original rendering even on a version-pinned
// history read. Only the authenticated envelope supplies the completion time.
// The card gateway must retrieve the session to authorize any payment.
export type CheckoutSignal={id:string;sessionId:string;completedAt:number};
function checkoutSignal(raw:unknown):CheckoutSignal|undefined{
  const e=object(raw);
  if(e.livemode!==false||typeof e.type!=="string"||typeof e.id!=="string"||!/^evt_[A-Za-z0-9_]+$/.test(e.id))
    throw Error("Invalid test event");
  if(e.type!=="checkout.session.completed"&&e.type!=="checkout.session.async_payment_succeeded")return;
  const s=object(object(e.data).object);
  if(s.object!=="checkout.session"||s.livemode===true||typeof s.id!=="string"||!/^cs_test_[A-Za-z0-9]+$/.test(s.id)
    ||typeof e.created!=="number"||!Number.isSafeInteger(e.created)||e.created<=0||e.created>253402300799)
    throw Error("Invalid test completion");
  return {id:e.id,sessionId:s.id,completedAt:e.created*1000};
}
export function verifyCheckoutSignal(env:EnvLike,secret:string,raw:Buffer,header:string,now:number){
  return checkoutSignal(signedEvent(env,secret,raw,header,now));
}

export function paymentCandidate(db:SqlCandidateConnection){
  const one=async(sql:string,args:unknown[]=[]) => (await db.query(sql,args)).rows[0]?.value;
  return {
    async enqueue(e:Evidence){return String(await one("select hd_inventory.enqueue_test_payment($1::jsonb) value",[JSON.stringify(e)]));},
    async process(id:string){return String(await one("select hd_inventory.process_test_payment($1) value",[id]));},
    async drain(){const rows=(await db.query("select hd_inventory.pending_test_payments() value")).rows;
      // Independent transactions: a single crash leaves remaining work durable.
      const failures:string[]=[];
      for(const row of rows)try{await one("select hd_inventory.process_test_payment($1) value",[row.value]);}catch{failures.push(String(row.value));}
      return failures;
    },
    async pass(token:string){return (await one("select hd_inventory.get_test_pass($1) value",[token]))??null;},
    async myPasses(browserHash:string){return (await db.query("select hd_inventory.list_test_passes($1) value",[browserHash])).rows.map(r=>r.value);},
    async reconcile(sessionId:string){return String(await one("select hd_inventory.reconcile_test_payment($1) value",[sessionId]));},
    async observeRefund(eventId:string,intentId:string){return await one("select hd_inventory.observe_test_refund($1,$2) value",[eventId,intentId])===true;},
    async finalCount(runId:string){return await one("select hd_inventory.record_test_final_count($1) value",[runId])===true;},
    async issueChallenge(id:string,phone:string,browserHash:string,proof:string){return await one("select hd_inventory.issue_test_phone_challenge($1,$2,$3,$4) value",[id,phone,browserHash,proof])===true;},
    async verifyChallenge(id:string,browserHash:string,proof:string){return await one("select hd_inventory.verify_test_phone_challenge($1,$2,$3) value",[id,browserHash,proof])===true;},
    async signout(browserHash:string){await one("select hd_inventory.signout_test_passes($1)",[browserHash]);},
    async leaseDelivery(){return (await one("select hd_inventory.lease_test_pass_delivery() value")) as DeliveryAttempt|null;},
    async finishDelivery(attemptId:string,leaseId:string,success:boolean){return await one("select hd_inventory.finish_test_pass_delivery($1,$2,$3) value",[attemptId,leaseId,success])===true;}
  };
}
type PaymentCandidate=ReturnType<typeof paymentCandidate>;
export async function ingestWebhook(env:EnvLike,secret:string,raw:Buffer,signature:string,store:PaymentCandidate,now=Date.now()){
  // The future route may return 2xx only on successful enqueue; no ACK-and-drop.
  return store.enqueue(verifyTestWebhook(env,secret,raw,signature,now));
}

/** Read-only test-provider history. Never infer payment time from browser return,
 * webhook arrival or current session status. Event creation is second-precision
 * evidence of completion, NOT a precise charge timestamp. Ambiguous cases alert.
 */
export async function recoverPaymentEvidence(env:EnvLike,claim:HeldClaim,sessionId:string,store:PaymentCandidate,request:typeof fetch){
  const matches=(await sessionEvents(env,claim,sessionId,request)).map(normalize).filter(e=>e.kind==="paid");
  if(!matches.length)throw Error("No authoritative completion event found");
  matches.sort((a,b)=>a.completedAt!.localeCompare(b.completedAt!));
  for(const e of matches){await store.enqueue(e);await store.process(e.id);}
}

// Authenticated provider lookup only. Keep the untrusted webhook parser private.
export async function testPaymentHistory(env:EnvLike,claim:HeldClaim,sessionId:string,request:typeof fetch){
  const signals=(await sessionEvents(env,claim,sessionId,request)).map(checkoutSignal)
    .filter((e):e is CheckoutSignal=>e!==undefined);
  if(!signals.length)throw Error("No authoritative completion event found");
  return signals;
}
async function sessionEvents(env:EnvLike,claim:HeldClaim,sessionId:string,request:typeof fetch){
  testOnly(env);
  if(!/^cs_test_[A-Za-z0-9]+$/.test(sessionId))throw new Error("Invalid test session");
  const q=new URLSearchParams({"types[0]":"checkout.session.completed","types[1]":"checkout.session.async_payment_succeeded",
    "created[gte]":String(Math.max(0,Math.floor(Date.parse(claim.createdAt)/1000)-1)),limit:"100"});
  const matches:unknown[]=[];
  for(let page=0;page<10;page++){
    testOnly(env);
    const response=await request("https://api.stripe.com/v1/events?"+q,{cache:"no-store",headers:{"Stripe-Version":"2025-03-31.basil",Authorization:"Bearer "+env.STRIPE_SECRET_KEY},signal:AbortSignal.timeout(15000),redirect:"error"});
    if(!response.ok)throw new Error("Test payment history unavailable");
    const body=object(await response.json());
    if(!Array.isArray(body.data)||typeof body.has_more!=="boolean")throw new Error("Invalid test event history");
    for(const value of body.data){
      if(object(object(object(value).data).object).id===sessionId)matches.push(value);
    }
    if(!body.has_more)return matches;
    const last=object(body.data.at(-1)).id;
    if(typeof last!=="string"||!/^evt_[A-Za-z0-9_]+$/.test(last)||q.get("starting_after")===last)throw new Error("Invalid test event cursor");
    q.set("starting_after",last);
  }
  throw new Error("Test payment history requires manual reconciliation");
}

/**
 * One page for a future 15-minute reconciler using the isolated Stripe test
 * account. Caller must persist the returned cursor and repeat until exhausted.
 * No charge, refund or message calls; refund observations become incidents.
 */
export async function reconcileTestPaymentPage(env:EnvLike,store:PaymentCandidate,request:typeof fetch,createdSince:number,cursor?:string){
  testOnly(env);
  if(!Number.isSafeInteger(createdSince)||createdSince<0||(cursor!==undefined&&!/^evt_[A-Za-z0-9_]+$/.test(cursor)))throw new Error("Invalid reconciliation range");
  const q=new URLSearchParams({"types[0]":"checkout.session.completed","types[1]":"checkout.session.async_payment_succeeded",
    "types[2]":"charge.refunded","created[gte]":String(createdSince),limit:"100"});
  if(cursor)q.set("starting_after",cursor);
  const response=await request("https://api.stripe.com/v1/events?"+q,{headers:{"Stripe-Version":"2025-03-31.basil",Authorization:"Bearer "+env.STRIPE_SECRET_KEY},signal:AbortSignal.timeout(15000),redirect:"error"});
  if(!response.ok)throw new Error("Test reconciliation history unavailable");
  const body=object(await response.json());
  if(!Array.isArray(body.data)||typeof body.has_more!=="boolean")throw new Error("Invalid reconciliation history");
  for(const raw of body.data){
    const e=object(raw);
    if(e.livemode!==false)throw new Error("Not a test event");
    if(e.type==="charge.refunded"){
      const charge=object(object(e.data).object);
      if(charge.livemode!==false||typeof e.id!=="string"||typeof charge.payment_intent!=="string")throw new Error("Malformed refund observation");
      await store.observeRefund(e.id,charge.payment_intent);
      continue;
    }
    const evidence=normalize(raw);
    await store.enqueue(evidence);
    const result=await store.process(evidence.id);
    if(evidence.kind==="paid"&&result!=="incident")await store.reconcile(evidence.sessionId!);
  }
  if(!body.has_more)return null;
  const last=object(body.data.at(-1)).id;
  if(typeof last!=="string"||!/^evt_[A-Za-z0-9_]+$/.test(last)||last===cursor)throw new Error("Invalid reconciliation cursor");
  return last;
}

/** Hook for a future 1-minute scheduler. A paid status without timestamp never
 * releases inventory; enqueue a durable incident and retain the hold. */
export async function recoverPaymentClaim(env:EnvLike,claim:HeldClaim,checkout:CheckoutStore,provider:TestProvider,store:PaymentCandidate,request:typeof fetch,now:number){
  testOnly(env);
  const status=await recoverTestCheckout(env,claim,checkout,provider,now);
  if(status!=="paid_pending")return status;
  // A missing reference may have been attached by recoverTestCheckout. The next
  // scheduled read will retrieve the persisted reference, even if the browser is gone.
  if(!claim.sessionId)return status;
  try{await recoverPaymentEvidence(env,claim,claim.sessionId,store,request);}
  catch{const id=await store.enqueue({id:"evt_recovery_"+claim.id.replace(/-/g,""),livemode:false,kind:"incident",claimId:claim.id,sessionId:claim.sessionId});await store.process(id);throw new Error("Paid test session requires reconciliation");}
  await store.drain();
  return status;
}

type DeliveryAttempt={attemptId:string;leaseId:string;channel:"sms"|"email";destination:string;token:string};
// Explicit deterministic simulation, not a messaging adapter. No network calls.
export async function simulatePassDelivery(store:PaymentCandidate,result:"delivered"|"failed"){
  const attempt=await store.leaseDelivery();
  if(!attempt)return false;
  return store.finishDelivery(attempt.attemptId,attempt.leaseId,result==="delivered");
}
// Synthetic OTP transport (returned only to test harness). Never expose this
// output to a browser or reuse this transport as real auth.
export function simulatedPhoneAuth(store:PaymentCandidate,secret:string){
  if(secret.length<32)throw new Error("Synthetic proof secret too short");
  const proof=(id:string,browserHash:string,code:string)=>createHmac("sha256",secret).update(JSON.stringify([id,browserHash,code])).digest("hex");
  return {
    async issue(phone:string,browserHash:string){
      const id=randomUUID(),code=String(randomInt(0,1_000_000)).padStart(6,"0");
      return await store.issueChallenge(id,phone,browserHash,proof(id,browserHash,code))?{id,simulatedCode:code}:null;
    },
    async verify(id:string,browserHash:string,code:string){if(!/^\d{6}$/.test(code))return false;return store.verifyChallenge(id,browserHash,proof(id,browserHash,code));}
  };
}
