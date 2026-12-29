import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {assertDeployment} from "../../lib/env/deployment.mjs";
import {register} from "../../instrumentation";
const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
const staging="s".repeat(20),production="p".repeat(20);
const pins={preview:hash("stage"),production:hash("public"),stagingDb:hash(staging),productionDb:hash(production)};
const common={VERCEL:"1",HELLODROP_ALLOW_SMS:"false",LIVE_PAYMENTS:"off",
  HELLODROP_STAGING_SUPABASE_REF:staging,HELLODROP_PRODUCTION_SUPABASE_REF:production};
const preview={...common,VERCEL_ENV:"preview",VERCEL_PROJECT_ID:"stage",HELLODROP_ENV:"staging",
  HELLODROP_STAGING:"1",NEXT_PUBLIC_SUPABASE_URL:"https://"+staging+".supabase.co?"};
const live={...common,VERCEL_ENV:"production",VERCEL_PROJECT_ID:"public",HELLODROP_ENV:"production",
  NEXT_PUBLIC_SUPABASE_URL:"https://"+production+".supabase.co"};
test("[#456 RD-01] S-3 O-13 T-70 hosting and database identities are independent of feature flags",()=>{
  for(const env of [preview,live]){
    assert.doesNotThrow(()=>assertDeployment(env,pins));
    for(const change of [{VERCEL_PROJECT_ID:undefined},{VERCEL_ENV:"development"},{VERCEL_TARGET_ENV:"other"},
      {HELLODROP_STAGING_SUPABASE_REF:production},{HELLODROP_PRODUCTION_SUPABASE_REF:staging},
      {HELLODROP_PRODUCTION_SUPABASE_REF:undefined},{DEALSPRO_ENV:"unknown"},{LIVE_PAYMENTS:"on"},{LIVE_PAYMENTS:"owner_only"},
      {LIVE_PAYMENTS:undefined},{NEXT_PUBLIC_SUPABASE_URL:env.NEXT_PUBLIC_SUPABASE_URL+"private"},
      {NEXT_PUBLIC_SUPABASE_URL:"https://third.supabase.co"},{HD_LOOPBACK_TEST:"1"}]){
      assert.throws(()=>assertDeployment({...env,...change},pins),/REFUSED/);
    }
  }
  for(const change of [{HD_PILOT:"1"},{VERCEL_PROJECT_ID:"stage"},{HELLODROP_STAGING:"1"},{HD_REHEARSAL_KEY:"test"},
    {HD_STUDIO_RUN:"sandbox"},{STRIPE_SECRET_KEY:"sk_test_example"},{NEXT_PUBLIC_SUPABASE_URL:preview.NEXT_PUBLIC_SUPABASE_URL}]){
    assert.throws(()=>assertDeployment({...live,...change},pins),/REFUSED/);
  }
  const sandbox={...preview,HD_STRIPE_TEST:"1",STRIPE_SECRET_KEY:"sk_test_example",HD_TEST_WEBHOOK:"whsec_"+"a".repeat(20)};
  assert.doesNotThrow(()=>assertDeployment(sandbox,pins));
  for(const change of [{HD_STUDIO_RUN:"current"},{VERCEL_PROJECT_ID:"public"},{HELLODROP_STAGING:undefined},
    {STRIPE_SECRET_KEY:"sk_live_example"},{HD_TEST_WEBHOOK:undefined},{HD_STUDIO_REF:production,HD_STUDIO_PROJECT_ID:"stage"},
    {HD_CUSTOMER_REHEARSAL_V2:"1"}])assert.throws(()=>assertDeployment({...sandbox,...change},pins),/REFUSED/);
});
test("[#456 RD-02] S-3 M-23 T-34 hosted rehearsal refuses messaging and an unrecognized deployment at server startup",()=>{
  const env={...preview,HD_STUDIO_REF:staging,HD_STUDIO_PROJECT_ID:"stage",HD_CUSTOMER_REHEARSAL_V2:"1"};
  assert.doesNotThrow(()=>assertDeployment(env,pins));
  for(const key of ["HELLODROP_ALLOW_SMS","DEALSPRO_ALLOW_SMS","HELLODROP_ALLOW_AUTH_SMS",
    "HELLODROP_ALLOW_TRANSACTIONAL_SMS","HELLODROP_ALLOW_MARKETING_SMS","HELLODROP_LOCAL_REHEARSAL"]){
    assert.throws(()=>assertDeployment({...env,[key]:"true"},pins),/REFUSED/);
  }
  const previous=process.env;
  try{
    process.env={NODE_ENV:"production",...env,VERCEL_PROJECT_ID:"do-not-log"};
    assert.throws(()=>register(),(e:Error)=>e.message==="[deployment] REFUSED: hosting project");
  }finally{process.env=previous;}
  assert.doesNotThrow(()=>assertDeployment({HELLODROP_ENV:"staging"}));
});

test("[#456 RD-02] isolated mobile builds include the shared deployment check", async()=>{
  const {mkdtempSync,cpSync,readFileSync,rmSync}=await import("node:fs");
  const {tmpdir}=await import("node:os");
  const {join}=await import("node:path");
  const dir=mkdtempSync(join(tmpdir(),"isolated-config-"));
  try{
    const script=readFileSync("scripts/isolate-clock-build.mjs","utf8");
    for(const file of ["next.config.mjs","lib/env/deployment.mjs"]){
      assert.ok(script.includes('"'+file+'"'));
      cpSync(file,join(dir,file));
    }
    assert.ok((await import(join(dir,"next.config.mjs"))).default.pageExtensions);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("[#474 RD-03] S-3 O-12 T-32 T-73 T-74 only one pinned Studio sandbox can start",()=>{
  const card={...preview,HD_PILOT:"1",HD_STUDIO_SETUP:"1",HD_STUDIO_REF:staging,HD_STUDIO_PROJECT_ID:"stage",
    HD_STUDIO_STRIPE_RUN:"00000000-0000-4000-8000-000000000474:3",HD_STRIPE_TEST:"1",
    STRIPE_SECRET_KEY:["sk","test","sample"].join("_"),HD_TEST_WEBHOOK:["whsec","x".repeat(30)].join("_")};
  assert.doesNotThrow(()=>assertDeployment(card,pins));
  for(const change of [{HD_STUDIO_RUN:"other"},{HD_STUDIO_STRIPE_RUN:""},{HD_STUDIO_STRIPE_RUN:"invalid"},
    {HD_STUDIO_SETUP:undefined},{HD_STUDIO_REF:production},{HD_SMS_PREVIEW:"1"},{HD_VERIFY_PILOT:"1"},
    {HD_CUSTOMER_REHEARSAL_V2:"1"},{HD_CUSTOMER_REHEARSAL_BOOTSTRAP_VERSION:"old"},{HD_STRIPE_TEST:undefined},
    {STRIPE_SECRET_KEY:undefined},{HD_TEST_WEBHOOK:undefined},{LIVE_PAYMENTS:"on"},{HELLODROP_ALLOW_SMS:"true"},live]){
    assert.throws(()=>assertDeployment({...card,...change},pins),/REFUSED/);
  }
});
