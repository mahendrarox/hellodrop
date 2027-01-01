import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {access,cookieName,issue} from "../../lib/simulation/access";
import {canPracticeSavedDraft} from "../../lib/simulation/setup-access";
import {readPractice,trialTarget,selectedTrial,validTrial,practiceSelection,practiceSafety} from "../../lib/drops/studio-trial";
import {empty,closeTime} from "../../lib/drops/setup";

test("[#445 RD-01] S-3 R-20 T-33 Studio test refuses unsafe environments and ambiguous selections",()=>{
  const id=randomUUID(),pin=id+":2";
  const env={HD_STUDIO_TRIAL:pin,HELLODROP_ENV:"staging",HELLODROP_STAGING:"1",VERCEL_ENV:"preview",
    HELLODROP_ALLOW_SMS:"false",LIVE_PAYMENTS:"off",HD_STUDIO_SETUP:"1"};
  const target=trialTarget(env);
  assert.equal(target,pin);
  assert.deepEqual(selectedTrial(target,id,"2"),{id,revision:2});
  for(const [key,value] of Object.entries({HELLODROP_ENV:"production",DEALSPRO_ENV:"production",HELLODROP_STAGING:"0",
    VERCEL_ENV:"production",HELLODROP_ALLOW_SMS:"true",LIVE_PAYMENTS:"on",HD_STUDIO_SETUP:"0",CLAIMS_PAUSED:"on",
    HD_STRIPE_TEST:"1",STRIPE_SECRET_KEY:"configured",HD_VERIFY_PILOT:"1",HD_TEST_WEBHOOK:"configured"})){
    assert.equal(trialTarget({...env,[key]:value}),undefined,key);
  }
  for(const key of Object.keys(env).filter(k=>k!=="VERCEL_ENV"))assert.equal(trialTarget({...env,[key]:undefined}),undefined);
  for(const setting of ["","bad:2",pin+" ",id,id+":0",id+":02",id+":two",id+":2:2",id+":-2"]){
    assert.equal(trialTarget({...env,HD_STUDIO_TRIAL:setting}),undefined);
  }
  for(const bad of [undefined,null,2,[id,id],[],randomUUID(),"",id+":2"])assert.equal(selectedTrial(target,bad,"2"),undefined);
  for(const bad of [undefined,2,["2","2"],"","0","abc","02","1","3","-2"])assert.equal(selectedTrial(target,id,bad),undefined);
  assert.equal(selectedTrial(undefined,id,"2"),undefined);
});

test("[#445 RD-01] S-3 T-33 Studio link and payment use identical completeness and cutoff rules",()=>{
  const draft={...empty,poster:randomUUID(),restaurant:"Local Kitchen",name:"Private Tray",feeds:"4",contents:"Rice",contains:["Milk" as const],
    stock:"20",price:"32",tax:"8.25",date:"2099-07-04",start:"18:00",end:"20:00",prep:"60",phone:"2145550100",
    city:"Prosper",address:"123 Sample Way",opens:"2020-01-01T09:00"};
  const saved={id:randomUUID(),revision:2,draft};
  const cutoff=closeTime(draft)!;
  assert.ok(validTrial(saved,cutoff-1));
  assert.equal(validTrial(saved,cutoff),false);
  assert.equal(validTrial(saved,cutoff+1),false);
  assert.equal(validTrial({...saved,draft:{...draft,poster:""}},cutoff-1),false);
});

test("[#562 RD-01] S-3 R-20 T-73 T-74 saved-draft practice selection is strict and does not require a pin",()=>{
  const id=randomUUID();
  assert.deepEqual(practiceSelection(id,"1"),{id,revision:1});
  assert.deepEqual(practiceSelection(randomUUID(),"19")?.revision,19);
  for(const bad of [undefined,null,2,[id],[],id+":1","",id.toUpperCase()])assert.equal(practiceSelection(bad,"1"),undefined);
  for(const bad of [undefined,null,2,["2"],"","0","01","1.0","-1","1e2","1000000000","2:3"])assert.equal(practiceSelection(id,bad),undefined);
  const env={HELLODROP_ENV:"staging",HELLODROP_STAGING:"1",VERCEL_ENV:"preview",
    LIVE_PAYMENTS:"off",HELLODROP_ALLOW_SMS:"false",HD_STUDIO_SETUP:"1"};
  assert.equal(practiceSafety(env),true);
  for(const [key,value] of Object.entries({HELLODROP_ENV:"production",DEALSPRO_ENV:"production",HELLODROP_STAGING:"0",
    VERCEL_ENV:"production",LIVE_PAYMENTS:"on",HELLODROP_ALLOW_SMS:"true",HD_STUDIO_SETUP:"0",CLAIMS_PAUSED:"on",
    HD_STRIPE_TEST:"",STRIPE_SECRET_KEY:"",HD_VERIFY_PILOT:"",HD_TEST_WEBHOOK:""})){
    assert.equal(practiceSafety({...env,[key]:value}),false,key);
  }
});

test("[#562 RD-01] S-3 R-20 T-73 T-74 hosted practice requires the exact private Studio host and signed role",()=>{
  // Synthetic settings only; no remote request or provider initialization.
  const ref="abcdefghijklmnopqrst",host="staging-studio.hellodrop.ai";
  const env={HELLODROP_ENV:"staging",HELLODROP_STAGING:"1",VERCEL_ENV:"preview",
    LIVE_PAYMENTS:"off",HELLODROP_ALLOW_SMS:"false",HD_STUDIO_SETUP:"1",
    VERCEL_PROJECT_ID:"fixture-project",HD_STUDIO_PROJECT_ID:"fixture-project",
    HD_STUDIO_PASSWORD:"x".repeat(32),HD_STUDIO_REF:ref,HELLODROP_STAGING_SUPABASE_REF:ref,
    HD_STUDIO_POOL:"aws-0-us-west-2.pooler.supabase.com",
    NEXT_PUBLIC_SUPABASE_URL:"https://"+ref+".supabase.co",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"fixture",
    HELLODROP_PRODUCTION_SUPABASE_REF:"fixtureproductionref",HD_PILOT:"1",
    HD_REHEARSAL_KEY:"a".repeat(64),HD_PILOT_SERVER:"b".repeat(64),
    HD_ACCESS_DIGESTS:["c","d","e"].map(s=>s.repeat(64)).join(".")};
  const gate=access(host,env);
  if(typeof gate!=="object")throw Error("Synthetic private Studio gate refused");
  const token=issue(gate,"studio");
  const cookie=(name:string)=>name===cookieName(gate,"studio")?token:undefined;
  assert.equal(canPracticeSavedDraft(env,host,cookie),true);
  assert.equal(canPracticeSavedDraft(env,host,()=>undefined),false);
  assert.equal(canPracticeSavedDraft(env,host,()=>issue(gate,"studio",Date.now()-31*86400000)),false);
  assert.equal(canPracticeSavedDraft(env,host,()=>issue(gate,"customer")),false);
  for(const wrong of ["www.hellodrop.ai","hellodrop.ai","staging-site.hellodrop.ai","staging.hellodrop.ai","fixture.vercel.app","127.0.0.1:3000"]){
    assert.equal(canPracticeSavedDraft(env,wrong,cookie),false,wrong);
  }
  for(const [key,value] of Object.entries({VERCEL_PROJECT_ID:"other",HD_STUDIO_SETUP:"0",VERCEL_ENV:"production",
    HD_STUDIO_REF:"other",LIVE_PAYMENTS:"on",HELLODROP_ALLOW_SMS:"true",HD_VERIFY_PILOT:"1"})){
    assert.equal(canPracticeSavedDraft({...env,[key]:value},host,cookie),false,key);
  }
});

test("[#562 RD-02] S-3 R-20 T-73 T-74 practice recovers after a dropped poll and rejects stale versions",async()=>{
  const results=[undefined,503,200,401,403,404,200];
  const poll=(revision=2)=>readPractice<{revision:number}>(async()=>{
    const status=results.shift();
    if(!status)throw new TypeError("offline");
    return Response.json({revision},{status});
  },row=>row.revision===2);
  assert.equal((await poll()).state,"retry");
  assert.equal((await poll()).state,"retry");
  assert.deepEqual(await poll(),{state:"ok",row:{revision:2}});
  for(let i=0;i<3;i++)assert.equal((await poll()).state,"stop");
  assert.equal((await poll(3)).state,"stop");
});
