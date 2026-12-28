import {assertStartupSafety} from "../../lib/env/guards";
import {test} from "node:test";
import assert from "node:assert/strict";
import {stagingEnabled} from "../../lib/env/staging-switch";
import {readFileSync} from "node:fs";

test("[#425 RD-01] S-3 X-7 explicit staging setting and Git deployment lock",()=>{
  const env={HELLODROP_ENV:"staging",VERCEL_ENV:"preview",HELLODROP_STAGING:"1"};
  assert.equal(stagingEnabled(env),true);
  for(const change of [{HELLODROP_STAGING:undefined},{HELLODROP_STAGING:"yes"},
    {HELLODROP_ENV:"production"},{DEALSPRO_ENV:"production"},{VERCEL_ENV:"production"}]){
    assert.equal(stagingEnabled({...env,...change}),false);
  }
  assert.equal(JSON.parse(readFileSync("vercel.json","utf8")).git.deploymentEnabled,false);
});

test("[#425 RD-01] build selects the same staging surface as the runtime switch", async () => {
  const previous = process.env;
  try {
    for (const flag of [undefined,"1","wrong"]) for (const target of [undefined,"preview","production"]) for(const mismatch of [true,false]) {
      process.env = {NODE_ENV:"production",HELLODROP_ENV:"staging",VERCEL_ENV:target};
      if (mismatch) process.env.DEALSPRO_ENV = "production";
      if (flag !== undefined) process.env.HELLODROP_STAGING = flag;
      const url = new URL("../../next.config.mjs", import.meta.url);
      url.searchParams.set("case",String(flag) + target + String(mismatch));
      if(target){
        // A hosting target alone cannot authorize a build of either surface.
        await assert.rejects(import(url.href),/hosting project/);
        continue;
      }
      const config = (await import(url.href)).default;
      assert.equal(config.pageExtensions.includes("tsx"), stagingEnabled(process.env));
    }
  } finally { process.env = previous; }
});

test("[#425 RD-01] S-3 local rehearsal refuses provider environments",()=>{
  for(const key of ["VERCEL","VERCEL_URL","VERCEL_ENV","VERCEL_PROJECT_ID"])
    assert.throws(()=>assertStartupSafety({HELLODROP_ENV:"staging",HELLODROP_LOCAL_REHEARSAL:"1",[key]:"preview"}),/Local rehearsal/);
});
