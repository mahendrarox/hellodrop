import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,mkdirSync,mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {spawnSync} from "node:child_process";
import {parse} from "yaml";
import {checkTrace,reconcile} from "../../scripts/delivery-sync.mjs";

const repo="owner/repo", user={login:"owner"}, remote={full_name:repo};
const head="a".repeat(40), tested="b".repeat(40);
const issue={number:338,state:"open",user,body:"- RD-01: one\n- RD-02: two"};
const route=[{user,body:"Delivery builder: codex\nDelivery claim: delivery/issue-338"}];
const pr={number:339,state:"open",user,base:{ref:"delivery/issue-336",repo:remote},
  head:{ref:"delivery/issue-338",repo:remote,sha:head},
  body:"Delivery issue: #338\nDelivery builder: codex\n[#338 RD-01] [#338 RD-02]"};
const ci=parse(readFileSync(".github/workflows/ci.yml","utf8")).jobs;
const job=ci["delivery-trace"];

test("[#338 RD-01] CI runs on main and supported stacks after failures and keeps the same read-only jobs",()=>{
  assert.match(job.if,/!cancelled\(\)/);
  assert.match(job.if,/github.event_name == 'pull_request'/);
  for(const target of ["main","delivery/issue-","claude/issue-"])assert.ok(job.if.includes("'"+target+"'"));
  assert.deepEqual(job.needs,["gate","e2e"]);
  assert.deepEqual(job.permissions,{contents:"read",issues:"read","pull-requests":"read"});
  const trace=job.steps.find((s:any)=>s.id==="trace");
  assert.match(trace.env.DELIVERY_HEAD,/pull_request.head.sha/);
  assert.match(trace.env.DELIVERY_BASE_SHA,/pull_request.base.sha/);
  assert.ok(ci.gate.steps.find((s:any)=>s.with?.name==="delivery-unit-evidence").if.includes("!cancelled()"));
});

test("[#338 RD-01] stacks require trusted ownership and all mappings without implying a main merge",()=>{
  const main={...pr,base:{...pr.base,ref:"main"}};
  for(const p of [main,pr,{...pr,base:{...pr.base,ref:"claude/issue-336-run-9-1"}}]){
    assert.deepEqual(checkTrace(p,issue,[p],repo,route),[]);
    assert.ok(checkTrace(p,issue,[p],repo,[]).length);
    assert.ok(checkTrace(p,{...issue,state:"closed"},[],repo,route).length);
    assert.ok(checkTrace({...p,body:p.body.replace("[#338 RD-02]","")},issue,[],repo,route).length);
    assert.ok(checkTrace(p,issue,[{...pr,number:999}],repo,route).length);
  }
  for(const base of [{ref:"delivery/issue-336",repo:{full_name:"fork/repo"}},{ref:"delivery/issue-other",repo:remote}]){
    assert.ok(checkTrace({...pr,base},issue,[],repo,route).length);
  }
  const merged={...pr,state:"closed",merged_at:"2026-12-17",merge_commit_sha:tested};
  const result=reconcile({issues:[issue],prs:[merged],repo,ancestors:new Set([tested])});
  assert.notEqual(result.rows[0].stage,"merged");
});

const pass='<testcase name="[#338 RD-01] unit"/>';
const browser=(status="expected",expectedStatus="passed",last="passed")=>({
  projectName:"mobile",status,expectedStatus,results:[{status:last}],
});
function run({body=issue.body,xml=pass,tests=[browser()],trace="success",units="success",omit=false}={}){
  const cwd=mkdtempSync(join(tmpdir(),"trace-"));
  try{
    const dir=join(cwd,"delivery-evidence");
    mkdirSync(join(dir,"unit"),{recursive:true});
    mkdirSync(join(dir,"e2e/playwright-results"),{recursive:true});
    writeFileSync(join(dir,"issue.md"),body);
    writeFileSync(join(dir,"unit/unit-junit.xml"),"<testsuite>"+xml+"</testsuite>");
    if(!omit)writeFileSync(join(dir,"e2e/playwright-results/results.json"),JSON.stringify({
      suites:[{specs:[{title:"[#338 RD-02] browser",tests}]}],
    }));
    const file=join(cwd,"summary.md");
    const r=spawnSync(process.execPath,[resolve("scripts/delivery-report.mjs")],{cwd,encoding:"utf8",
      env:{...process.env,ISSUE_NUMBER:"338",DELIVERY_HEAD:head,GITHUB_SHA:tested,DELIVERY_PR:"339",
        TRACE_RESULT:trace,UNIT_RESULT:units,E2E_RESULT:"success",GITHUB_STEP_SUMMARY:file}});
    const summary=readFileSync(file,"utf8");
    assert.equal(readFileSync(join(dir,"requirements.md"),"utf8"),summary);
    return {code:r.status,summary,err:r.stderr};
  }finally{rmSync(cwd,{recursive:true,force:true});}
}

test("[#338 RD-02] missing, skipped, wrong-issue, failing and ambiguous evidence is rejected",()=>{
  for(const xml of ["",pass.replace("#338","#337"),pass.replace("/>","><skipped/></testcase>"),
      pass+pass.replace("/>","><failure/></testcase>")])assert.equal(run({xml}).code,1);
  for(const tests of [[],[browser("skipped")],[browser("expected","failed","failed")],
    [browser(),browser("unexpected","passed","failed")]])assert.equal(run({tests}).code,1);
  for(const line of ["- RD-01: duplicate","- RD-03:   ","- RD-03 missing colon"]){
    const result=run({body:issue.body+"\n"+line});
    assert.equal(result.code,1);
    assert.match(result.err,/Malformed/);
  }
});

test("[#338 RD-03] summary and downloadable evidence identify each requirement, test, result and revision",()=>{
  const result=run();
  assert.equal(result.code,0,result.err);
  for(const text of ["Issue #338","PR #339",head,tested,"RD-01 | one","RD-02 | two",
    "[#338 RD-01] unit","[#338 RD-02] browser (mobile)","PASS"])assert.ok(result.summary.includes(text),text);
  for(const failure of [{units:"failure"},{trace:"failure"},{omit:true},{xml:""}]){
    const r=run(failure);assert.equal(r.code,1);assert.match(r.summary,/BLOCKED/);
  }
  assert.match(run({xml:""}).summary,/NO TEST/);
  assert.match(run({trace:"failure"}).summary,/linkage reported failure/);
  assert.ok(job.steps.some((s:any)=>s.with?.path?.includes("delivery-evidence/requirements.md")));
});
