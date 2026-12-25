import assert from "node:assert/strict";
import test from "node:test";
import {randomBytes} from "node:crypto";
import {initial,run,type Store} from "../../lib/pilot/run";
import {enabled,recovery} from "../../lib/pilot/verify";
import {simulation} from "../../lib/simulation/config";
const random=()=>randomBytes(16).toString("hex");
const phone="+12025550144",sid="VE"+random();
const env={HELLODROP_ENV:"staging",HELLODROP_ALLOW_SMS:"true",HELLODROP_ALLOW_AUTH_SMS:"true",
  HELLODROP_SMS_ALLOWLIST:phone,HD_PILOT:"1",HD_VERIFY_PILOT:"1",LIVE_PAYMENTS:"off",
  VERCEL_ENV:"preview",HELLODROP_STAGING:"1",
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
  return {api,store,calls:()=>calls,advance:(n:number)=>now+=n,read:()=>state.batch};
}
test("[#403 RD-01] M-23 X-25 T-117 only private Verify can start and every attempt is bounded",async()=>{
  assert.ok(enabled(env));assert.equal(simulation(env),"pilot");
  for(const change of [{HELLODROP_ENV:"production"},{HELLODROP_ALLOW_AUTH_SMS:"false"},
    {HELLODROP_ALLOW_SMS:"false"},{LIVE_PAYMENTS:"on"},{VERCEL_ENV:"production"},{HD_VERIFY_SERVICE:""},
    {HELLODROP_STAGING:"wrong"},{HELLODROP_STAGING:undefined},{HELLODROP_SMS_ALLOWLIST:phone+","+phone},{TWILIO_AUTH_TOKEN:""}]){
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

test("[#403 RD-01] M-23 T-117 restarting the run preserves the shared verification limit",async()=>{
  const {api,store,read,advance,calls}=setup();
  for(let n=0;n<5;n++){await api.start("one",phone);advance(60000);}
  read().cancelled=1800000300000;
  await run(store,{role:"studio",buyer:""},{action:"restart",version:read().version},()=>1800000300000);
  assert.equal(read().history?.length,1);assert.ok(!read().history?.[0].auth);
  await assert.rejects(api.start("two",phone));assert.equal(calls(),5);
});
test("[#403 RD-03] X-8 T-33 recovery follows the exact staff pickup boundary",async()=>{
  const {api,read,advance,store}=setup();
  read().pickupUntil=1800000600000;
  const k=await api.start("a",phone),grant=await api.finish("a",k,"123456");
  const scan=(now:number)=>run(store,{role:"restaurant",buyer:""},{action:"check",code:"ABCD"},()=>now);
  advance(599999);
  assert.equal((await api.passes("a",k,grant))[0].until,1800000600000);
  assert.ok("units" in await scan(1800000599999));
  advance(1);
  assert.deepEqual(await api.passes("a",k,grant),[]);
  assert.deepEqual(await scan(1800000600000),{error:"window"});
});
test("[#403 RD-02] X-13 X-27 T-42 logout revokes saved cookies and route rejects wrong origin and disabled mode",async()=>{
  const {NextRequest}=await import("next/server");
  const {POST:verify}=await import("../../app/api/verify-pilot/route");
  const {POST:access}=await import("../../app/access/route");
  const {access:gate,issue}=await import("../../lib/simulation/access");
  const saved={...process.env},transport=globalThis.fetch;
  const host="staging-site.hellodrop.ai",base="https://"+host;
  const data=initial();data.opened=Date.now();
  data.orders.push({buyer:"one",phone:"+12025550197",units:1,paid:Date.now(),expires:Date.now()+1000,id:"one",code:"A1"});
  let row={batch:data,revision:0};
  try{
    Object.assign(process.env,env,{HD_ACCESS_DIGESTS:[1,2,3].map(()=>random()+random()).join(".")});
    const g=gate(host);if(typeof g==="string")throw Error("gate");
    const session=issue(g,"customer");
    globalThis.fetch=async(url,opts)=>{
      if(String(url).startsWith("https://stagingref.supabase.co/rest/v1/hd_pilot_runs?")){
        if(opts?.body)row=JSON.parse(String(opts.body));
        return Response.json([row]);
      }
      assert.equal(new URL(String(url)).host,"verify.twilio.com");
      return Response.json({sid,to:phone,channel:"sms",account_sid:env.TWILIO_ACCOUNT_SID,service_sid:env.HD_VERIFY_SERVICE,
        status:String(url).endsWith("VerificationCheck")?"approved":"pending"});
    };
    let cookie="__Host-hd-stage-customer="+session;
    const send=(body:object,origin=base)=>verify(new NextRequest(base+"/api/verify-pilot",{method:"POST",
      headers:{host,origin,cookie,"Content-Type":"application/json"},body:JSON.stringify(body)}));
    assert.equal((await send({action:"list"},"https://wrong.example")).status,403);
    process.env.HD_VERIFY_PILOT="0";assert.equal((await send({action:"list"})).status,404);
    process.env.HD_VERIFY_PILOT="1";process.env.HELLODROP_ALLOW_SMS="true";
    const start=await send({action:"start",phone,consent:true});assert.equal(start.status,200);
    cookie+="; __Host-hd-recovery="+start.cookies.get("__Host-hd-recovery")!.value;
    const check=await send({action:"check",code:"123456"});assert.equal(check.status,200);
    cookie+="; __Host-hd-verified="+check.cookies.get("__Host-hd-verified")!.value;
    assert.equal((await (await send({action:"list"})).json()).orders.length,1);
    process.env.HD_VERIFY_PILOT="0";process.env.HELLODROP_ALLOW_SMS="false";
    const end=await access(new NextRequest(base+"/access",{method:"POST",
      headers:{host,origin:base,cookie,"Content-Type":"application/x-www-form-urlencoded"},body:"action=logout"}));
    assert.equal(end.status,303);assert.equal(end.cookies.get("__Host-hd-verified")?.value,"");
    process.env.HD_VERIFY_PILOT="1";process.env.HELLODROP_ALLOW_SMS="true";
    assert.equal((await send({action:"list"})).status,409);
  }finally{globalThis.fetch=transport;process.env=saved;}
});
