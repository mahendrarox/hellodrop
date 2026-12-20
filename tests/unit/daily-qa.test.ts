import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parse } from "yaml";
// @ts-ignore pure ESM CLI helpers
import { centralDay, eligibleSchedule, resolveTargets, parseUnit, parseE2e, parseLegacyRtm, collectEvidence, sanitizeEvidence, observeDeployment, sanitizeProbe, formatReport, priorDailyReport, assessment, priorAssessment, deltas } from "../../scripts/daily-qa.mjs";

const main = "a".repeat(40), head = "b".repeat(40);
const pr = { number: 373, state: "open", head: { repo: { full_name: "mahendrarox/hellodrop" }, ref: "delivery/issue-372", sha: head } };
const goodGates = Object.fromEntries(["install","typecheck","unit","rtm","build","browser","e2e","rtmReport"].map(k=>[k,"success"]));
const unit = {passed: 426, failed: 0, skipped: 0};
const e2e = {passed:755, failed:0, flaky:0, skipped:6, files:[]};
const raw = {lane:"main",sha:main,gates:goodGates,unit,e2e,legacyRtm:{version:"2.60",total:919,verified:0}};

test("[#374 RD-01] resolve only immutable same-repo open delivery PR head; fail closed", () => {
  assert.deepEqual(resolveTargets(main,373,pr).targets,[{lane:"main",sha:main},{lane:"review",sha:head,pr:373}]);
  for(const wrong of [{...pr,state:"closed"},{...pr,head:{...pr.head,repo:{full_name:"other/fork"}}},{...pr,head:{...pr.head,sha:"main"}},{...pr,head:{...pr.head,ref:"main"}}]) {
    assert.deepEqual(resolveTargets(main,373,wrong).targets,[{lane:"main",sha:main}]);
  }
  assert.throws(()=>resolveTargets("main",373,pr),/Invalid main SHA/);
});
test("[#374 RD-01] collect isolated SHA-bound unit, E2E and legacy RTM, never count missing or red as green", () => {
  const dir=mkdtempSync(join(tmpdir(),"daily-qa-test-"));
  try {
    mkdirSync(join(dir,"test-reports"));mkdirSync(join(dir,"playwright-results"));mkdirSync(join(dir,"docs"));
    writeFileSync(join(dir,"test-reports/unit-junit.xml"),'<testsuites><testsuite tests="5" errors="0" failures="1" skipped="1"/></testsuites>');
    writeFileSync(join(dir,"playwright-results/results.json"),JSON.stringify({stats:{expected:755,unexpected:19,flaky:0,skipped:6},suites:[{file:"tests/e2e/uc194.spec.ts",specs:[{tests:[{status:"unexpected"}]}]}]}));
    writeFileSync(join(dir,"docs/RTM.md"),"| **V2.60** |\n| Cases defined in spec | **919** |\n| **Acceptance-verified** | **0** |");
    assert.throws(()=>collectEvidence("main",main,head,goodGates,dir),/SHA mismatch/);
    const report=collectEvidence("main",main,main,{...goodGates,e2e:"failure"},dir);
    assert.deepEqual(report.unit,{passed:3,failed:1,skipped:1});
    assert.deepEqual(report.e2e,{passed:755,failed:19,flaky:0,skipped:6,files:["uc194.spec.ts"]});
    assert.equal(sanitizeEvidence(report,{lane:"main",sha:main})?.green,false);
    assert.equal(sanitizeEvidence(report,{lane:"main",sha:head}),null);
    assert.equal(sanitizeEvidence(raw,{lane:"main",sha:main})?.green,true);
    for(const incomplete of [{...raw,unit:null},{...raw,e2e:null},{...raw,gates:{...goodGates,build:"skipped"}},{...raw,e2e:{...e2e,passed:0}},{...raw,e2e:{...e2e,flaky:1}}]) assert.equal(sanitizeEvidence(incomplete,{lane:"main",sha:main})?.green,false);
    assert.equal(parseUnit("<testsuites/>"),null);
    assert.equal(parseE2e({stats:{expected:5}}),null);
    assert.equal(parseLegacyRtm("not generated"),null);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
test("[#374 RD-02] hosted observations are GET-only, no redirect, separate SHA and page hints", async () => {
  const calls:any[]=[];
  const observed=await observeDeployment("staging",async (input,init)=>{
    const url=String(input);calls.push([url,init]);
    return url.endsWith("/api/version")?new Response(JSON.stringify({commit:head}),{headers:{"content-type":"application/json"}}):new Response("This Drop has ended");
  });
  assert.equal(observed.version.sha,head); assert.equal(observed.page.hint,"ended-text");
  assert.ok(calls.every(([url,init])=>url.startsWith("https://staging.hellodrop.ai/")&&init.method==="GET"&&init.redirect==="manual"&&!init.headers.authorization));
  const blocked=await observeDeployment("production",async ()=>new Response("login",{status:401}));
  assert.equal(blocked.version.status,"protected");assert.equal(blocked.version.sha,null);
  const bad=await observeDeployment("production",async ()=>new Response("login",{status:200,headers:{"content-type":"text/html"}}));
  assert.equal(bad.version.status,"unknown");
  const report=formatReport({day:"2026-12-19",targets:resolveTargets(main,373,pr).targets,note:"",evidence:{main:raw},probes:{staging:observed,production:blocked},runId:"123"});
  assert.match(report,/staging \| `b{40}` \| review/);assert.match(report,/production \| protected \| unknown/);
  assert.match(report,/V2.60 0\/919 verified.*not v9 coverage/);
  assert.match(report,/review #373.*NOT GREEN/);
});
test("[#374 RD-03] Central schedule handles CST and CDT, and bot day marker deduplicates",()=>{
  const winter=new Date("2026-12-19T16:35:00Z"),summer=new Date("2027-07-01T15:35:00Z");
  assert.equal(centralDay(winter),"2026-12-19");
  assert.equal(eligibleSchedule("schedule","35 16 * * *",winter),true);
  assert.equal(eligibleSchedule("schedule","35 15 * * *",winter),false);
  assert.equal(eligibleSchedule("schedule","35 15 * * *",summer),true);
  assert.equal(eligibleSchedule("schedule","35 16 * * *",summer),false);
  assert.equal(eligibleSchedule("workflow_dispatch","",winter),true);
  assert.equal(eligibleSchedule("push","",winter),false);
  const marker="<!-- hellodrop-daily-qa:2026-12-19 -->";
  assert.equal(priorDailyReport([{user:{login:"github-actions[bot]"},body:marker+"\nreport"}],"2026-12-19"),true);
  assert.equal(priorDailyReport([{user:{login:"someone"},body:marker}],"2026-12-19"),false);
});
test("[#374 RD-03] only main publisher gets issue-write; failed evidence still reaches report",()=>{
  const w=parse(readFileSync(".github/workflows/daily-qa.yml","utf8"));
  assert.deepEqual(Object.keys(w.on).sort(),["schedule","workflow_dispatch"]);
  assert.deepEqual(w.permissions,{});
  assert.deepEqual(w.jobs.test.permissions,{contents:"read"});
  assert.deepEqual(w.jobs.report.permissions,{contents:"read",issues:"write"});
  assert.match(w.jobs.resolve.if,/refs\/heads\/main/);assert.match(w.jobs.report.if,/always\(\).*refs\/heads\/main/);
  assert.equal(w.jobs.report.steps[0].with["persist-credentials"],false);
  assert.equal(w.jobs.test.steps[1].with.ref,"${{ matrix.target.sha }}");
  assert.ok(w.jobs.test.steps.filter((s:any)=>s.run?.includes("npm run test:e2e")||s.run?.includes("npm run test:unit")).every((s:any)=>s["continue-on-error"]===true));
  assert.ok(w.jobs.test.steps.every((s:any)=>!JSON.stringify(s).includes("secrets.")));
  assert.ok(w.jobs.report.steps.every((s:any)=>!JSON.stringify(s).includes("matrix.target.sha")));
});
test("[#374 RD-04] artifact text cannot inject report content, candidates stay deployment-disabled",()=>{
  const malicious={...raw,gates:{...goodGates,unit:"@everyone"},e2e:{...e2e,files:["uc194.spec.ts","@everyone","https://evil.test"]},legacyRtm:{version:"@everyone",total:919,verified:0}};
  const clean=sanitizeEvidence(malicious,{lane:"main",sha:main});
  assert.ok(clean);assert.ok(clean.e2e);assert.equal(clean.green,false);assert.equal(clean.gates.unit,"unknown");assert.deepEqual(clean.e2e.files,["uc194.spec.ts"]);assert.equal(clean.legacyRtm,null);
  const probe=sanitizeProbe({lane:"staging",version:{status:"@everyone",sha:"@everyone"},page:{hint:"@everyone"}},"staging");
  assert.ok(probe);assert.equal(probe.version.status,"unknown");assert.equal(probe.version.sha,null);assert.equal(probe.page.hint,"unknown");
  const report=formatReport({day:"2026-12-19",targets:[{lane:"main",sha:main}],note:"No designated review.",evidence:{main:malicious},probes:{},runId:"1"});
  assert.doesNotMatch(report,/@everyone|evil\.test/);
  assert.match(report,/NOT GREEN/);assert.match(report,/NOT TESTED/);
  assert.equal(JSON.parse(readFileSync("vercel.json","utf8")).git.deploymentEnabled["delivery/issue-374"],false);
});

test("[#374 RD-03] prior bot evidence has conservative deltas; missing evidence cannot clear a prior failure",()=>{
  const targets=[{lane:"main",sha:main}];
  const failed={...raw,gates:{...goodGates,e2e:"failure"}};
  const old=formatReport({day:"2026-12-18",targets,note:"",evidence:{main:failed},probes:{},runId:"1"});
  const previous=priorAssessment([{user:{login:"github-actions[bot]"},body:old,created_at:"2026-12-18"}],"2026-12-19");
  assert.equal(previous["main-regression"],"fail");
  assert.equal(deltas(assessment(targets,{main:raw},{}),previous).find((d:any)=>d.id==="main-regression")?.delta,"FIXED");
  assert.equal(deltas(assessment(targets,{},{}),previous).find((d:any)=>d.id==="main-regression")?.delta,"NOT VERIFIED");
  assert.equal(deltas(assessment(targets,{main:failed},{}),previous).find((d:any)=>d.id==="main-regression")?.delta,"UNCHANGED");
  assert.deepEqual(priorAssessment([{user:{login:"other"},body:old}],"2026-12-19"),{});
});
