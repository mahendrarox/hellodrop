import { spawnSync } from "node:child_process";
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

test("[#374 RD-01] real Node JUnit counts standalone and nested cases once, including a failure and a skip", () => {
  const dir = mkdtempSync(join(tmpdir(), "daily-junit-"));
  try {
    const input = join(dir, "mixed.mjs");
    writeFileSync(input, `import { test, describe } from "node:test";
      test("first -> second", () => {});
      describe("suite", () => {
        test("failure", () => { throw new Error("expected fixture failure"); });
        test.skip("skip", () => {});
        describe("nested", () => { test("other", () => {}); });
      });`);
    const run = spawnSync(process.execPath, ["--test", "--test-reporter=junit", input], {
      env: { NODE_ENV: "test" }, encoding: "utf8", timeout: 15000,
    });
    assert.equal(run.status, 1);
    assert.deepEqual(parseUnit(run.stdout), { passed: 2, failed: 1, skipped: 1 });
    assert.equal(parseUnit(run.stdout.slice(0, run.stdout.lastIndexOf("</testsuites>"))), null);
    const current = readFileSync("docs/RTM.md","utf8");
    const prior = parseLegacyRtm(current);
    assert.ok(prior);
    const next = parseLegacyRtm(current.replace(/\*\*V[0-9.]+\*\*/i,"**v9**"));
    assert.deepEqual(next,{ ...prior, version: "9" });
    assert.equal(sanitizeEvidence({ ...raw, legacyRtm: next },{lane:"main",sha:main})?.green,true);
    assert.equal(sanitizeEvidence({ ...raw, legacyRtm: null },{lane:"main",sha:main})?.green,false);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test("[#374 RD-01] [#374 RD-04] separate collectors take gate outcomes and artifact IDs only from their own job", () => {
  const jobs = parse(readFileSync(".github/workflows/daily-qa.yml","utf8")).jobs;
  for (const [lane, source] of [["main","test"], ["review","review"]]) {
    const producer = jobs[source], collector = jobs["collect_"+lane];
    assert.deepEqual(collector.needs,["resolve",source]);
    assert.equal(collector.env.QA_LANE,lane);
    for (const key of ["gates","artifact","actual"]) {
      assert.equal(collector.env[key==="actual" ? "QA_ACTUAL_SHA" : "QA_"+key.toUpperCase()], "${{ needs."+source+".outputs."+key+" }}");
    }
    assert.equal(producer.outputs.artifact,"${{ steps.raw.outputs.artifact-id }}");
    for (const gate of Object.keys(goodGates)) {
      assert.ok(producer.outputs.gates.includes("steps."+(gate==="rtmReport"?"rtm_report":gate)+".outcome"));
    }
    assert.equal(producer.env,undefined);
    assert.deepEqual(producer.permissions,{contents:"read"});
    const steps = producer.steps;
    const end = steps.findIndex((step:any)=>step.id==="rtm_report");
    assert.ok(end>0);
    assert.deepEqual(steps.slice(end+1).map((s:any)=>s.uses),["actions/upload-artifact@v4"]);
    assert.equal(steps.at(-1).run,undefined);
    assert.ok(steps.every((s:any)=>!s.run?.includes("daily-qa.mjs")));
    assert.equal(collector.steps[0].with.ref,"${{ github.sha }}");
    assert.equal(collector.steps.find((s:any)=>s.id==="download").with["artifact-ids"],"${{ env.QA_ARTIFACT }}");
    assert.equal(collector.steps.at(-1).run,"node scripts/daily-qa.mjs collect");
    assert.deepEqual(collector.permissions,{contents:"read"});
  }
  assert.ok(jobs.report.steps.every((s:any)=>!s.uses?.includes("download-artifact")));
  assert.equal(jobs.resolve.outputs.note,"${{ steps.snapshot.outputs.note }}");
  assert.equal(jobs.report.steps.at(-1).env.QA_NOTE,"${{ needs.resolve.outputs.note }}");
});

// Exercise the actual CLI in a fresh process with no inherited credentials or network.
function cli(cmd:string, env:Record<string,string>={}) {
  const dir=mkdtempSync(join(tmpdir(),"qa-cli-"));
  try {
    const output=join(dir,"out"), mock=join(dir,"mock.mjs");
    writeFileSync(output,"");
    writeFileSync(mock,`globalThis.fetch = async (url,opts) => {
      const u=new URL(url);
      if (u.hostname==="staging.hellodrop.ai" || u.hostname==="www.hellodrop.ai") {
        if (opts.method!=="GET" || opts.redirect!=="manual") throw Error("Unsafe probe");
        if (u.pathname==="/api/version") return Response.json({
          commit:u.hostname==="staging.hellodrop.ai" ? process.env.STAGE_SHA : process.env.GITHUB_SHA
        });
        if (u.pathname==="/d/fuzzys-taco-shop-drop-1") return new Response("This Drop has ended");
        throw Error("Unexpected probe path");
      }
      if (u.pathname.endsWith("/pulls/373")) return Response.json(${JSON.stringify(pr)});
      if (!u.pathname.endsWith("/issues/109/comments")) throw Error("Unexpected endpoint");
      if (opts.method==="POST") {
        console.log("POST",JSON.parse(opts.body).body);
        return Response.json({}, {status:process.env.REJECT_POST ? 403 : 201});
      }
      const page=u.searchParams.get("page");
      console.log("GET",page);
      if(page==="1") return Response.json(Array(100).fill({}));
      if(page!=="2") throw Error("Unexpected page");
      return Response.json(process.env.DUP ? [{user:{login:"github-actions[bot]"},body:"<!-- hellodrop-daily-qa:2026-12-19 -->"}] : []);
    };`);
    const r=spawnSync(process.execPath,["--import",mock,"scripts/daily-qa.mjs",cmd],{
      encoding:"utf8",timeout:15000,
      env:{NODE_ENV:"test",GITHUB_REF:"refs/heads/main",GITHUB_REPOSITORY:"mahendrarox/hellodrop",GH_TOKEN:"offline-fixture",
        GITHUB_OUTPUT:output,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_RUN_ID:"42",GITHUB_SHA:main,
        QA_TARGETS:JSON.stringify([{lane:"main",sha:main}]),QA_MAIN:JSON.stringify(raw),QA_DAY:"2026-12-19",...env},
    });
    const outputs=Object.fromEntries(readFileSync(output,"utf8").trim().split("\n").map(line=>{
      const sep=line.indexOf("=");return [line.slice(0,sep),line.slice(sep+1)];
    }));
    return { ...r, outputs };
  } finally { rmSync(dir,{recursive:true,force:true}); }
}

test("[#374 RD-02] probe job outputs survive the publish CLI with the correct served revisions",()=>{
  const QA_TARGETS=JSON.stringify(resolveTargets(main,"373",pr).targets);
  for (const [stage,relationship] of [[head,"review"],["c".repeat(40),"other commit"]] as const) {
    const probe=cli("probe",{STAGE_SHA:stage});
    assert.equal(probe.status,0,probe.stderr);
    const QA_PROBES=probe.outputs.probes;
    const observed=JSON.parse(QA_PROBES);
    assert.equal(sanitizeProbe(observed.staging,"production"),null);
    assert.deepEqual(sanitizeProbe(observed.staging,"staging"),observed.staging);
    const report=cli("publish",{QA_TARGETS,QA_PROBES,QA_REVIEW:JSON.stringify({...raw,lane:"review",sha:head})});
    assert.equal(report.status,0,report.stderr);
    assert.ok(report.stdout.includes("| staging | `"+stage+"` | "+relationship+" | observed (200) | ended-text |"));
    assert.ok(report.stdout.includes("| production | `"+main+"` | main | observed (200) | ended-text |"));
    for (const lane of ["staging","production"]) assert.ok(report.stdout.includes("| "+lane+"-version | Observed/pass |"));
  }
});

test("[#374 RD-01] retain safe failed and flaky spec names without requiring a UC prefix",()=>{
  const files=["tests/e2e/staging-journey.spec.ts","test\\checkout_mobile.spec.ts","@bad.spec.ts","a".repeat(97)+".spec.ts","a..b.spec.ts"];
  const summary=parseE2e({stats:{expected:0,unexpected:4,flaky:1,skipped:0},
    suites:[{specs:files.map((file,i)=>({file,tests:[{status:i===1?"flaky":"unexpected"}]}))}]});
  assert.ok(summary);
  const expected=["checkout_mobile.spec.ts","staging-journey.spec.ts"];
  assert.deepEqual(summary.files,expected);
  const clean=sanitizeEvidence({...raw,e2e:{...summary,files:[...summary.files,"../forged.spec.ts"]}},{lane:"main",sha:main});
  assert.ok(clean?.e2e);
  assert.deepEqual(clean.e2e.files,expected);
  assert.equal(clean.green,false);
});

test("[#374 RD-01] [#374 RD-03] resolve is opt-in and publish paginates, deduplicates and reports failures",()=>{
  const empty=cli("resolve",{DAILY_QA_REVIEW_PR:""});
  assert.equal(empty.status,0);
  assert.equal(empty.outputs.review,"[]");
  assert.equal(empty.outputs.note,"No designated open review PR");
  assert.deepEqual(JSON.parse(cli("resolve",{DAILY_QA_REVIEW_PR:"373"}).outputs.review),[{lane:"review",sha:head,pr:373}]);
  const missing=cli("resolve",{DAILY_QA_REVIEW_PR:"invalid"}).outputs;
  const report=cli("publish",{QA_NOTE:missing.note});
  assert.equal(report.status,0,report.stderr);
  assert.match(report.stdout,/GET 1\nGET 2\nPOST /);
  assert.match(report.stdout,/Designated PR unavailable or invalid/);
  assert.equal(report.stdout.match(/POST /g)?.length,1);
  assert.doesNotMatch(cli("publish",{DUP:"true"}).stdout,/POST/);
  const blocked=cli("publish",{GITHUB_REF:"refs/heads/delivery/issue-374"});
  assert.equal(blocked.status,1);
  assert.doesNotMatch(blocked.stdout,/GET|POST/);
  const failed=cli("publish",{REJECT_POST:"yes"});
  assert.equal(failed.status,1);
  assert.match(failed.stderr,/GitHub API HTTP 403/);
  const absent=cli("publish",{QA_MAIN:""});
  assert.equal(absent.status,1);
  assert.match(absent.stdout,/POST [\s\S]*NOT GREEN/);
});

test("[#374 RD-01] [#374 RD-04] forged green results cannot override a failed runner gate",()=>{
  const dir=mkdtempSync(join(tmpdir(),"qa-red-"));
  try {
    for(const folder of ["test-reports","playwright-results","docs"]) mkdirSync(join(dir,folder));
    writeFileSync(join(dir,"test-reports/unit-junit.xml"),'<testsuites><testcase name="green"/></testsuites>');
    writeFileSync(join(dir,"playwright-results/results.json"),JSON.stringify({stats:{expected:1,unexpected:0,flaky:0,skipped:0},suites:[]}));
    writeFileSync(join(dir,"docs/RTM.md"),readFileSync("docs/RTM.md"));
    writeFileSync(join(dir,"qa-evidence.json"), JSON.stringify({...raw,lane:"review",sha:head}));
    const env={QA_TARGET:dir,QA_LANE:"review",QA_ACTUAL_SHA:head,QA_EXPECTED_SHA:head,QA_ARTIFACT:"987",
      QA_GATES:JSON.stringify({...goodGates,unit:"failure"}),QA_DOWNLOAD:"success",QA_RESULT:"success"};
    const audit=cli("collect",env);
    assert.equal(audit.status,0,audit.stderr);
    const e=JSON.parse(audit.outputs.evidence);
    assert.equal(e.unit.passed,1);
    assert.equal(e.gates.unit,"failure");
    assert.equal(e.green,false);
    const sent=cli("publish",{QA_TARGETS:JSON.stringify(resolveTargets(main,373,pr).targets),QA_REVIEW:JSON.stringify(e)});
    assert.equal(sent.status,1);assert.match(sent.stdout,/review #373.*NOT GREEN/);
    assert.match(sent.stdout,/candidate-reported counts/);
    const missing=cli("collect",{...env,QA_GATES:JSON.stringify(goodGates),QA_DOWNLOAD:"failure"});
    assert.equal(JSON.parse(missing.outputs.evidence).green,false);
  } finally {rmSync(dir,{recursive:true,force:true});}
});
