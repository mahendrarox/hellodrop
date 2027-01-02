import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import {differentOffer} from "../approved-offer-fixture";
import {migration} from "../connected-fixture";
import {access,issue,cookieName} from "../../lib/simulation/access";
import {publicationRequest,publicationSession,type ReviewRole} from "../../lib/drops/publication";

test("[#493 RD-01] [#485 RD-01] [#485 RD-02] D-7 R-1 S-3 X-8 T-33 T-73 T-74 role, origin and revision gate each decision",async()=>{
 const db=new PGlite();
 try{
  const {id}=await differentOffer(db,"2099-02-20",true);
  await db.exec("BEGIN;"+migration("010_archive.up")+migration("011_catalog.up")+"\nCOMMIT;");
  const host="127.0.0.1:41321",origin="http://"+host;
  const key=()=>randomBytes(32).toString("hex");
  const env={HD_LOOPBACK_TEST:"1",HD_CATALOG_TEST:"1",HD_PILOT:"1",HD_STUDIO_SETUP:"1",HELLODROP_ENV:"staging",
    HD_ACCESS_DIGESTS:[key(),key(),key()].join("."),HD_REHEARSAL_KEY:key(),LIVE_PAYMENTS:"off",HELLODROP_ALLOW_SMS:"false",
    HELLODROP_STAGING:"1",NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1",HELLODROP_PRODUCTION_SUPABASE_REF:"productionref"};
  const gate=access(host,env);
  assert.ok(typeof gate==="object");
  const call=async(role:ReviewRole,action="",signed:ReviewRole|"customer"=role,from=origin,version=3,extra={})=>{
    const body=action?JSON.stringify({id,version,action,...extra}):undefined;
    const req=new Request(origin+"/api/publish-drop?role="+role,{method:body?"POST":"GET",body,headers:{
      host,origin:from,"content-type":"application/json","content-length":String(body?.length??0)}});
    const cookie=(name:string)=>name===cookieName(gate,signed)?issue(gate,signed):undefined;
    assert.equal(publicationSession({...env,HD_CATALOG_TEST:undefined},req,cookie),undefined);
    assert.equal(publicationSession({...env,VERCEL_ENV:"production"},req,cookie),undefined);
    const session=publicationSession(env,req,cookie);
    if(!session)return new Response(null,{status:403});
    await db.exec(role==="studio"?"RESET ROLE;SET ROLE hd_studio_app":"RESET ROLE;SET ROLE hd_run_app");
    return publicationRequest(db,req,session);
  };
  assert.equal((await call("studio","","customer")).status,403);
  assert.equal((await call("restaurant","approve","studio")).status,403);
  assert.equal((await call("studio","submit","studio","https://example.org")).status,403);
  assert.equal((await call("studio","submit","studio",origin,3,{actor:"client"})).status,400);
  assert.equal((await call("studio","submit","studio",origin,2)).status,409);
  assert.equal((await call("studio","submit")).status,200);
  assert.equal((await call("studio","publish")).status,409);
  const preview=(await (await call("restaurant")).json())[0];
  const founder=(await (await call("studio")).json())[0];
  for(const key of ["newPay","returningPay","newRate","returningRate"]){
    assert.equal(key in preview.terms,false);
    assert.equal(key in founder.terms,true);
  }
  assert.equal("story" in preview.terms,false);
  assert.equal(preview.terms.price,"27");assert.equal(preview.version,3);
  assert.equal((await call("restaurant","publish")).status,403);
  assert.equal((await call("restaurant","approve")).status,200);
  assert.equal((await call("studio","publish")).status,200);
  assert.deepEqual(await (await call("restaurant")).json(),[]);
  const row=(await (await call("studio")).json())[0];
  assert.equal(row.link,"https://staging-site.hellodrop.ai/frisco/studio/drop-"+id+"-3");
  assert.equal(row.remaining,13);
  assert.equal((await call("restaurant","stop")).status,403);
  assert.equal((await call("studio","stop")).status,200);
  assert.equal((await (await call("studio")).json())[0].status,"Stopped");
 }finally{await db.close();}
});


test("[#571 RD-01] D-14 T-104 restaurant reviews the exact optional Story without private terms",async()=>{
 const db=new PGlite();
 try{
  const story="Made for sharing.\nFreshly prepared <b>today</b>.";
  const {id}=await differentOffer(db,"2099-02-20",true,{story});
  await db.exec("BEGIN;"+migration("010_archive.up")+migration("011_catalog.up")+"\nCOMMIT;");
  await db.exec("SET ROLE hd_studio_app");
  await db.query("select hd_studio.request_review($1,$2)",[id,3]);
  await db.exec("RESET ROLE;SET ROLE hd_run_app");
  const req=new Request("http://127.0.0.1/api/publish-drop?role=restaurant");
  const res=await publicationRequest(db,req,{role:"restaurant",actor:"00000000-0000-4000-8000-000000000001"});
  assert.equal(res.status,200);
  const [row]=await res.json();
  assert.equal(row.id,id);assert.equal(row.version,3);
  assert.equal(row.terms.story,story);
  assert.equal("newPay" in row.terms,false);
 }finally{await db.close();}
});
