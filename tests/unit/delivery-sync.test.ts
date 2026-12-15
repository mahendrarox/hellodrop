import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { primaryIssue, checkTrace, externalClaimState, reconcile, labelPlan, applyPlan, report, pages, ownerRoute, parseReceipt, verifyReceipt } from "../../scripts/delivery-sync.mjs";

const repo = "owner/repo", main = "a".repeat(40), old = "b".repeat(40), head = "c".repeat(40);
const owner = {login:"owner"};
const issue = (number = 280, labels: string[] = [], body = "- RD-01: proof") => ({number,labels,body,state:"open",user:owner});
const pr = (number = 281, issueNo = 280) => ({number,title:"Implementation (Issue #"+issueNo+")",body:"Delivery issue: #"+issueNo+"\n[#"+issueNo+" RD-01]",state:"open",user:owner,base:{ref:"main"},head:{ref:"delivery/issue-"+issueNo,repo:{full_name:repo},sha:head},merged_at:null as string|null,merge_commit_sha:null as string|null});
const claim = (n = 280) => ({user:owner,body:"Delivery builder: chatgpt\nDelivery claim: delivery/issue-"+n});
const merged = () => ({...pr(),state:"closed",merged_at:"2026-12-14T00:00:00Z",merge_commit_sha:old});
const ancestors = new Set([main,old]);
const snap = (issues = [issue()], prs = [pr()], extra = {}) => reconcile({issues,prs,ancestors,repo,...extra});

test("[#280 RD-01] audit distinguishes primary merge ancestry from incidental references",()=>{
  const r=snap([issue(280,["ready-for-review"]),issue(279)],[merged(),{...pr(282,279),body:"mentions #280",title:"no direct link",head:{...pr().head,ref:"other"}}]);
  assert.equal(r.rows[0].stage,"merged"); assert.ok(r.rows[0].flags.includes("legacy review label after merge"));
  assert.equal(r.rows[1].stage,"backlog"); assert.deepEqual(r.unlinked,[282]);
  assert.equal(snap([issue()],[{...merged(),merge_commit_sha:head}]).rows[0].stage,"backlog");
});
test("[#280 RD-02] priority remains independent and only lifecycle labels are reconciled",()=>{
  const row=snap([issue(280,["priority:now","delivery:building","approved-task"])],[merged()]).rows[0];
  assert.equal(row.priority,"now"); assert.equal(row.stage,"merged");
  assert.deepEqual(labelPlan(row).remove,["delivery:building"]);
  assert.ok(labelPlan(row).add.includes("delivery:merged"));
  assert.equal(snap([issue(280,["priority:now","priority:next"])],[]).rows[0].priority,"unassigned");
});
test("[#280 RD-03] explicit unambiguous primary issue and every RD mapping required",()=>{
  assert.equal(primaryIssue({...pr(),body:"Delivery issue: #279"}),null);
  assert.equal(primaryIssue({...pr(),title:"text #280",body:"[#280 RD-01]",head:{...pr().head,ref:"other"}}),null);
  assert.deepEqual(checkTrace(pr(),issue(),[pr()],repo,[claim()]),[]);
  assert.ok(checkTrace(pr(),undefined,[pr()],repo).length);
  assert.ok(checkTrace({...pr(),body:"Delivery issue: #280"},issue(),[pr()],repo,[claim()]).some(e=>e.includes("RD-01")));
  assert.ok(checkTrace({...pr(),head:{...pr().head,repo:{full_name:"fork/repo"}}},issue(),[],repo,[claim()]).length);
});
test("[#280 RD-04] actual event projections and API mutations are idempotent",async()=>{
  const build=snap([issue(280,["approved-task","building"])],[],{builds:new Map([[280,"active"]])}).rows[0];
  assert.equal(build.stage,"building");
  const review=snap().rows[0]; assert.equal(review.stage,"review");
  const row=snap([issue(280,["delivery:review"])],[merged()]).rows[0];
  const calls: unknown[][]=[];
  await applyPlan(async (...args: unknown[])=>{calls.push(args);},row);
  assert.deepEqual(calls,[["POST","/issues/280/labels",{labels:["delivery:merged","delivery:exception"]}],["DELETE","/issues/280/labels/delivery%3Areview"]]);
  const settled={...row,labels:["delivery:merged","delivery:exception"]};
  const repeatCalls: unknown[][]=[]; await applyPlan(async (...args: unknown[])=>{repeatCalls.push(args);},settled); assert.equal(repeatCalls.length,0);
});
test("[#280 RD-05] abandoned, duplicate, superseded and conflicting evidence detected",()=>{
  const r=snap([issue(280,["building"]),issue(279,[],"Supersedes: #280")],[],{builds:new Map([[280,"ended"]])});
  assert.equal(r.rows[0].stage,"blocked");
  assert.ok(r.rows[0].flags.some((x:string)=>x.includes("superseded")));
  assert.ok(r.rows[0].flags.includes("abandoned build"));
  assert.equal(snap([issue()],[pr(),pr(282)]).rows[0].stage,"blocked");
  assert.equal(snap([issue()],[],{builds:new Map([[280,"conflict"]])}).rows[0].stage,"blocked");
});
test("[#280 RD-06] existing RD reader refuses skipped and accepts executed test case",()=>{
  const dir=mkdtempSync(join(tmpdir(),"delivery-rd-"));
  try {
    const body=join(dir,"issue.md"), xml=join(dir,"unit.xml");
    writeFileSync(body,"- RD-01: proof\n");
    const run=()=>spawnSync(process.execPath,["scripts/rd-evidence.mjs","--issue","280","--body",body,"--junit",xml],{encoding:"utf8"});
    writeFileSync(xml,'<testsuite><testcase name="[#280 RD-01] fixture"><skipped/></testcase></testsuite>');
    assert.equal(run().status,1);
    writeFileSync(xml,'<testsuite><testcase name="[#280 RD-01] fixture"/></testsuite>');
    assert.equal(run().status,0);
  } finally {rmSync(dir,{recursive:true,force:true});}
});
test("[#280 RD-07] founder report separates priority, lifecycle, commits and exceptions",()=>{
  const md=report(snap([issue(280,["priority:next","ready-for-review"])],[merged()]),main);
  assert.ok(md.includes("| #280 (open) | next | merged | 281 | "+old));
  assert.ok(md.includes("legacy review label after merge")); assert.ok(md.includes("unverified"));
});
test("[#280 RD-08] owner route and same-issue claim reject conflicting or unauthorized builders",()=>{
  assert.equal(ownerRoute([{...claim(),user:{login:"stranger"}}],280,repo),null);
  assert.equal(ownerRoute([claim(),{user:owner,body:"Delivery builder: none"}],280,repo),null);
  assert.ok(checkTrace(pr(),issue(),[],repo).length);
  assert.ok(checkTrace(pr(),issue(280,["approved-task"]),[],repo,[claim()]).length);
  assert.ok(checkTrace(pr(),issue(),[pr(282)],repo,[claim()]).length);
  const cp={...pr(),head:{...pr().head,ref:"claude/issue-280-run-10-1"},user:{login:"claude[bot]"}};
  assert.deepEqual(checkTrace(cp,issue(280,["approved-task"]),[],repo),[]);
});
test("[#280 RD-09] CI and merge cannot prove live; receipt must bind current deployment and artifact",()=>{
  assert.equal(snap([issue()],[merged()],{runs:[{head_sha:head,conclusion:"success",id:9}]}).rows[0].stage,"merged");
  const receipt=parseReceipt({user:owner,body:"Delivery verified: production "+main+" deployment=1 run=2 artifact=3"},280,repo);
  const proof={issue:issue(),merge:old,deployment:{id:1,sha:main,environment:"production"},status:{state:"success"},run:{id:2,path:".github/workflows/delivery-acceptance.yml",head_sha:main,head_branch:"main",head_repository:{full_name:repo},conclusion:"success"},artifact:{id:3,expired:false,workflow_run:{id:2},name:"delivery-acceptance-280-production-"+main},ancestors,repo};
  assert.equal(verifyReceipt(receipt,proof),true);
  assert.equal(verifyReceipt(receipt,{...proof,artifact:{...proof.artifact,expired:true}}),false);
  assert.equal(verifyReceipt(receipt,{...proof,deployment:{...proof.deployment,id:4}}),false);
  assert.equal(verifyReceipt(receipt,{...proof,run:{...proof.run,path:".github/workflows/ci.yml"}}),false);
  assert.equal(snap([issue()],[merged()],{receipts:new Map([[280,["staging"]]])}).rows[0].stage,"staging-verified");
});
test("[#280 RD-10] only delivery labels change; no approval, issue close or dispatch",async()=>{
  const row=snap([issue(280,["approved-task","ready-for-review","priority:now","delivery:review"])],[merged()]).rows[0];
  const calls: unknown[][]=[];
  await applyPlan(async (...a: unknown[])=>{calls.push(a);},row);
  assert.ok(calls.length);
  assert.ok(calls.every(c=>String(c[1]).startsWith("/issues/280/labels")));
  assert.ok(!JSON.stringify(calls).includes("approved-task")); assert.ok(!JSON.stringify(calls).includes("priority:now"));
  assert.deepEqual(labelPlan({...row,state:"closed"}),{add:[],remove:[]});
});
test("[#280 RD-01] paginated audit reads every page and fails closed on malformed response",async()=>{
  const first=Array.from({length:100},(_,i)=>i);
  const paths: string[]=[];
  const result=await pages(async (_m: string,p: string)=>{paths.push(p);return paths.length===1?first:[100];},"/issues?state=all");
  assert.equal(result.length,101); assert.ok(paths[1].endsWith("page=2"));
  await assert.rejects(()=>pages(async()=>({error:"incomplete"}),"/issues"));
});

test("[#280 RD-04] retained external branch after squash merge cannot resurrect Building",()=>{
  const i=issue(), p=merged(), b={name:p.head.ref,commit:{sha:p.head.sha}};
  const args={issue:i,branch:b,prs:[p],ancestors,route:{builder:"chatgpt",at:"2026-12-14T00:00:00Z"},commit:{commit:{committer:{date:"2026-12-14T00:00:00Z"}}},repo,now:Date.parse("2026-12-14T01:00:00Z")};
  assert.equal(externalClaimState(args),"settled");
  const r=snap([i],[p],{builds:new Map([[280,"settled"]]),routes:new Map([[280,args.route]])});
  assert.equal(r.rows[0].stage,"merged");
  assert.equal(externalClaimState({...args,branch:{...b,commit:{sha:main}}}),"active");
  assert.equal(externalClaimState({...args,issue:issue(280,["approved-task"])}),"conflict");
});

test("[#280 RD-06] latest exact-head failure or pending run never reports historical success as current",()=>{
  const prior={id:1,head_sha:head,conclusion:"success"};
  const failed=snap([issue()],[pr()],{runs:[prior,{id:2,head_sha:head,conclusion:"failure"}]}).rows[0];
  assert.equal(failed.stage,"blocked"); assert.equal(failed.ciRun,null);
  assert.ok(failed.flags.includes("latest exact-head CI failed"));
  const pending=snap([issue()],[pr()],{runs:[prior,{id:3,head_sha:head,conclusion:null}]}).rows[0];
  assert.equal(pending.ciRun,null);
  assert.equal(snap([issue()],[pr()],{runs:[prior]}).rows[0].ciRun,1);
});
