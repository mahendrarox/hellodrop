import test from "node:test";
import assert from "node:assert/strict";
import {assertStartupSafety, GuardRefusal, assertSmsAllowed} from "../../lib/env/guards";
const canonical = {HELLODROP_ENV:"staging", HELLODROP_ALLOW_SMS:"false", HELLODROP_STAGING_SUPABASE_REF:"stagingprojectref", HELLODROP_PRODUCTION_SUPABASE_REF:"prodprojectrefxx", STRIPE_SECRET_KEY:"sk_test_abc", NEXT_PUBLIC_SUPABASE_URL:"https://stagingprojectref.supabase.co"};
const legacy = Object.fromEntries(Object.entries(canonical).map(([k,v])=>[k.replace(/^HELLODROP_/,"DEALSPRO_"),v]));
test("[#290 RD-01] canonical, legacy and matching aliases work",()=>{
  for(const env of [canonical,legacy,{...canonical,...legacy}]) assert.deepEqual(assertStartupSafety(env),{environment:"staging",supabaseRef:"stagingprojectref",smsLive:false});
});
test("[#290 RD-01] conflicting values fail closed for each namespace pair",()=>{
  for(const suffix of ["ENV","ALLOW_SMS","STAGING_SUPABASE_REF","PRODUCTION_SUPABASE_REF"]) assert.throws(()=>assertStartupSafety({...canonical,["DEALSPRO_"+suffix]:"conflict"}),GuardRefusal);
});
test("[#290 RD-02] canonical names preserve payment, database and messaging guards",()=>{
  assert.throws(()=>assertStartupSafety({...canonical,STRIPE_SECRET_KEY:"sk_live_abc"}),GuardRefusal);
  assert.throws(()=>assertStartupSafety({...canonical,NEXT_PUBLIC_SUPABASE_URL:"https://prodprojectrefxx.supabase.co"}),GuardRefusal);
  assert.throws(()=>assertStartupSafety({...canonical,HELLODROP_PRODUCTION_SUPABASE_REF:undefined}),GuardRefusal);
  assert.throws(()=>assertSmsAllowed(canonical),GuardRefusal);
  const prod={...canonical,HELLODROP_ENV:"production",STRIPE_SECRET_KEY:"sk_live_abc",NEXT_PUBLIC_SUPABASE_URL:"https://prodprojectrefxx.supabase.co",HELLODROP_ALLOW_SMS:"true"};
  assert.equal(assertStartupSafety(prod).smsLive,false);
  assert.throws(()=>assertSmsAllowed(prod),GuardRefusal);
  assert.throws(()=>assertStartupSafety({...prod,STRIPE_SECRET_KEY:"sk_test_abc"}),GuardRefusal);
});
