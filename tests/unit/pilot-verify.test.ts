import assert from "node:assert/strict";
import test from "node:test";
import {randomBytes} from "node:crypto";
import {initial,type Store} from "../../lib/pilot/run";
import {enabled,recovery} from "../../lib/pilot/verify";
import {simulation} from "../../lib/simulation/config";
const random=()=>randomBytes(16).toString("hex");
const phone="+12025550144",sid="VE"+random();
const env={HELLODROP_ENV:"staging",HELLODROP_ALLOW_SMS:"true",HELLODROP_ALLOW_AUTH_SMS:"true",
  HELLODROP_SMS_ALLOWLIST:phone,HD_PILOT:"1",HD_VERIFY_PILOT:"1",LIVE_PAYMENTS:"off",
  VERCEL_ENV:"preview",VERCEL_GIT_COMMIT_REF:"delivery/issue-403",
  HELLODROP_PRODUCTION_SUPABASE_REF:"productionref",HELLODROP_STAGING_SUPABASE_REF:"stagingref",
  NEXT_PUBLIC_SUPABASE_URL:"https://stagingref.supabase.co",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"fake",
  HD_REHEARSAL_KEY:random()+random(),HD_PILOT_SERVER:random()+random(),TWILIO_ACCOUNT_SID:"AC"+random(),
  TWILIO_AUTH_TOKEN:random(),HD_VERIFY_SERVICE:"VA"+random()};
function setup(){
  let now=1800000000000;
  const batch=initial();batch.opened=now;
  const pass={buyer:"first",id:"sample",units:2,phone:"+12025550197",code:"ABCD",paid:now,expires:now+100};
  batch.orders.push(pass,{...pass,phone:"+12025550196",code:"PRIVATE"},{...pass,refund:now},{...pass,used:now});
  let state={batch,revision:0};
  const store:Store={async load(){return structuredClone(state);},async save(batch,n){
    if(n!==state.revision)return false;
    state={batch,revision:n+1};return true;
  }};
  let calls=0;
  const api=recovery(store,env,async (url,init)=>{
    calls++;
    assert.equal(new URL(String(url)).host,"verify.twilio.com");
    const data=init?.body as URLSearchParams;
    if(data.has("VerificationSid"))assert.equal(data.get("VerificationSid"),sid);
    else assert.equal(data.get("To"),phone);
    const code=data.get("Code");
    return Response.json({to:phone,channel:"sms",account_sid:env.TWILIO_ACCOUNT_SID,
      service_sid:code==="112233"?"VA"+random():env.HD_VERIFY_SERVICE,sid,
      status:code==="123456"||code==="112233"?"approved":"pending"});
  },()=>now);
  return {api,calls:()=>calls,advance:(n:number)=>now+=n,read:()=>state.batch};
}
test("[#403 RD-01] M-23 X-25 T-117 only private Verify can start and every attempt is bounded",async()=>{
  assert.ok(enabled(env));assert.equal(simulation(env),"pilot");
  for(const change of [{HELLODROP_ENV:"production"},{HELLODROP_ALLOW_AUTH_SMS:"false"},
    {HELLODROP_ALLOW_SMS:"false"},{LIVE_PAYMENTS:"on"},{VERCEL_ENV:"production"},{HD_VERIFY_SERVICE:""},
    {VERCEL_GIT_COMMIT_REF:"main"},{HELLODROP_SMS_ALLOWLIST:phone+","+phone},{TWILIO_AUTH_TOKEN:""}]){
    assert.ok(!enabled({...env,...change}));
  }
  const {api,calls,advance}=setup();
  await assert.rejects(api.start("one","+12025550146"));assert.equal(calls(),0);
  await Promise.allSettled([api.start("one",phone),api.start("two",phone)]);assert.equal(calls(),1);
  for(let n=0;n<4;n++){advance(60000);await api.start("one",phone);}
  advance(60000);await assert.rejects(api.start("one",phone));assert.equal(calls(),5);
});
test("[#403 RD-02] X-13 X-27 T-42 codes are bound, short lived, single use and provider verified",async()=>{
  const {api,advance,read}=setup();
  const k=await api.start("a",phone);
  await assert.rejects(api.passes("a",k,""));
  await assert.rejects(api.finish("b",k,"123456"));await assert.rejects(api.finish("a",k,"112233"));
  await assert.rejects(api.finish("a",k,"888888"));advance(300000);
  await assert.rejects(api.finish("a",k,"123456"));
  const next=await api.start("a",phone);
  const grant=await api.finish("a",next,"123456");
  await assert.rejects(api.finish("a",next,"123456"));
  await assert.rejects(api.passes("b",next,grant));await assert.rejects(api.passes("a",k,grant));
  assert.ok(!JSON.stringify(read().auth).includes(phone));advance(30*86400000);
  await assert.rejects(api.passes("a",next,grant));
});
test("[#403 RD-03] T-33 T-117 X-1 X-8 only active passes belonging to the enrolled persona",async()=>{
  const {api,read}=setup();
  const k=await api.start("a",phone),grant=await api.finish("a",k,"123456");
  const rows=await api.passes("a",k,grant);
  assert.deepEqual(rows,[{code:"ABCD",units:2,until:1800086400000}]);
  read().orders[0].used=1800000000010;
  assert.deepEqual(await api.passes("a",k,grant),[]);
});
