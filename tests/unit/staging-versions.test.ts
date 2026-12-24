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

test("[#426 RD-02] [#426 RD-03] S-3 T-34 verify three independent direct identities against deployment A",async()=>{
  const seen:string[]=[];
  await verifyStagingVersions(A,async(url,opts)=>{
    seen.push(String(url));assert.equal(opts?.redirect,"error");assert.equal(opts?.cache,"no-store");
    return Response.json({environment:"staging",commit:A});
  });
  assert.deepEqual(seen,["staging","staging-site","staging-studio"].map(h=>"https://"+h+".hellodrop.ai/api/version"));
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
