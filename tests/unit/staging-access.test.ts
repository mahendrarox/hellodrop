import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,createHash} from "node:crypto";
import {access,accepts,cookieName,destination,issue,lifetime,signedIn} from "../../lib/simulation/access";

const host="staging-site.hellodrop.ai";
const codes=Array.from({length:3},()=>randomBytes(20).toString("base64url"));
const env={HELLODROP_ENV:"staging",HELLODROP_ALLOW_SMS:"false",VERCEL_ENV:"preview",
  HELLODROP_STAGING_SUPABASE_REF:"previewdb",HELLODROP_PRODUCTION_SUPABASE_REF:"production",
  NEXT_PUBLIC_SUPABASE_URL:"https://previewdb.supabase.co",BLOB_STORE_ID:"test",
  HELLODROP_STAGING:"1",HD_REHEARSAL_KEY:randomBytes(32).toString("hex"),
  HD_ACCESS_DIGESTS:codes.map(code=>createHash("sha256").update(code).digest("hex")).join(".")};

test("[#397 RD-01] X-13 T-117 server expiry is fixed at 30 days and signed cookies are host bound",()=>{
  const g=access(host,env);
  assert.ok(typeof g==="object");
  const now=Date.now();
  const value=issue(g,"customer",now);
  assert.equal(lifetime,2592000);
  assert.match(cookieName(g,"customer"),/^__Host-/);
  assert.ok(signedIn(g,"customer",value,now+2591999999));
  assert.ok(!signedIn(g,"customer",value,now+2592000000));
  assert.ok(!signedIn(g,"customer",value.replace(/^./,"9"),now));
  assert.ok(!signedIn({...g,key:"0".repeat(64)},"customer",value,now));
  assert.ok(!signedIn({...g,host:"other"},"customer",value,now));
  assert.ok(!signedIn({...g,digests:g.digests.slice().reverse()},"customer",value,now));
});
test("[#397 RD-02] X-7 X-8 T-33 T-42 passwords, cookies and destinations cannot cross roles",()=>{
  const g=access(host,env),studio=access("staging-studio.hellodrop.ai",env);
  assert.ok(typeof g==="object"&&typeof studio==="object");
  assert.ok(accepts(g,"restaurant",codes[1]));
  assert.ok(!accepts(g,"restaurant",codes[0]));
  assert.ok(!signedIn(g,"restaurant",issue(g,"customer")));
  assert.ok(!accepts(g,"studio",codes[2]));
  assert.ok(accepts(studio,"studio",codes[2]));
  assert.ok(!accepts(studio,"customer",codes[0]));
  assert.equal(destination("/d/llm-test-1"),"studio");
  assert.equal(destination("/confirm?drop=llm-test-1&v=1234567890abcdef"),"studio");
  for(const path of ["/confirm?drop=unsafe&v=abc","/d/a/b","//example.com","/access","/api/version","/studio/other","/pickup?unsafe","/prosper/../studio"])
    assert.equal(destination(path),undefined);
});
test("[#397 RD-03] S-3 M-23 T-117 reject missing configuration and never activate a production login",()=>{
  for(const change of [{VERCEL_ENV:"production"},{HELLODROP_ENV:"production"},{LIVE_PAYMENTS:"on"},
    {HELLODROP_ALLOW_SMS:"true"},{HELLODROP_STAGING:"wrong"},{HELLODROP_STAGING:undefined},{HD_ACCESS_DIGESTS:undefined},
    {HD_ACCESS_DIGESTS:Array(3).fill("a".repeat(64)).join(".")},{HD_REHEARSAL_KEY:""}])
    assert.equal(access(host,{...env,...change}),"closed");
  assert.equal(access("www.hellodrop.ai",{VERCEL_ENV:"production"}),"closed");
  assert.equal(access("studio.hellodrop.ai",{VERCEL_ENV:"production"}),"closed");
  assert.equal(access(host,{}),"closed");
  for (const host of ["unknown.invalid","localhost","127.0.0.1:3000"])
    assert.equal(access(host,{HELLODROP_STAGING:"1",HELLODROP_ENV:"staging"}),"closed");
  assert.equal(access("other.invalid",env),"closed");
});

test("[#426 RD-01] [#426 RD-03] S-3 T-34 only build identity is anonymously readable on a private staging host", async()=>{
  const {NextRequest}=await import("next/server");
  const {proxy}=await import("../../proxy");
  const {GET}=await import("../../app/api/version/route");
  const previous=process.env;
  const sha="b".repeat(40);
  try {
    process.env={...env,NODE_ENV:"test",VERCEL_GIT_COMMIT_SHA:sha};
    const invoke=(path:string,method="GET")=>proxy(new NextRequest("https://"+host+path,{method,headers:{host}}));
    for(const method of ["GET","HEAD"]){
      const result=invoke("/api/version",method);
      assert.equal(result.headers.get("x-middleware-next"),"1");
      assert.match(result.headers.get("cache-control")??"",/no-store/);
    }
    const response=GET();
    assert.deepEqual(await response.json(),{environment:"staging",commit:sha});
    assert.match(response.headers.get("cache-control")??"",/no-store/);
    assert.equal(invoke("/api/version","POST").status,405);
    assert.equal(invoke("/api/simulation","POST").status,401);
    assert.equal(invoke("/checkout/return").status,401);
    assert.equal(invoke("/api/pilot-stripe","POST").status,405);
    assert.equal(invoke("/api/verify-pilot").status,401);
    delete process.env.HD_ACCESS_DIGESTS;
    assert.equal(invoke("/api/version").status,503);
  }finally{process.env=previous;}
});

test("[#425 RD-01] S-3 T-34 isolated test webhook signature and customer return through the real gate",async()=>{
  const {NextRequest}=await import("next/server");
  const {createHmac}=await import("node:crypto");
  const {proxy}=await import("../../proxy");
  const webhook=await import("../../app/api/pilot-stripe/route");
  const callback=await import("../../app/checkout/return/route");
  const previous=process.env;
  const secret="whsec_"+randomBytes(20).toString("hex");
  try{
    process.env={...env,NODE_ENV:"test",HD_STRIPE_TEST:"1",LIVE_PAYMENTS:"off",HD_PILOT:"1",
      HD_TEST_WEBHOOK:secret,STRIPE_SECRET_KEY:["sk","test",randomBytes(20).toString("hex")].join("_"),
      HD_PILOT_SERVER:randomBytes(32).toString("hex"),NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"synthetic"};
    const gate=access(host);
    assert.ok(typeof gate==="object");
    const body=JSON.stringify({id:"evt_test",livemode:false,type:"test.notice",api_version:"2025-03-31.basil"});
    const stamp=Math.floor(Date.now()/1000);
    const mac=createHmac("sha256",secret).update(stamp+"."+body).digest("hex");
    const post=(signature:string,target=host)=>new NextRequest("https://"+target+"/api/pilot-stripe",
      {method:"POST",body,headers:{host:target,"stripe-signature":signature}});
    const signature="t="+stamp+",v1="+mac;
    assert.equal(proxy(post("")).status,401);
    assert.equal(proxy(post(signature,"staging-studio.hellodrop.ai")).status,405);
    for(const [value,status] of [[signature,200],["t="+stamp+",v1="+"0".repeat(64),400]] as const){
      const req=post(value);
      assert.equal(proxy(req).headers.get("x-middleware-next"),"1");
      assert.equal((await webhook.POST(req)).status,status);
    }
    for (const role of ["restaurant","customer"] as const){
      const cookie:string=cookieName(gate,role)+"="+issue(gate,role);
      const req:InstanceType<typeof NextRequest>=new NextRequest("https://"+host+"/checkout/return",{headers:{host,cookie}});
      if(role==="restaurant") assert.equal(proxy(req).status,401);
      else{
        assert.equal(proxy(req).headers.get("x-middleware-next"),"1");
        delete process.env.HD_STRIPE_TEST;
        assert.equal(proxy(req).status,503); // Orphan Stripe credentials close staging entirely.
        assert.equal((await callback.GET(req)).status,404);
        const stripe = process.env;
        process.env = {...env,NODE_ENV:"test"};
        const simulated=access(host);
        assert.ok(typeof simulated==="object");
        const signed=cookieName(simulated,"customer")+"="+issue(simulated,"customer");
        const off=new NextRequest(req.url,{headers:{host,cookie:signed}});
        assert.equal(proxy(off).status,401);
        assert.equal((await callback.GET(off)).status,404);
        process.env=stripe;
        process.env.HD_STRIPE_TEST="1";
        const res=await callback.GET(req);
        assert.equal(res.status,303);
        assert.match(res.headers.get("location")??"",/^\/prosper\//);
        assert.equal(proxy(new NextRequest(req.url,{headers:{host,cookie:cookie+"x"}})).status,401);
      }
    }
  }finally{process.env=previous;}
});

import {canSetUp} from "../../lib/simulation/setup-access";
test("[#437 RD-01] S-3 X-7 T-33 setup is off unless all staging and Studio checks pass",()=>{
  const studio="staging-studio.hellodrop.ai";
  const on={...env,HD_STUDIO_SETUP:"1"};
  const gate=access(studio,on);
  assert.ok(typeof gate==="object");
  const good=issue(gate,"studio");
  const read=(key:string)=>key===cookieName(gate,"studio")?good:undefined;
  assert.equal(canSetUp(on,studio,read),true);
  assert.equal(canSetUp(env,studio,read),false);
  for (const change of [{HD_STUDIO_SETUP:"0"},{HELLODROP_STAGING:undefined},{HELLODROP_ENV:undefined},
    {HELLODROP_ENV:"production"},{VERCEL_ENV:"production"},{HD_ACCESS_DIGESTS:undefined}])
    assert.equal(canSetUp({...on,...change},studio,read),false);
  assert.equal(canSetUp(on,studio,()=>undefined),false);
  assert.equal(canSetUp(on,host,read),false);
  const customerGate=access(host,on);
  assert.ok(typeof customerGate==="object");
  for(const role of ["restaurant","customer"] as const){
    const cookie=issue(customerGate,role);
    assert.equal(canSetUp(on,studio,()=>cookie),false);
    assert.equal(canSetUp(on,host,()=>cookie),false);
  }
});
