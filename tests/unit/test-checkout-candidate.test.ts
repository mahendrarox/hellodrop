import test from "node:test";
import assert from "node:assert/strict";
import {stripeTestProvider,startTestCheckout,recoverTestCheckout,type CheckoutStore,type HeldClaim,type HoldRequest} from "../../lib/commerce/test-checkout-candidate";
const now=Date.parse("2030-01-10T00:00:00Z");
const env={HELLODROP_ENV:"staging",STRIPE_SECRET_KEY:"sk_test_"+"synthetic",LIVE_PAYMENTS:"on"};
const request:HoldRequest={runId:"run",phone:"+12025550101",browserHash:"a".repeat(64),requestId:"request",units:2};
const url="https://checkout.stripe.com/c/pay/cs_test_fixture";
function setup(){
  let held:HeldClaim={id:"claim-fixture",name:"Family Biryani",units:2,unitCents:2500,createdAt:new Date(now).toISOString(),expiresAt:new Date(now+5*60000).toISOString(),sessionId:null,url:null};
  let lastMethod:string|undefined,createCount=0,clientCalls=0,releaseCount=0,reserveCount=0,failAttach=false,failExpire=false,failRetrieve=false,wrongSession=false,liveResponse=false;
  let status:"open"|"complete"|"expired"="open",paymentStatus:"unpaid"|"paid"="unpaid";
  const requests:{url:string;key:string|null;body:URLSearchParams}[]=[];
  const response=()=>({id:"cs_test_fixture",url:status==="open"?url:null,mode:"payment",livemode:liveResponse,client_reference_id:held.id,
    metadata:{claim_id:wrongSession?"wrong":held.id},amount_total:held.unitCents*held.units,currency:"usd",status,payment_status:paymentStatus});
  const fetchMock:typeof fetch=async(input,init)=>{
    clientCalls++;lastMethod=init?.method;
    const path=String(input);const key=new Headers(init?.headers).get("Idempotency-Key");
    if(init?.method==="POST"&&path.endsWith("/sessions")){createCount++;requests.push({url:path,key,body:new URLSearchParams(init.body as URLSearchParams)});}
    if(path.endsWith("/expire")){if(failExpire)return new Response("failed",{status:500});status="expired";}
    if(init?.method==="GET"&&failRetrieve)throw new Error("unavailable");
    return Response.json(response());
  };
  const store:CheckoutStore={async reserve(){reserveCount++;return {...held}},async attach(id,sessionId,savedUrl){assert.equal(id,held.id);if(failAttach)throw new Error("simulated crash");held={...held,sessionId,url:savedUrl};return {...held}},async releaseExpired(id,sessionId){assert.equal(id,held.id);assert.equal(sessionId,held.sessionId);releaseCount++;return true}};
  return {store,fetchMock,get held(){return held},requests,get createCount(){return createCount},get clientCalls(){return clientCalls},get releaseCount(){return releaseCount},get reserveCount(){return reserveCount},get lastMethod(){return lastMethod},
    crash(v:boolean){failAttach=v},expireFails(v:boolean){failExpire=v},retrieveFails(v:boolean){failRetrieve=v},wrong(v:boolean){wrongSession=v},live(v:boolean){liveResponse=v},terminal(v:typeof status,p:typeof paymentStatus){status=v;paymentStatus=p}};
}
test("[#319 RD-01] O-13 T-70 C-6 refuses unsafe key/launch/production and uses server totals only",async()=>{
  const s=setup();
  for(const bad of [{...env,STRIPE_SECRET_KEY:undefined},{...env,STRIPE_SECRET_KEY:"sk_live_"+"synthetic"},{...env,HELLODROP_ENV:"production"}])
    assert.throws(()=>stripeTestProvider(bad,"https://staging.example",s.fetchMock));
  assert.equal(s.clientCalls,0);
  const provider=stripeTestProvider(env,"https://staging.example",s.fetchMock);
  for(const bad of [{...env,LIVE_PAYMENTS:"off"},{...env,LIVE_PAYMENTS:"owner_only"},{...env,CLAIMS_PAUSED:"on"}])
    await assert.rejects(startTestCheckout(bad,request,s.store,provider,()=>now));
  assert.equal(s.reserveCount,0);
  assert.equal(await startTestCheckout(env,{...request,units:4},s.store,provider,()=>now),url);
  const p=s.requests[0];assert.equal(p.key,s.held.id);assert.equal(p.body.get("metadata[claim_id]"),s.held.id);
  assert.equal(p.body.get("line_items[0][price_data][unit_amount]"),"2500");assert.equal(p.body.get("line_items[0][quantity]"),"2");
  assert.equal(p.body.get("payment_method_types[0]"),"card");assert.equal(p.body.get("mode"),"payment");assert.equal(p.body.has("customer_email"),false);assert.equal(p.body.has("expires_at"),false);
  assert.equal(await startTestCheckout(env,request,s.store,provider,()=>now),url);assert.equal(s.createCount,1);
});
test("[#319 RD-03] C-27 T-74 interrupted session creation retries with identical claim id and request",async()=>{
  const s=setup();const provider=stripeTestProvider(env,"https://staging.example",s.fetchMock);s.crash(true);
  await assert.rejects(startTestCheckout(env,request,s.store,provider,()=>now),/simulated crash/);assert.equal(s.held.sessionId,null);
  s.crash(false);await recoverTestCheckout(env,s.held,s.store,provider,now+61000);
  assert.equal(s.createCount,2);assert.equal(s.requests[0].key,s.requests[1].key);assert.equal(s.requests[0].body.toString(),s.requests[1].body.toString());assert.equal(s.held.sessionId,"cs_test_fixture");
  assert.equal(s.releaseCount,0);
});
test("[#319 RD-03] C-11 C-12 T-22 T-76 expiry confirms terminal unpaid before release; paid or unavailable retains",async()=>{
  const s=setup();const provider=stripeTestProvider(env,"https://staging.example",s.fetchMock);await startTestCheckout(env,request,s.store,provider,()=>now);
  s.expireFails(true);assert.equal(await recoverTestCheckout({...env,LIVE_PAYMENTS:"off"},s.held,s.store,provider,now+5*60000),"held");assert.equal(s.releaseCount,0);
  s.retrieveFails(true);await assert.rejects(recoverTestCheckout(env,s.held,s.store,provider,now+5*60000),/unavailable/);assert.equal(s.releaseCount,0);
  s.retrieveFails(false);s.terminal("complete","paid");assert.equal(await recoverTestCheckout(env,s.held,s.store,provider,now+5*60000),"paid_pending");assert.equal(s.releaseCount,0);
  s.terminal("open","unpaid");s.expireFails(false);assert.equal(await recoverTestCheckout(env,s.held,s.store,provider,now+5*60000),"expired");assert.equal(s.lastMethod,"GET");assert.equal(s.releaseCount,1);
});
test("[#319 RD-03] T-74 provider session mismatches and pruned-key risk fail closed; recovered terminal ref is stored",async()=>{
  const s=setup();const provider=stripeTestProvider(env,"https://staging.example",s.fetchMock);
  s.wrong(true);await assert.rejects(startTestCheckout(env,request,s.store,provider,()=>now),/does not match/);assert.equal(s.held.sessionId,null);
  s.wrong(false);s.live(true);await assert.rejects(startTestCheckout(env,request,s.store,provider,()=>now),/does not match/);assert.equal(s.held.sessionId,null);
  s.live(false);await assert.rejects(recoverTestCheckout(env,s.held,s.store,provider,now+24*60*60000),/reconciliation/);
  s.terminal("expired","unpaid");assert.equal(await recoverTestCheckout(env,s.held,s.store,provider,now+5*60000),"expired");assert.equal(s.held.sessionId,"cs_test_fixture");assert.equal(s.held.url,null);assert.equal(s.releaseCount,1);
});

test("[#391 RD-01] C-6 T-26 accept both Stripe hosted routes only for this exact test session",async()=>{
  const s=setup();
  for(const path of ["c/pay/cs_test_fixture","g/pay/cs_test_fixture","g/pay/cs_test_other","x/pay/cs_test_fixture","g/pay/cs_live_fixture"]){
    const mock:typeof fetch=async(...args)=>{
      const session=await (await s.fetchMock(...args)).json();
      return Response.json({...session,url:"https://checkout.stripe.com/"+path+"#provider"});
    };
    const result=stripeTestProvider(env,"https://staging.example",mock).create(s.held);
    if(["c/pay/cs_test_fixture","g/pay/cs_test_fixture"].includes(path))assert.equal((await result).url,"https://checkout.stripe.com/"+path+"#provider");
    else await assert.rejects(result,/Checkout URL/);
  }
});
