import test from "node:test";
import assert from "node:assert/strict";
import { assertSupabaseSeparation, GuardRefusal } from "../../lib/env/guards";

const refs = { staging: "stageprojectref", production: "prodprojectref" };
const origin = (ref:string) => "https://" + ref + ".supabase.co";
for (const name of ["staging","production"] as const) {
  const env = {
    VERCEL: "1", HELLODROP_ENV: name,
    HELLODROP_STAGING_SUPABASE_REF: refs.staging,
    HELLODROP_PRODUCTION_SUPABASE_REF: refs.production,
    NEXT_PUBLIC_SUPABASE_URL: origin(refs[name]),
  };
  const own = "HELLODROP_" + name.toUpperCase() + "_SUPABASE_REF";
  const opposite = name === "staging" ? refs.production : refs.staging;

  test("[#315 RD-01] " + name + " accepts only the matching project", () => {
    assert.equal(assertSupabaseSeparation(env),refs[name]);
    for (const ref of [opposite,"anotherproject"]) {
      assert.throws(()=>assertSupabaseSeparation({...env,NEXT_PUBLIC_SUPABASE_URL:origin(ref)}),GuardRefusal);
    }
  });
  test("[#315 RD-02] " + name + " rejects missing pins and invalid URLs without leaking input", () => {
    for (const ref of [undefined,"","bad ref"]) {
      assert.throws(()=>assertSupabaseSeparation({...env,[own]:ref}),GuardRefusal);
      assert.throws(()=>assertSupabaseSeparation({...env,VERCEL:undefined,VERCEL_ENV:"preview",[own]:ref}),GuardRefusal);
    }
    for (const url of ["http://localhost:54321","https://127.0.0.1",origin(refs[name]).replace("https:","http:"),
        origin(refs[name])+":8443",origin(refs[name])+"/private",origin(refs[name])+"?marker=private",
        "private invalid value","https://private@"+refs[name]+".supabase.co"]) {
      assert.throws(()=>assertSupabaseSeparation({...env,NEXT_PUBLIC_SUPABASE_URL:url}),
        (e:unknown)=>e instanceof GuardRefusal && !e.message.includes("private"));
    }
  });
  test("[#315 RD-03] " + name + " legacy aliases and local fixtures retain separation", () => {
    const legacy = Object.fromEntries(Object.entries(env).map(([key,value])=>[key.replace(/^HELLODROP_/,"DEALSPRO_"),value]));
    assert.equal(assertSupabaseSeparation(legacy),refs[name]);
    assert.throws(()=>assertSupabaseSeparation({...legacy,[own]:"otherexample"}),GuardRefusal);
    const local = {...env,VERCEL:undefined,NEXT_PUBLIC_SUPABASE_URL:"http://localhost:54321"};
    assert.equal(assertSupabaseSeparation({...local,[own]:undefined}),"local:localhost");
    assert.throws(()=>assertSupabaseSeparation(local),GuardRefusal);
    assert.throws(()=>assertSupabaseSeparation({...local,NEXT_PUBLIC_SUPABASE_URL:origin("anotherproject")}),GuardRefusal);
  });
}
