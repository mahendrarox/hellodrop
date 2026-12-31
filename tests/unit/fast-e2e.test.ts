import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import { changedFiles, selectFastSpecs, listSpecs, makePlan, playwrightArgs, executeFast } from "../../scripts/fast-e2e.mjs";

const root=resolve(import.meta.dirname,"../..");
const a="tests/e2e/uc302-p1a-face.spec.ts",b="tests/e2e/uc305-p1b-sheets.spec.ts",c="tests/e2e/uc306-p1c-navigation.spec.ts";
const legacy="tests/e2e/uc295-f1a.spec.ts",remind="tests/e2e/uc260-remind-me.spec.ts",homeRemind="tests/e2e/uc266-home-remind-me.spec.ts";
const fresh="tests/e2e/uc400-new-checkout.spec.ts";
const available=[a,b,c,legacy,remind,homeRemind,fresh];

test("[#310 RD-01] direct changed specs plus related surfaces, deterministic unique selection, future slices",()=>{
  assert.deepEqual(selectFastSpecs(["app/p1a-preview/face.tsx",b,fresh,"public/p1a-fixtures/thali.webp"],available).specs,[a,b,c,fresh]);
  assert.deepEqual(selectFastSpecs(["lib/alerts/reminders.ts"],available).specs,[remind,homeRemind]);
  assert.deepEqual(selectFastSpecs(["app/api/legacy-claim/route.ts"],available).specs,[legacy]);
  assert.deepEqual(selectFastSpecs([fresh,fresh],available).specs,[fresh]);
  assert.deepEqual(selectFastSpecs(["app/p1a-preview/face.tsx"],[legacy]).specs,[legacy]); // phase not present yet
  assert.deepEqual(selectFastSpecs(["docs/readme.md"],available).specs,[legacy,a]);
  assert.deepEqual(selectFastSpecs(["tests/e2e/uc999-deleted.spec.ts"],available).specs,[legacy,a]);
  assert.deepEqual(selectFastSpecs([], [fresh]).specs,[fresh]);
  assert.throws(()=>selectFastSpecs([],["tests/e2e/not-a-spec.ts","../uc123-evil.spec.ts"]),/at least one/);
});

test("[#310 RD-01] [#310 RD-04] real git diff: push, PR, first-push fallback, unavailable or untrusted base",()=>{
  const cwd=mkdtempSync(join(tmpdir(),"fast-e2e-git-"));
  const git=(...args:string[])=>execFileSync("git",args,{cwd,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  try{
    mkdirSync(join(cwd,"tests/e2e"),{recursive:true});
    git("init","--initial-branch=main");
    git("config","user.name","Fixture");
    git("config","user.email","fixture@example.invalid");
    writeFileSync(join(cwd,legacy),"baseline");
    git("add",".");git("commit","-m","base");
    const base=git("rev-parse","HEAD");
    git("update-ref","refs/remotes/origin/main",base);
    git("checkout","-b","delivery/test");
    writeFileSync(join(cwd,fresh),"new");
    writeFileSync(join(cwd,"notes.txt"),"note");
    git("add",".");git("commit","-m","change");
    const want=["notes.txt",fresh];
    assert.deepEqual(changedFiles({before:base},cwd),{paths:want,source:"push before"});
    assert.deepEqual(changedFiles({pull_request:{base:{sha:base}}},cwd),{paths:want,source:"PR base"});
    assert.deepEqual(changedFiles({before:"0".repeat(40)},cwd),{paths:want,source:"merge base with main"});
    assert.deepEqual(changedFiles({before:"--option"},cwd),{paths:want,source:"merge base with main"});
    assert.deepEqual(makePlan({before:base},cwd).specs,[fresh]);
    assert.deepEqual(listSpecs(cwd),[legacy,fresh]);
    git("update-ref","-d","refs/remotes/origin/main");
    assert.deepEqual(changedFiles({before:"0".repeat(40)},cwd),{paths:[],source:"no available base; smoke fallback"});
    assert.deepEqual(makePlan({},cwd).specs,[legacy]);
  }finally{rmSync(cwd,{recursive:true,force:true});}
});

test("[#310 RD-01] [#310 RD-02] [#310 RD-04] exact regex filters, actual npm command and nonzero exit propagation",()=>{
  const args=playwrightArgs([a,b]);
  assert.deepEqual(args.slice(0,4),["run","test:e2e","--","--project=mobile-chromium"]);
  assert.equal(args[4],"tests/e2e/uc302-p1a-face\\.spec\\.ts$");
  assert.match("/runner/project/"+a,new RegExp(args[4]));
  assert.doesNotMatch("/runner/project/"+a+".bak",new RegExp(args[4]));
  assert.doesNotMatch("/runner/project/tests/e2e/uc302-p1a-faceXspecXts",new RegExp(args[4]));
  assert.throws(()=>playwrightArgs([]),/Invalid or empty/);
  assert.throws(()=>playwrightArgs(["--grep-invert"]));
  assert.throws(()=>playwrightArgs(["tests/e2e/uc302-evil;echo.spec.ts"]));
  const mock=((cmd:string,argv:string[],options:any)=>{
    assert.equal(cmd,"npm");assert.deepEqual(argv,args);assert.equal(options.shell,false);assert.equal(options.stdio,"inherit");
    return {status:7};
  }) as unknown as typeof spawnSync;
  assert.equal(executeFast([a,b],root,mock),7);
  assert.equal(executeFast([a,b],root,(()=>({status:null})) as unknown as typeof spawnSync),1);
  assert.throws(()=>executeFast([a,b],root,(()=>({error:new Error("spawn error")})) as unknown as typeof spawnSync),/spawn error/);
});

test("[#310 RD-02] [#310 RD-03] independent read-only fast lane with separate artifact, full gate unchanged",()=>{
  const ci:any=parse(readFileSync(join(root,".github/workflows/ci.yml"),"utf8"),{strict:true});
  assert.deepEqual(ci.on.push.branches,["**"]);
  assert.deepEqual(ci.on.pull_request,{branches:["**"],types:["opened","synchronize","reopened","edited"]});
  const fast=ci.jobs["fast-feedback"];
  assert.equal(fast.needs,undefined);
  assert.deepEqual(fast.permissions,{contents:"read"});
  assert.equal(fast.steps[0].with["persist-credentials"],false);
  assert.equal(fast.steps.find((s:any)=>s.name==="Run affected mobile E2E").run,"node scripts/fast-e2e.mjs");
  assert.equal(fast.steps.find((s:any)=>s.name==="Run affected mobile E2E").env.CI,"true");
  assert.ok(fast.steps.some((s:any)=>s.run==="npx playwright install --with-deps chromium"));
  const artifact=fast.steps.find((s:any)=>s.uses==="actions/upload-artifact@v4");
  assert.equal(artifact.with.name,"playwright-fast-feedback");
  assert.match(artifact.with.path,/playwright-results\//);
  assert.doesNotMatch(JSON.stringify(fast),/secrets\.|continue-on-error|delivery-rd-evidence|LIVE_PAYMENTS/);
  const full=ci.jobs.e2e;
  const shards=ci.jobs["e2e-shard"];
  const publicRelease=ci.jobs["public-release"];
  assert.deepEqual(full.needs,["public-release","e2e-shard"]);
  assert.equal(shards.needs,undefined);
  assert.equal(publicRelease.needs,undefined);
  assert.equal(shards.strategy["fail-fast"],false);
  assert.deepEqual(shards.strategy.matrix.shard,[1,2,3,4]);
  const fullCommand=shards.steps.find((s:any)=>s.name==="Run E2E shard").run;
  assert.equal(fullCommand,"npm run test:e2e -- --shard=${{ matrix.shard }}/4 --reporter=blob");
  assert.doesNotMatch(fullCommand,/--project|--grep|continue-on-error/);
  assert.match(publicRelease.steps.find((s:any)=>s.name==="Prove startup guards refuse unsafe config (built server)").run,/node scripts\/verify-startup-refusal\.mjs/);
  const required=full.steps.find((s:any)=>s.name==="Require every shard and the public verification");
  assert.deepEqual(required.env,{SHARDS:"${{ needs.e2e-shard.result }}",PUBLIC:"${{ needs.public-release.result }}"});
  assert.match(required.run,/test "\$SHARDS" = success/);
  assert.match(required.run,/test "\$PUBLIC" = success/);
  assert.ok(full.steps.find((s:any)=>s.with?.name==="playwright-report"));
  assert.deepEqual(ci.jobs["delivery-trace"].needs,["gate","e2e"]);
  assert.ok(ci.jobs["delivery-trace"].steps.find((s:any)=>s.with?.name==="playwright-report"));
  assert.ok(ci.jobs["delivery-trace"].steps.find((s:any)=>s.with?.name==="delivery-unit-evidence"));
  assert.doesNotMatch(JSON.stringify(ci.jobs["delivery-trace"]),/playwright-fast-feedback/);
  assert.ok(ci.jobs.gate.steps.find((s:any)=>s.run==="npm run typecheck"));
  assert.ok(ci.jobs.gate.steps.find((s:any)=>s.run==="npm run test:unit"));
  assert.ok(ci.jobs.gate.steps.find((s:any)=>s.run==="npm run rtm:check"));
  assert.ok(ci.jobs.secrets.steps.find((s:any)=>s.name==="Scan working tree"));
  const config=readFileSync(join(root,"tests/e2e/playwright.config.ts"),"utf8");
  assert.match(config,/name: "mobile-chromium"/);
  assert.match(config,/name: "desktop-chromium"/);
  assert.match(config,/LIVE_PAYMENTS: "off"/);
  assert.match(config,/DEALSPRO_ENV: "staging"/);
});
