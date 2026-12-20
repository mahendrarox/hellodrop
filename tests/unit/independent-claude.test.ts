import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { parse } from "yaml";
import { args, collect, identify, modelOptions, publish, render, reportParts, targets, verifyFiles } from "../../scripts/independent-claude.mjs";

const wf = parse(readFileSync(".github/workflows/independent-claude.yml","utf8"));
const repo = {full_name:"mahendrarox/hellodrop"};
const head = "a".repeat(40);
const who = {login:"mahendrarox"};
const claim = {user:who,body:"Delivery builder: codex\nDelivery claim: delivery/issue-352"};
const findings = [{severity:"P1", location:"app/page.tsx:9", evidence:"wrong time", fix:"test both states"}];
const report = {summary:"#352 RD-01 clock", criteria:{"RD-01":"FAIL"}, findings, verdict:"REQUEST_CHANGES"};

function fixture() {
  const pr = {number:356, user:who, state:"open", draft:true, title:"Clock (#352)",
    body:"Delivery issue: #352\nDelivery builder: codex\n[#352 RD-01]",
    head:{sha:head,ref:"delivery/issue-352",repo},base:{sha:"b".repeat(40),ref:"main",repo},
    additions:1,deletions:1,changed_files:1};
  const issue = {number:352, title:"Clock",state:"open",labels:[] as {name:string}[],body:"- RD-01: Clock"};
  const reviews:object[] = [], comments = [claim], posts:object[] = [];
  const files = [{filename:"app/page.tsx",status:"modified",patch:"@@ -1 +1 @@\n-old\n+new",additions:1,deletions:1}];
  async function get(url:string, data?:object) {
    if (data) {
      assert.equal(url,"/pulls/356/reviews");
      posts.push(data);
      return {state:"COMMENTED",commit_id:head};
    }
    switch(url.split("?")[0]) {
      case "/pulls/356": return pr;
      case "/issues/352": return issue;
      case "/issues/352/comments": return comments;
      case "/pulls/356/reviews": return reviews;
      case "/pulls/356/files": return files;
      case "/actions/runs": return {workflow_runs:[]};
      default: throw Error("Unexpected read");
    }
  }
  return {pr, issue, comments, reviews, files, get, posts};
}

test("[#369 RD-01] open, draft, synchronize, edits, reopen and stacked deliveries",async()=>{
  assert.deepEqual(wf.on.pull_request_target.types,["opened","synchronize","reopened","edited","ready_for_review"]);
  assert.deepEqual(targets("pull_request_target",{number:356,pull_request:{head:{sha:head}}}),[356]);
  for (const base of ["main","delivery/issue-351"]) {
    const f=fixture();
    f.pr.base.ref=base;
    assert.equal((await collect(f.get,356,head))?.identity.id,352);
  }
});

test("[#369 RD-01] forks, ineligible authors, revoked claims and builder conflicts",async()=>{
  for (const mutate of [
    (f:ReturnType<typeof fixture>)=>{ f.pr.head.repo={full_name:"fork/hellodrop"}; },
    (f:ReturnType<typeof fixture>)=>{ f.pr.user={login:"other"}; },
    (f:ReturnType<typeof fixture>)=>{ f.pr.head.ref="claude/issue-352-run-1-1"; },
    (f:ReturnType<typeof fixture>)=>{ f.comments.push({user:who,body:"Delivery builder: none"}); },
    (f:ReturnType<typeof fixture>)=>{ f.comments[0]={...claim,user:{login:"other"}}; }
  ]) {
    const f=fixture(); mutate(f);
    assert.equal(await identify(f.get,356,head),null);
  }
  const f=fixture();
  f.issue.labels.push({name:"approved-task"});
  await assert.rejects(identify(f.get,356,head));
  f.pr.body="Delivery issue: #555";
  await assert.rejects(identify(f.get,356,head));
});

test("[#369 RD-02] trusted checkout, separated credentials and no executable PR input",()=>{
  assert.deepEqual(wf.permissions,{});
  for(const job of [wf.jobs.review,wf.jobs.publish]){
    assert.equal(job.permissions.contents,"read");
    assert.equal(job.steps[0].with.ref,"refs/heads/main");
    assert.equal(job.steps[0].with["persist-credentials"],false);
    assert.match(job.steps[0].uses,/^actions\/checkout@[0-9a-f]{40}$/);
    for(const step of job.steps) assert.doesNotMatch(step.run ?? "",/\$\{\{|git checkout|npm ci|eval /);
  }
  assert.equal(wf.jobs.review.permissions["pull-requests"],"read");
  assert.equal(wf.jobs.publish.permissions["pull-requests"],"write");
  assert(!JSON.stringify(wf.jobs.publish).includes("secrets."));
  assert(!JSON.stringify(wf.jobs.review.steps.at(-1)).includes("github.token"));
  assert(args.includes("--strict-mcp-config") && args.includes("--disable-slash-commands"));
  assert.equal(args[args.indexOf("--tools")+1],"");
  const opts=modelOptions("/isolated",{CLAUDE_CODE_OAUTH_TOKEN:"test",GH_TOKEN:"no",ANTHROPIC_API_KEY:"no"});
  assert(!opts.shell && !("GH_TOKEN" in opts.env) && !("ANTHROPIC_API_KEY" in opts.env));
  assert.equal(opts.env.CLAUDE_CODE_OAUTH_TOKEN,"test");
  assert.throws(()=>modelOptions("/isolated",{}));
  assert.throws(()=>modelOptions("/isolated",{ANTHROPIC_API_KEY:"dummy",CLAUDE_REVIEW_ALLOW_API:"true"}));
  assert.throws(()=>modelOptions("/isolated",{CLAUDE_CODE_OAUTH_TOKEN:"  ",ANTHROPIC_API_KEY:"dummy"}));
  assert.deepEqual(wf.jobs.review.steps.at(-1).env,{
    CLAUDE_CODE_OAUTH_TOKEN:"${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}"
  });
  assert.doesNotMatch(JSON.stringify(wf),/ANTHROPIC_API_KEY|CLAUDE_REVIEW_ALLOW_API/);
  const f=fixture();
  assert.throws(()=>verifyFiles(f.pr,[]));
  assert.throws(()=>verifyFiles(f.pr,[{...f.files[0],patch:"+partial"}]));
});

test("[#369 RD-03] post one SHA-bound COMMENT only, neutralize mentions and reject invalid verdicts",async()=>{
  const f=fixture();
  const item=await collect(f.get,356,head);
  assert.ok(item);
  const {identity,marker}=item;
  assert.throws(()=>render(identity,marker,{...report,verdict:"PASS"}));
  assert.throws(()=>render(identity,marker,{...report,criteria:{}}));
  assert.throws(()=>render(identity,marker,{...report,findings:[{...findings[0],severity:"P9"}]}));
  const body=render(identity,marker,{...report,summary:"@claude\n</details>"});
  assert(!body.includes("@claude") && !body.includes("</details>"));
  assert(await publish(f.get,{...item,report}));
  assert.deepEqual(f.posts,[{event:"COMMENT",commit_id:head,body:render(identity,marker,report)}]);
  f.reviews.push({state:"COMMENTED",user:{login:"github-actions[bot]"},commit_id:head,body});
  assert.equal(await publish(f.get,{...item,report}),false);
  assert.equal(f.posts.length,1);
});

test("[#369 RD-03] advancing main keeps the reviewed snapshot and never bills a second review",async()=>{
  const f=fixture();
  const item=await collect(f.get,356,head);
  assert.ok(item);
  const reviewedBase=f.pr.base.sha;
  f.pr.base.sha="c".repeat(40);
  assert(await publish(f.get,{...item,report}));
  const body=render(item.identity,item.marker,report);
  assert.ok(body.includes(reviewedBase));
  assert.deepEqual(f.posts,[{event:"COMMENT",commit_id:head,body}]);
  f.reviews.push({state:"COMMENTED",user:{login:"github-actions[bot]"},commit_id:head,body});
  f.pr.base.sha="e".repeat(40);
  assert.equal(await collect(f.get,356,head),null);
  assert.equal(await publish(f.get,{...item,report}),false);
  assert.equal(f.posts.length,1);
});

test("[#369 RD-01] [#369 RD-03] skip receipt edits but recheck a changed target or criterion",async()=>{
  const f=fixture();
  const item=await collect(f.get,356,head);
  assert.ok(item);
  f.reviews.push({state:"COMMENTED",user:{login:"github-actions[bot]"},commit_id:head,
    body:render(item.identity,item.marker,report)});
  f.pr.title="Clarified title (#352)";
  f.pr.body+=" CI passed. Receipt updated.";
  assert.equal(await collect(f.get,356,head),null);
  f.pr.base.ref="delivery/issue-351";
  await assert.rejects(publish(f.get,{...item,report}),/CONTEXT_CHANGED/);
  assert.ok(await collect(f.get,356,head));
  f.pr.base.ref="main";
  f.pr.body+="\n- RD-01: New acceptance condition";
  assert.ok(await collect(f.get,356,head));
  assert.equal(f.posts.length,0);
});

test("[#369 RD-03] stale SHA, changed requirements or reassignment invalidate pending review",async()=>{
  const f=fixture();
  const item={...await collect(f.get,356,head),report};
  f.pr.head.sha="d".repeat(40);
  assert.equal(await publish(f.get,item),false);
  f.pr.head.sha=head;
  f.issue.body+=" changed";
  await assert.rejects(publish(f.get,item));
  f.comments.length=0;
  assert.equal(await publish(f.get,item),false);
  assert.equal(f.posts.length,0);
});

test("[#369 RD-04] activation batch and replay are ordered, validated and serialized",()=>{
  assert.deepEqual(wf.on.push,{branches:["main"],paths:[".github/claude-review-backfill.json"]});
  assert.equal(wf.concurrency.queue,"max");
  assert.equal(wf.concurrency["cancel-in-progress"],false);
  for (const event of ["push","workflow_dispatch"]) {
    const queue=targets(event,{});
    assert.deepEqual(queue.slice(0,3),[356,357,358]);
    assert.deepEqual(queue.slice(3),[373,375]);
    assert.deepEqual(targets(event,{},[356,357,358]),[356,357,358]);
    assert.throws(()=>targets(event,{},[356,357,358,373,373]));
    assert.throws(()=>targets(event,{},[356,357,358,373,375,379]));
    assert.throws(()=>targets(event,{},[358,357,356]));
  }
  assert.deepEqual(targets("workflow_dispatch",{inputs:{pr:"375"}}),[375]);
  assert.deepEqual(targets("pull_request_target",{number:373,pull_request:{head:{sha:head}}}),[373]);
  assert.deepEqual(targets("workflow_dispatch",{inputs:{pr:"357"}}),[357]);
  assert.throws(()=>targets("workflow_dispatch",{inputs:{pr:"357; echo bad"}}));
  assert.throws(()=>targets("issue_comment",{}));
});

test("[#369 RD-04] five long reviews reach the publisher without truncating or reordering",()=>{
  const reports=targets("push",{}).map((n:number)=>({n,body:"x".repeat(23500)}));
  const parts=reportParts(reports);
  assert(parts.every(s=>s.length>0 && s.length<128*1024));
  assert.deepEqual(JSON.parse(Buffer.from(parts.join(""),"base64").toString()),reports);
  assert.throws(()=>reportParts(["x".repeat(200000)]));
  assert.equal(wf.jobs.review.outputs.continuation,"${{ steps.analyze.outputs.continuation }}");
  assert.equal(wf.jobs.publish.steps.at(-1).env.CONTINUATION,"${{ needs.review.outputs.continuation }}");
});

test("[#369 RD-02] [#369 RD-04] staged runner isolates Claude, handles auth failure and preserves batch order",t=>{
  const dir = mkdtempSync(join(tmpdir(),"independent-review-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const bin = join(dir,"reviewer/node_modules/.bin");
  mkdirSync(bin,{recursive:true});
  const jobs = [356,357,358].map(n=>({identity:{n,id:n-4,head,base:head,ids:["RD-01"]},
    marker:"test",packet:{title:"untrusted $(exit 3)",n}}));
  writeFileSync(join(dir,"independent-review.json"),JSON.stringify(jobs));
  const envelope = {type:"result",subtype:"success",is_error:false,result:JSON.stringify(report)};
  writeFileSync(join(bin,"claude"),`#!${process.execPath}
    const fs=require("node:fs");
    const input=fs.readFileSync(0,"utf8");
    const packet=JSON.parse(input.split("UNTRUSTED PACKET\\n").at(-1));
    if (packet.n===357) {
      console.error("never-log-this",process.env.CLAUDE_CODE_OAUTH_TOKEN);
      process.exit(1);
    }
    if (process.env.CLAUDE_CODE_OAUTH_TOKEN==="invalid-json") {
      console.log("malformed-never-log-this");
      process.exit(0);
    }
    if (process.env.GH_TOKEN || process.env.GITHUB_OUTPUT || process.cwd()!==process.env.HOME ||
        !input.includes("Build Spec v9") || packet.title!=="untrusted $(exit 3)" ||
        process.argv.includes("untrusted $(exit 3)")) process.exit(1);
    console.log(JSON.stringify(${JSON.stringify(envelope)}));
  `,{mode:0o700});
  function run(token:string,reason:string){
    const out=join(dir,token || "empty");
    const child=spawnSync(process.execPath,["scripts/independent-claude.mjs","analyze"],{stdio:"pipe",encoding:"utf8",
      env:{NODE_ENV:"test",GITHUB_REPOSITORY:repo.full_name, RUNNER_TEMP:dir, GH_TOKEN:"fake",GITHUB_OUTPUT:out,
        CLAUDE_CODE_OAUTH_TOKEN:token,ANTHROPIC_API_KEY:"dummy",CLAUDE_REVIEW_ALLOW_API:"true"}});
    assert.equal(child.status,0);
    assert.ok(child.stderr.includes(reason),child.stderr);
    assert.doesNotMatch(child.stderr+child.stdout,/never-log-this|invalid-json|untrusted|stub|dummy/);
    const encoded=readFileSync(out,"utf8").trim().slice("reports=".length);
    return JSON.parse(Buffer.from(encoded,"base64").toString());
  }
  const result=run("stub","CLI_EXIT");
  assert.equal(result[0].identity.n,356);
  assert.deepEqual(result[1],{failed:357});
  assert.equal(result[2].identity.n,358);
  assert.deepEqual(run("","TOKEN_MISSING"),jobs.map(j=>({failed:j.identity.n})));
  assert.deepEqual(run("invalid-json","INVALID_JSON"),jobs.map(j=>({failed:j.identity.n})));
});

// Use the real three entry points. Neither the network nor Claude is available
// to these tests. The publisher can write only to the local posts file.
function offlineRunner(dir:string) {
  const init=join(dir,"mock-api.mjs");
  writeFileSync(init, `
    import fs from "node:fs";
    const root=process.env.RUNNER_TEMP;
    if(process.env.TEST_DEADLINE){
      const start=Date.now();
      Date.now=()=>start+(fs.existsSync(root+"/slow")?60*60_000:0);
    }
    const fixtures=JSON.parse(fs.readFileSync(root+"/fixtures.json"));
    const seen=new Set();
    globalThis.fetch=async (url,options)=>{
      const path=new URL(url).pathname.split("/hellodrop/")[1];
      const [,id,part]=path.split("/");
      if(path==="actions/runs") return Response.json({workflow_runs:[]});
      const f=fixtures[id];
      if(!f || f.refused) return new Response("never-log-this",{status:403});
      if(options.method==="POST"){
        const post=JSON.parse(options.body);
        if(part!=="reviews" || post.event!=="COMMENT" || post.commit_id!==f.pr.head.sha) throw Error("bad post");
        fs.appendFileSync(root+"/posts",id+"\\n");
        return Response.json({state:"COMMENTED",commit_id:post.commit_id});
      }
      if(part) return Response.json(f[part]);
      if(path.startsWith("issues/")) return Response.json(f.issue);
      if(seen.has(id) && f.changed) f.pr.head.sha="e".repeat(40);
      seen.add(id);
      return Response.json(f.pr);
    };
  `);
  const fixtures:Record<number,ReturnType<typeof fixture> & {refused?:boolean,changed?:boolean}>={};
  for(const n of [356,357,358,373,375]){
    const f=fixture();
    const id=n>=373 ? n-1 : n-4;
    f.pr.number=n;
    f.pr.title="Review (#"+id+")";
    f.pr.body=f.pr.body.replaceAll("352",String(id))+"\nnever-log-this";
    f.pr.head.ref="delivery/issue-"+id;
    f.issue.number=id;
    f.comments[0]={user:who,body:claim.body.replace("352",String(id))};
    fixtures[n]=fixtures[id]=f;
  }
  function run(mode:string,env:Record<string,string>={},event:object={}) {
    writeFileSync(join(dir,"fixtures.json"),JSON.stringify(fixtures));
    writeFileSync(join(dir,"event"),JSON.stringify(event));
    writeFileSync(join(dir,"outputs"),"");
    const child=spawnSync(process.execPath,["--import",init,"scripts/independent-claude.mjs",mode],{
      encoding:"utf8",env:{NODE_ENV:"test",GITHUB_REPOSITORY:repo.full_name,GITHUB_EVENT_NAME:"push",
        GITHUB_EVENT_PATH:join(dir,"event"),RUNNER_TEMP:dir,GITHUB_OUTPUT:join(dir,"outputs"),
        GH_TOKEN:"secret-test-value",CLAUDE_CODE_OAUTH_TOKEN:"fake-credential",...env}});
    const logs=child.stderr+child.stdout;
    const output=readFileSync(join(dir,"outputs"),"utf8");
    assert.doesNotMatch(logs+output,/never-log-this|fake-credential|secret-test-value/);
    return {logs,output,status:child.status};
  }
  return {fixtures,run};
}

test("[#369 RD-04] skipped and all-failed batches serialize without an installer or credential",t=>{
  const dir=mkdtempSync(join(tmpdir(),"empty-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const {fixtures,run}=offlineRunner(dir);
  const steps=wf.jobs.review.steps;
  assert.equal(steps.at(-2).if,"steps.collect.outputs.pending == 'true'");
  assert.equal(steps.at(-1).id,"analyze");
  assert.equal(steps.at(-1).if,undefined);
  const ids=[356,357,358,373,375];
  for(const failed of [false,true]){
    for(const n of ids) fixtures[n].refused=failed;
    const collected=failed?run("collect"):run("collect",{GITHUB_EVENT_NAME:"pull_request_target"},
      {number:373,pull_request:{head:{sha:"b".repeat(40)}}});
    assert.equal(collected.status,0);
    assert.equal(collected.output.trim(),"pending=false");
    if(!failed) assert.match(collected.logs,/SUPERSEDED/);
    const res=run("analyze",{CLAUDE_CODE_OAUTH_TOKEN:""});
    assert.equal(res.status,0,res.logs);
    const encoded=res.output.trim().slice("reports=".length);
    assert.deepEqual(JSON.parse(Buffer.from(encoded,"base64").toString()),failed?ids.map(n=>({failed:n})):[]);
    const pub=run("publish",{REPORTS:encoded});
    assert.equal(pub.status,failed?1:0);
    if(failed) for(const n of ids) assert.match(pub.logs,new RegExp(n+".*PRIOR_STAGE_FAILED"));
    assert.throws(()=>readFileSync(join(dir,"posts")),/ENOENT/);
  }
  assert.equal(run("publish",{REPORTS:""}).status,1);
});

test("[#369 RD-04] batch deadline preserves completed reviews and refuses further CLI calls",t=>{
  const dir=mkdtempSync(join(tmpdir(),"deadline-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const {run}=offlineRunner(dir);
  assert.equal(modelOptions(dir,{CLAUDE_CODE_OAUTH_TOKEN:"fake"},1234).timeout,1234);
  const bin=join(dir,"reviewer/node_modules/.bin");
  mkdirSync(bin,{recursive:true});
  const slow=join(dir,"slow");
  writeFileSync(join(bin,"claude"),`#!${process.execPath}
    require("node:fs").readFileSync(0,"utf8");
    require("node:fs").appendFileSync(${JSON.stringify(slow)},"called");
    console.log(JSON.stringify({type:"result",subtype:"success",is_error:false,result:JSON.stringify(${JSON.stringify(report)})}));
  `,{mode:0o700});
  assert.equal(run("collect").status,0);
  const res=run("analyze",{TEST_DEADLINE:"1"});
  assert.equal(res.status,0,res.logs);
  assert.equal(readFileSync(slow,"utf8"),"called");
  assert.doesNotMatch(res.logs,/356.*failed/,res.logs);
  const pub=run("publish",{REPORTS:res.output.trim().slice("reports=".length)});
  assert.equal(pub.status,1);
  for(const n of [357,358,373,375]){
    assert.match(res.logs,new RegExp(n+".*BATCH_DEADLINE"));
    assert.match(pub.logs,new RegExp(n+".*PRIOR_STAGE_FAILED"));
  }
  assert.equal(readFileSync(join(dir,"posts"),"utf8"),"356\n");
});

test("[#369 RD-01] [#369 RD-04] failures and skips have distinct safe codes and ineligible backfill fails",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"collector-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const {fixtures:f,run}=offlineRunner(dir);
  f[356].pr.body="Delivery issue: #999";
  f[357].issue.labels.push({name:"approved-task"});
  f[358].files[0].patch="";
  f[373].issue.body+="x".repeat(300001);
  f[375].changed=true;
  const bad=run("collect");
  assert.equal(bad.status,0);
  for(const code of ["LINKAGE_AMBIGUOUS","ASSIGNMENT_CONFLICT","DIFF_INCOMPLETE","DIFF_TOO_LARGE","REVISION_CHANGED"])
    assert.ok(bad.logs.includes(code),bad.logs);
  const next=offlineRunner(dir);
  next.fixtures[358].refused=true;
  next.fixtures[357].comments.length=0;
  const eligible=next.fixtures[356];
  const marker=(await identify(eligible.get,356,head))?.marker;
  eligible.reviews.push({user:{login:"github-actions[bot]"},state:"COMMENTED",commit_id:head,body:marker});
  const skipped=next.run("collect");
  for(const code of ["API_REFUSED","INELIGIBLE","ALREADY_REVIEWED"])
    assert.ok(skipped.logs.includes(code),skipped.logs);
  const items=JSON.parse(readFileSync(join(dir,"independent-review.json"),"utf8"));
  assert.deepEqual(items.map((i:{failed?:number,identity?:{n:number}})=>i.failed??i.identity?.n),[357,358,373,375]);
  assert.deepEqual(items[0],{failed:357});
  const stale=next.run("collect",{GITHUB_EVENT_NAME:"pull_request_target"},
    {number:373,pull_request:{head:{sha:"b".repeat(40)}}});
  assert.match(stale.logs,/SUPERSEDED/);
});

test("[#369 RD-02] [#369 RD-03] [#369 RD-04] padded response fails one PR and publishes siblings in order",t=>{
  const dir=mkdtempSync(join(tmpdir(),"oversize-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const {fixtures,run}=offlineRunner(dir);
  const bin=join(dir,"reviewer/node_modules/.bin");
  mkdirSync(bin,{recursive:true});
  writeFileSync(join(bin,"claude"),`#!${process.execPath}
    const input=require("node:fs").readFileSync(0,"utf8");
    const n=JSON.parse(input.split("UNTRUSTED PACKET\\n").at(-1)).identity.n;
    const model=${JSON.stringify(report)};
    model.extra=n===357?"x".repeat(300000):"never-log-this";
    model.findings[0].extra="never-log-this";
    console.log(JSON.stringify({type:"result",subtype:"success",is_error:false,result:JSON.stringify(model)}));
  `,{mode:0o700});
  assert.equal(run("collect").status,0);
  const result=run("analyze");
  assert.equal(result.status,0,result.logs);
  assert.match(result.logs,/357.*REPORT_TOO_LARGE/);
  const encoded=result.output.trim().slice("reports=".length);
  const raw=Buffer.from(encoded,"base64").toString();
  assert.doesNotMatch(raw,/extra|never-log-this/);
  assert.deepEqual(JSON.parse(raw)[1],{failed:357});
  const pub=run("publish",{REPORTS:encoded});
  assert.equal(pub.status,1);
  assert.match(pub.logs,/357.*PRIOR_STAGE_FAILED/);
  assert.equal(readFileSync(join(dir,"posts"),"utf8"),"356\n358\n373\n375\n");
  fixtures[356].comments.length=0;
  const first=JSON.parse(raw)[0];
  const replay=run("publish",{REPORTS:Buffer.from(JSON.stringify([first])).toString("base64")});
  assert.equal(replay.status,1);
  assert.match(replay.logs,/356.*INELIGIBLE/);
  assert.equal(readFileSync(join(dir,"posts"),"utf8"),"356\n358\n373\n375\n");
});
