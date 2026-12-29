// #319 — isolated candidate only; no API routes or hosted jobs call this module.
import { assertStripeKeyMode, type EnvLike } from "../env/guards";
import { readLaunchSettings } from "../env/launch-settings";

const referralFields=["visit_id","attributed_creator_id","attribution_source","fee_new","fee_repeat"] as const;
export type HeldClaim = {paymentLine?:string;referral?:Record<typeof referralFields[number],string>;id:string;name:string;unitCents:number;units:number;
  createdAt:string;expiresAt:string;sessionId:string|null;url:string|null;cancelled?:boolean};
export type HoldRequest = {runId:string;phone:string;browserHash:string;requestId:string;units:number};
export interface CheckoutStore {
  reserve(request:HoldRequest):Promise<HeldClaim>;
  attach(id:string,sessionId:string,url:string|null):Promise<HeldClaim>;
  releaseExpired(id:string,sessionId:string):Promise<boolean>;
}
type Session = {intent?:string;id:string;url:string|null;status:"open"|"complete"|"expired";paymentStatus:"paid"|"unpaid"|"no_payment_required"};
const fail = (message:string):never=>{throw new Error(message)};
function assertTestProvider(env:EnvLike) {
  if(assertStripeKeyMode(env)!=="staging")fail("Test checkout is staging-only");
}
function assertTestCheckout(env:EnvLike) {
  assertTestProvider(env);
  // Owner-only must wait for a verified signed-in allow-list adapter.
  if(readLaunchSettings(env).livePayments!=="on")fail("Test checkout is disabled");
}
function checkoutUrl(value:unknown):string {
  if(typeof value!=="string")return fail("Missing Checkout URL");
  const url=new URL(value);
  if(url.protocol!=="https:"||url.hostname!=="checkout.stripe.com"||url.port||url.username||url.password||!/^\/[cg]\/pay\/cs_test_[A-Za-z0-9]+$/.test(url.pathname))return fail("Invalid Checkout URL");
  return url.href;
}
function validateSession(raw:unknown,claim:HeldClaim):Session {
  if(!raw||typeof raw!=="object")return fail("Invalid Stripe response");
  const s=raw as Record<string,unknown>;
  const meta=s.metadata as Record<string,unknown>|undefined;
  if(s.livemode!==false||typeof s.id!=="string"||!/^cs_test_[A-Za-z0-9]+$/.test(s.id)
    || (claim.sessionId!==null&&s.id!==claim.sessionId)||meta?.claim_id!==claim.id
    ||(claim.referral && referralFields.some(k=>meta?.[k]!==claim.referral?.[k]))
    ||s.client_reference_id!==claim.id||s.mode!=="payment"||s.amount_total!==claim.unitCents*claim.units||s.currency!=="usd"
    ||!(["open","complete","expired"] as unknown[]).includes(s.status)
    ||!(["paid","unpaid","no_payment_required"] as unknown[]).includes(s.payment_status))return fail("Stripe session does not match the held claim");
  const url=s.url==null?null:checkoutUrl(s.url);
  if(url&&new URL(url).pathname.split("/").pop()!==s.id)return fail("Mismatched Checkout URL");
  if(s.status==="open"&&!url)return fail("Open Stripe session has no Checkout URL");
  return {...(typeof s.payment_intent==="string"?{intent:s.payment_intent}:{}),id:s.id,url,status:s.status as Session["status"],paymentStatus:s.payment_status as Session["paymentStatus"]};
}
export function stripeTestProvider(env:EnvLike,callbackOrigin:string,request:typeof fetch=fetch,publication?:string) {
  assertTestProvider(env);
  const origin=new URL(callbackOrigin);
  if(origin.protocol!=="https:"||origin.username||origin.password||origin.pathname!=="/"||origin.search||origin.hash)return fail("Invalid trusted return origin");
  const api=async(path:string,method:"GET"|"POST",params?:URLSearchParams,key?:string):Promise<unknown>=>{
    // Revalidate each call, including recovery when new claims are disabled.
    assertTestProvider(env);
    // Pin the API contract that accepts payment_method_types for card-only sessions.
    const headers:Record<string,string>={"Stripe-Version":"2025-03-31.basil",Authorization:`Bearer ${env.STRIPE_SECRET_KEY}`};
    if(params)headers["Content-Type"]="application/x-www-form-urlencoded";
    if(key)headers["Idempotency-Key"]=key;
    const response=await request(`https://api.stripe.com/v1/checkout/sessions${path}`,{method,headers,cache:"no-store",body:params,signal:AbortSignal.timeout(15000),redirect:"error"});
    if(!response.ok)return fail(`Stripe Checkout request failed (${response.status})`);
    return response.json();
  };
  return {
    async create(claim:HeldClaim):Promise<Session>{
      const fields=new URLSearchParams({mode:"payment","payment_method_types[0]":"card",
        client_reference_id:claim.id,"metadata[claim_id]":claim.id,"payment_intent_data[metadata][claim_id]":claim.id,
        "line_items[0][price_data][currency]":"usd","line_items[0][price_data][product_data][name]":claim.name,
        "line_items[0][price_data][unit_amount]":String(claim.unitCents),"line_items[0][quantity]":String(claim.units),
        success_url:`${origin.origin}/checkout/return`,cancel_url:`${origin.origin}/checkout/return?cancelled=1`});
      if(publication){
        const target=origin.origin+"/checkout/return?drop="+encodeURIComponent(publication);
        fields.set("success_url",target);
        fields.set("cancel_url",target+"&cancelled=1");
      }
      if(claim.paymentLine)fields.set("custom_text[submit][message]",claim.paymentLine);
      if(claim.referral) for(const k of referralFields){
        fields.set("metadata["+k+"]",claim.referral[k]);
        fields.set("payment_intent_data[metadata]["+k+"]",claim.referral[k]);
      }
      // Stripe's minimum scheduled expiry is 30 minutes; the five minute HD
      // deadline must be applied by the separately deployed expiry worker.
      // No provider session URL can be exposed once the local hold expires.
      return validateSession(await api("","POST",fields,claim.id),claim);
    },
    async retrieve(claim:HeldClaim):Promise<Session>{
      if(!claim.sessionId||!/^cs_test_[A-Za-z0-9]+$/.test(claim.sessionId))return fail("Missing test session reference");
      return validateSession(await api(`/${claim.sessionId}`,"GET"),claim);
    },
    async expire(claim:HeldClaim):Promise<void>{
      if(!claim.sessionId||!/^cs_test_[A-Za-z0-9]+$/.test(claim.sessionId))return fail("Missing test session reference");
      await api(`/${claim.sessionId}/expire`,"POST",new URLSearchParams(),`${claim.id}:expire`);
    }
  };
}
export type TestProvider=ReturnType<typeof stripeTestProvider>;

async function establish(claim:HeldClaim,store:CheckoutStore,provider:TestProvider,now:number):Promise<HeldClaim>{
  if(claim.sessionId)return claim;
  // Stripe can prune idempotency records after 24h. Never recreate an ancient
  // ambiguous hold; require operator/provider reconciliation instead.
  if(now-Date.parse(claim.createdAt)>=23*60*60*1000)return fail("Old ambiguous hold requires reconciliation");
  const session=await provider.create(claim);
  // Persist the reference even if the original response is already terminal
  // and has no URL. #320 handles any paid session by metadata.
  return store.attach(claim.id,session.id,session.url);
}
export async function startTestCheckout(env:EnvLike,request:HoldRequest,store:CheckoutStore,provider:TestProvider,now:()=>number=Date.now):Promise<string>{
  assertTestCheckout(env);
  if(readLaunchSettings(env).claimsPaused)return fail("Claims paused");
  const claim=await store.reserve(request);
  if(Date.parse(claim.expiresAt)<=now())return fail("Hold awaiting resolution");
  const saved=await establish(claim,store,provider,now());
  if(Date.parse(saved.expiresAt)<=now()||saved.cancelled||!saved.url)return fail("Hold awaiting resolution");
  return checkoutUrl(saved.url);
}
/** Run after expiry/cancellation or interrupted session creation. A failure at
 * any provider step keeps units held. Paid/ambiguous sessions remain for #320. */
export async function recoverTestCheckout(env:EnvLike,claim:HeldClaim,store:CheckoutStore,provider:TestProvider,now:number,cancelled=claim.cancelled===true):Promise<"held"|"expired"|"paid_pending">{
  assertTestProvider(env);
  const saved=await establish(claim,store,provider,now);
  let session=await provider.retrieve(saved);
  if(session.paymentStatus==="paid")return "paid_pending";
  if((Date.parse(saved.expiresAt)<=now||cancelled)&&session.status==="open"){
    try {await provider.expire(saved)}catch { /* Payment may have raced expiry; read provider truth below. */ }
    session=await provider.retrieve(saved);
  }
  if(session.paymentStatus==="paid")return "paid_pending";
  if(session.status==="expired"&&session.paymentStatus==="unpaid"){
    await store.releaseExpired(saved.id,session.id);
    return "expired";
  }
  return "held";
}
