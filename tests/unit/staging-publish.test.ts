import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {parse} from "yaml";
import {publishStaging,hosts} from "../../scripts/publish-staging.mjs";
const sha="a".repeat(40), newer="b".repeat(40), repo="mahendrarox/hellodrop";
const project="prj_fixture",pin=createHash("sha256").update(project).digest("hex");
const env={STAGING_AUTO_DEPLOY:"true",STAGING_DEPLOY_TOKEN:"fixture-deploy",STAGING_READ_TOKEN:"fixture-read",STAGING_AUTOMATION:"fixture-protection",
  STAGING_CUSTOMER_SESSION:(Date.now()+600000)+"."+"a".repeat(64),STAGING_STUDIO_SESSION:(Date.now()+600000)+"."+"b".repeat(64),
  STAGING_PROJECT_ID:project,VERCEL_ORG_ID:"team_fixture",GH_TOKEN:"fixture-gh",GITHUB_REPOSITORY:repo,GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_run",GITHUB_REPOSITORY_ID:"123"};
const event={action:"completed",workflow_run:{id:123,event:"push",conclusion:"success",head_branch:"main",head_repository:{full_name:repo},repository:{full_name:repo},head_sha:sha}};
function fixture(mode="ok"){
  const writes:string[]=[], calls:string[]=[], bound=new Map(hosts.map(h=>[h,"dpl_old"]));
  const ready=(id:string)=>({id,projectId:mode==="candidate-project"&&id==="dpl_new"?"prj_other":project,name:"hellodrop-staging",target:mode==="production"&&id==="dpl_new"?"production":null,readyState:"READY",url:"candidate.vercel.app",
    ...(mode==="missing-source"&&id==="dpl_new"?{}:{gitSource:{sha:mode==="wrong-sha"&&id==="dpl_new"?newer:sha,ref:"main"}})});
  let reads=0, aliasReads=0;
  const send=async(url:string,init?:RequestInit)=>{
    calls.push(url);
    const u=new URL(url), path=u.pathname, h=new Headers(init?.headers);
    if(u.hostname==="api.github.com"){
      assert.equal(h.get("authorization"),"Bearer fixture-gh");
      if(path.endsWith("/git/ref/heads/main"))return Response.json({object:{sha:mode==="stale"||((mode==="advance"||mode==="late-advance")&&++reads>=(mode==="advance"?3:4))?newer:sha}});
      if(path.endsWith("/jobs"))return Response.json({jobs:["Typecheck · unit · RTM","Fast feedback · affected mobile Playwright","Public loopback · startup and content","Playwright E2E (mobile-first)","Secret scan (gitleaks)",...Array.from({length:4},(_,i)=>"Playwright shard "+(i+1)+"/4 (mobile and desktop)")].map(name=>({name,conclusion:mode==="red"?"failure":"success"}))});
      return Response.json({...event.workflow_run,path:".github/workflows/ci.yml"});
    }
    if(u.hostname==="candidate.vercel.app"){
      assert.equal(h.has("authorization"),false);assert.equal(h.has("cookie"),false);
      return init?.redirect==="manual"?new Response(null,{status:mode==="exposed"?200:401}):Response.json({environment:"staging",commit:sha});
    }
    assert.equal(u.hostname,"api.vercel.com");
    assert.ok(["Bearer fixture-deploy","Bearer fixture-read"].includes(h.get("authorization")??""));
    assert.equal(h.has("cookie"),false);
    if(init?.method==="POST"){
      assert.equal(h.get("authorization"),"Bearer fixture-deploy");writes.push(path);
      const body=JSON.parse(String(init.body));
      if(path==="/v13/deployments"){
        assert.deepEqual(body,{name:"hellodrop-staging",project,gitSource:{type:"github",repoId:123,ref:"main",sha}});
        return Response.json({id:"dpl_new"});
      }
      assert.equal(path,"/v2/deployments/dpl_new/aliases");
      assert.ok(hosts.includes(body.alias));
      if(mode==="partial"&&body.alias===hosts[1])return new Response(null,{status:500});
      bound.set(body.alias,"dpl_new");return Response.json({alias:body.alias});
    }
    if(path==="/v9/projects/"+project)return Response.json({id:project,name:"hellodrop-staging",link:{type:"github",repoId:123,productionBranch:mode==="main-production"?"main":"reserved-production"}});
    if(path==="/v9/projects/hellodrop"||path==="/v9/projects/hellodrop-studio")return new Response(null,{status:mode==="broad"?200:403});
    if(path==="/v9/projects")return Response.json({projects:[{id:project}]});
    if(path.endsWith("/domains"))return Response.json({domains:[...hosts.map(name=>({name:mode==="public-domain"?"www.hellodrop.ai":name,projectId:project,verified:true})),
      {name:"hellodrop-staging.vercel.app",projectId:mode==="foreign-generated-domain"?"prj_other":project,verified:true}]});
    assert.equal(u.searchParams.get("withGitRepoInfo"),"true");
    const ref=path.split("/").at(-1)!;
    if(mode==="alias-drift"&&ref===hosts[0]&&++aliasReads>1)bound.set(ref,"dpl_drift");
    return Response.json(ready(bound.get(ref)??ref));
  };
  return {send,writes,calls,bound};
}
test("[#531 RD-02] disabled, untrusted, stale, non-green or broad CI cannot issue deployment writes",async()=>{
  for(const mode of ["stale","red","broad","public-domain","foreign-generated-domain","main-production"]){
    const f=fixture(mode);
    if(mode==="stale")assert.deepEqual(await publishStaging(env,event,f.send,async()=>{},pin),{skipped:true});
    else await assert.rejects(publishStaging(env,event,f.send,async()=>{},pin));
    assert.equal(f.writes.length,0);
  }
  for(const patch of [{STAGING_AUTO_DEPLOY:""},{STAGING_AUTO_DEPLOY:"false",STAGING_DEPLOY_TOKEN:""}]){
    const f=fixture();assert.deepEqual(await publishStaging({...env,...patch},event,f.send,async()=>{},pin),{skipped:true});assert.equal(f.calls.length,0);
  }
  for(const key of ["STAGING_DEPLOY_TOKEN","STAGING_READ_TOKEN","STAGING_AUTOMATION","STAGING_CUSTOMER_SESSION","STAGING_STUDIO_SESSION","STAGING_PROJECT_ID","VERCEL_ORG_ID","GH_TOKEN"]){
    const f=fixture();await assert.rejects(publishStaging({...env,[key]:""},event,f.send,async()=>{},pin),/Missing enabled staging configuration/);assert.equal(f.calls.length,0);assert.equal(f.writes.length,0);
  }
  const f=fixture();await assert.rejects(publishStaging(env,{...event,workflow_run:{...event.workflow_run,event:"pull_request"}},f.send,async()=>{},pin));assert.equal(f.calls.length,0);
  const wf=parse(readFileSync(".github/workflows/publish-staging.yml","utf8"));
  assert.deepEqual(wf.on.workflow_run.workflows,["CI"]);assert.equal(wf.on.workflow_dispatch,undefined);
  assert.equal(wf.jobs.publish.environment,"private-staging");assert.equal(wf.concurrency["cancel-in-progress"],false);
  assert.match(wf.jobs.publish.if,/STAGING_AUTO_DEPLOY == 'true'/);
  assert.equal(JSON.parse(readFileSync("vercel.json","utf8")).git.deploymentEnabled,false);
});
test("[#531 RD-03] only exact protected Preview receives two staging aliases; mismatches stop before alias writes",async()=>{
  const good=fixture();
  assert.deepEqual(await publishStaging(env,event,good.send,async()=>{},pin),{deployment:"dpl_new",sha});
  assert.deepEqual(good.writes,["/v13/deployments","/v2/deployments/dpl_new/aliases","/v2/deployments/dpl_new/aliases"]);
  assert.ok([...good.bound.values()].every(id=>id==="dpl_new"));
  for(const mode of ["candidate-project","production","wrong-sha","missing-source","exposed","advance","late-advance","alias-drift"]){
    const f=fixture(mode);await assert.rejects(publishStaging(env,event,f.send,async()=>{},pin));assert.deepEqual(f.writes,["/v13/deployments"]);
  }
  const partial=fixture("partial");await assert.rejects(publishStaging(env,event,partial.send,async()=>{},pin));assert.equal(partial.bound.get(hosts[0]),"dpl_new");assert.equal(partial.bound.get(hosts[1]),"dpl_old");
});
