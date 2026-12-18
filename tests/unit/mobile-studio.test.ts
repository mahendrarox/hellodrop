import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {nextPickup,type Run} from "../../lib/studio/planner";
import {emptyPractice,applyPractice} from "../../lib/studio/review";
import {acceptsBoard,mobileHost} from "../../lib/studio/preview-guard";
const host="hellodrop-staging-unit-dealspros-projects.vercel.app";
const env={VERCEL_ENV:"preview",VERCEL_URL:host,HELLODROP_MOBILE_REVIEW:"rehearsal-v1",
  VERCEL_GIT_COMMIT_REF:"review/v9-commerce-through-322",HELLODROP_ENV:"staging"};
const now="2030-01-06T12:30:00.000Z";
const input=()=>({request:randomUUID(),name:"Biryani Family Tray",description:"Chicken and rice",
  includes:"Biryani, Raita",allergens:["milk"],price:"25",processing:"1.03",quantity:25,prep:90,media:"biryani",
  ...nextPickup(now)});
const ref=(r:Run)=>({id:r.id,version:r.version,revision:r.revision});
test("[#296 RD-03] N-10 O-13 private mobile review refuses production, other deployments, other branches and cross-origin writes",()=>{
  const url="https://"+host;
  assert.ok(mobileHost(host,env));
  for(const bad of [{VERCEL_ENV:"production"},{VERCEL_GIT_COMMIT_REF:"main"},{HELLODROP_ENV:"production"},
    {HELLODROP_MOBILE_REVIEW:undefined},{LIVE_PAYMENTS:"owner_only"},{DEALSPRO_ENV:"production"},{HELLODROP_ALLOW_SMS:"true"}])
    assert.equal(mobileHost(host,{...env,...bad}),false);
  for(const name of ["staging.hellodrop.ai","studio.hellodrop.ai","hellodrop-studio-test-dealspros-projects.vercel.app",host+".example.com"])
    assert.equal(mobileHost(name,{...env,VERCEL_URL:name}),false);
  const req=(headers:Record<string,string>={},method="POST")=>new Request(url,{method,headers:{
    host,origin:url,"content-type":"application/json","x-studio-request":"mobile",...headers}});
  assert.ok(acceptsBoard(req(),env));
  assert.equal(acceptsBoard(req({},"GET"),env),false);
  const invalidHeaders:Record<string,string>[]=[{origin:"https://other.example"},{"sec-fetch-site":"cross-site"},{"x-studio-request":""},{"content-type":"text/plain"}];
  for(const h of invalidHeaders)
    assert.equal(acceptsBoard(req(h),env),false);
});
test("[#296 RD-03] O-2 N-3 O-9 rehearsal retries, stale devices, forged actions and removal",()=>{
  const form=input(),b=applyPractice(emptyPractice(),"save",form,now),one=ref(b.runs[0]);
  assert.equal(applyPractice(b,"save",form,now),b);
  assert.throws(()=>applyPractice(b,"save",{...input(),approved:true},now),/Unexpected/);
  assert.throws(()=>applyPractice(b,"decide",{...one,expected:122},now),/confirmation/);
  assert.throws(()=>applyPractice(b,"publish",one,now));
  const c=applyPractice(b,"simulate",one,now);
  assert.throws(()=>applyPractice(c,"save",{...input(),...one},now),/changed/);
  const d=applyPractice(c,"remove",ref(c.runs[0]),now);
  assert.equal(d.runs.length,0);
  assert.deepEqual(d.history.map(h=>h.event),["save","simulate","remove"]);
  assert.equal(applyPractice(d,"save",form,now),d);
});
test("[#344 RD-02] R-20 T-73 R-2 pricing, safety margin and practice-only decisions",()=>{
  const create=(price:string)=>{
    const b=applyPractice(emptyPractice(),"save",{...input(),price},now);
    return applyPractice(b,"simulate",ref(b.runs[0]),now);
  };
  const negative=create("5");
  assert.throws(()=>applyPractice(negative,"decide",{...ref(negative.runs[0]),expected:-178},now),/loses money/);
  const b=create("25");
  assert.throws(()=>applyPractice(b,"decide",{...ref(b.runs[0]),expected:123},now),/contribution/);
  const c=applyPractice(b,"decide",{...ref(b.runs[0]),expected:122},now);
  assert.ok(c.runs[0].approved);
  const d=applyPractice(c,"save",{...input(),...ref(c.runs[0]),quantity:20},now);
  assert.ok(d.runs[0].approved);
  const e=applyPractice(d,"save",{...input(),...ref(d.runs[0]),quantity:20,price:"28"},now);
  assert.ok(!e.runs[0].confirmed&&!e.runs[0].approved);
  assert.notEqual(e.runs[0].version,d.runs[0].version);
});
