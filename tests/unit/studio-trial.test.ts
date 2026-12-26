import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {trialTarget,selectedTrial,validTrial} from "../../lib/drops/studio-trial";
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
