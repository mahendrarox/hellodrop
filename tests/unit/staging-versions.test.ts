import {test} from "node:test";
import assert from "node:assert/strict";
import {buildIdentity, verifyStagingVersions} from "../../lib/release/version";

const A="a".repeat(40), B="b".repeat(40);

test("[#426 RD-01] S-3 T-34 only valid build metadata may leave the server",()=>{
  const env={HELLODROP_ENV:"staging",VERCEL_GIT_COMMIT_SHA:A,VERCEL_PROJECT_ID:"private",
    VERCEL_GIT_COMMIT_REF:"internal",STRIPE_SECRET_KEY:"hidden"};
  assert.deepEqual(buildIdentity(env),{environment:"staging",commit:A});
  assert.deepEqual(buildIdentity({...env,DEALSPRO_ENV:"production",VERCEL_GIT_COMMIT_SHA:"short"}),
    {environment:null,commit:null});
  assert.deepEqual(buildIdentity({}),{environment:null,commit:null});
  assert.deepEqual(buildIdentity({DEALSPRO_ENV:"production",VERCEL_GIT_COMMIT_SHA:B}),{environment:"production",commit:B});
});

test("[#426 RD-02] [#426 RD-03] S-3 T-34 verify two independent direct identities [#531 RD-01] against deployment A",async()=>{
  const seen:string[]=[];
  await verifyStagingVersions(A,async(url,opts)=>{
    seen.push(String(url));assert.equal(opts?.redirect,"error");assert.equal(opts?.cache,"no-store");
    return Response.json({environment:"staging",commit:A});
  });
  assert.deepEqual(seen,["staging-site","staging-studio"].map(h=>"https://"+h+".hellodrop.ai/api/version"));
  for(const bad of [Response.redirect("https://staging-site.hellodrop.ai/api/version"),
    Response.json({commit:A,environment:"production"}),Response.json({commit:B,environment:"staging"}),
    Response.json({commit:null,environment:"staging"}),Response.json({commit:A,environment:"staging",branch:"unexpected"})]){
    await assert.rejects(verifyStagingVersions(A,async u=>String(u).includes("staging-studio.")
      ?bad:Response.json({environment:"staging",commit:A})),/staging-studio/);
  }
  let calls=0;
  await assert.rejects(verifyStagingVersions("abc",async()=>{calls++;return Response.json({})}),/full deployment commit/);
  assert.equal(calls,0);
});

import { protectedSmoke } from "../../lib/release/protected-smoke";
import { readFileSync } from "node:fs";
import { parse } from "yaml";

test("[#541 RD-01] S-3 S-4 T-34 the release inventory distinguishes configured and serving projects",()=>{
  const guide=readFileSync("docs/DEPLOY.md","utf8");
  assert.ok(guide.includes("| www.hellodrop.ai | hellodrop | hellodrop-studio production"));
  assert.ok(guide.includes("| hellodrop.ai | hellodrop | HTTP 308 to www.hellodrop.ai"));
  for(const host of ["staging-site","staging-studio"])
    assert.ok(guide.includes("| "+host+".hellodrop.ai | hellodrop-staging |"));
  assert.ok(guide.includes("Never use a preview as a public rollback"));
});

test("[#541 RD-02] S-3 S-4 T-34 reject both public projects before the first staging probe",async()=>{
  const env={EXPECTED_COMMIT:A,DEPLOYMENT_ID:"dpl_fixture",STAGING_PROJECT_ID:"prj_test",VERCEL_ORG_ID:"team_test",
    STAGING_READ_TOKEN:"test-read",STAGING_AUTOMATION:"test-protection",
    STAGING_CUSTOMER_SESSION:(Date.now()+600000)+"."+"a".repeat(64),
    STAGING_STUDIO_SESSION:(Date.now()+600000)+"."+"b".repeat(64)};
  for(const forbidden of ["hellodrop","hellodrop-studio"]){
    for(const target of [env.DEPLOYMENT_ID,"staging-site.hellodrop.ai","staging-studio.hellodrop.ai"]){
      for(const field of ["name","id"]){
        let encountered=false;
        await assert.rejects(protectedSmoke(env,async(url,init)=>{
          const u=new URL(url), headers=new Headers(init?.headers);
          assert.equal(u.hostname,"api.vercel.com");
          assert.equal(headers.has("cookie"),false);
          assert.equal(headers.has("x-vercel-protection-bypass"),false);
          const drift=u.pathname.endsWith("/"+target);
          if(drift)encountered=true;
          return Response.json({id:env.DEPLOYMENT_ID,readyState:"READY",target:null,meta:{githubCommitSha:A},
            projectId:drift&&field==="id"?"prj_"+forbidden.replace("-",""):env.STAGING_PROJECT_ID,
            name:drift&&field==="name"?forbidden:"hellodrop-staging"});
        }),/Stale or wrong staging deployment/);
        assert.ok(encountered);
      }
    }
  }
});

test("[#425 RD-01] S-3 T-34 protected smoke binds deployment, versions, credentials and sessions",async()=>{
  const env={EXPECTED_COMMIT:A,DEPLOYMENT_ID:"dpl_fixture",STAGING_PROJECT_ID:"prj_test",VERCEL_ORG_ID:"team_test",
    STAGING_READ_TOKEN:"test-read",STAGING_AUTOMATION:"test-protection",
    STAGING_CUSTOMER_SESSION:(Date.now()+600000)+"."+"a".repeat(64),
    STAGING_STUDIO_SESSION:(Date.now()+600000)+"."+"b".repeat(64)};
  function run(mode:string){
    let reads=0;
    return protectedSmoke(env,async(url,init)=>{
      if(init?.redirect==="manual"){
        assert.ok(["https://staging-site.hellodrop.ai/api/version","https://staging-studio.hellodrop.ai/api/version"].includes(url));
        assert.equal(init.headers,undefined);
        return new Response(null,{status:mode==="exposed"?200:401});
      }
      assert.equal(init?.redirect,"error");
      const u=new URL(url), h=new Headers(init?.headers);
      if(u.hostname==="api.vercel.com"){
        reads++;
        assert.equal(h.get("authorization"),"Bearer test-read");
        assert.equal(h.has("cookie"),false);
        return Response.json({id:mode==="stale"&&reads===6?"dpl_other":env.DEPLOYMENT_ID,
          projectId:mode==="wrong"?"prj_wrong":env.STAGING_PROJECT_ID,
          name:mode==="name"?"unrelated":"hellodrop-staging",readyState:mode==="building"?"BUILDING":"READY",target:mode==="production"?"production":null,
          meta:{githubCommitSha:mode==="commit"?B:A}});
      }
      assert.equal(h.has("authorization"),false);
      assert.equal(h.get("x-vercel-protection-bypass"),"test-protection");
      if(u.pathname==="/api/simulation"){
        assert.equal(h.has("cookie"),false);
        return new Response(null,{status:mode==="data"?200:401});
      }
      if(u.pathname==="/api/version"){
        assert.equal(h.has("cookie"),false);
        return Response.json({commit:A,environment:"staging"});
      }
      const html=(text:string)=>new Response(text,{headers:{"content-type":"text/html"}});
      const login=html('<form action="/access" method="post">');
      if(!h.has("cookie"))return mode==="ungated"?html("HelloDrop"):login;
      const studio=u.hostname.startsWith("staging-studio.");
      if(h.get("cookie")===(studio?"__Host-hd-stage-customer="+env.STAGING_CUSTOMER_SESSION:"__Host-hd-stage-studio="+env.STAGING_STUDIO_SESSION))
        return mode==="cross"?html("HelloDrop"):login;
      assert.equal(h.get("cookie"),studio?
        "__Host-hd-stage-studio="+env.STAGING_STUDIO_SESSION:"__Host-hd-stage-customer="+env.STAGING_CUSTOMER_SESSION);
      if(mode==="redirect")return Response.redirect("https://example.invalid");
      return mode==="signin"?login:mode==="generic"?html("HelloDrop"):html(studio?'data-testid="studio-nav"':'data-testid="p1a-shell"');
    });
  }
  await run("valid");
  for(const mode of ["wrong","stale","production","commit","signin","redirect","ungated","name","building","exposed","cross","generic","data"])await assert.rejects(run(mode));
  await assert.rejects(protectedSmoke({...env,STAGING_AUTOMATION:""}),/inputs/);
  await assert.rejects(protectedSmoke({...env,STAGING_READ_TOKEN:""}),/inputs/);
  await assert.rejects(protectedSmoke({...env,STAGING_STUDIO_SESSION:(Date.now()-1000)+"."+"b".repeat(64)}),/inputs/);
  for(const file of ["staging-smoke","daily-drift"]){
    const workflow=parse(readFileSync(".github/workflows/"+file+".yml","utf8"));
    const job=workflow.jobs.smoke??workflow.jobs.drift;
    assert.equal(job.steps.find((s:{uses?:string})=>s.uses?.startsWith("actions/checkout")).with.ref,"refs/heads/main");
    assert.ok(job.steps.some((s:{run?:string})=>s.run?.endsWith("scripts/smoke.ts --protected")));
    if(file==="staging-smoke"){
      assert.ok(workflow.on.workflow_dispatch.inputs.deployment_id.required);
      assert.equal(workflow.on.deployment_status,undefined);
      assert.equal(job.environment,"private-staging");
      assert.match(job.if,/github.repository_owner/);
    }
  }
});
