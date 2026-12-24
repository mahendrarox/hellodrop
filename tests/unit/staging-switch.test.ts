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
