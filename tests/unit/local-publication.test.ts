import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID,createHash,randomBytes} from "node:crypto";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {openStudio} from "../../lib/drops/studio-db";
import {empty} from "../../lib/drops/setup";
import {localPublishing,isFounder} from "../../lib/drops/local-publication";

test("[#439 RD-01] [#439 RD-02] [#439 RD-03] R-1 R-20 O-9 T-73 exact current decisions, actor trace, replay and invalidation",async()=>{
  const db=await openStudio();
  try{
    const id=randomUUID(),restaurant="Local Kitchen";
    const poster=await db.upload("image/png",new Uint8Array([1]));
    const draft={...empty,poster,restaurant,name:"Biryani Family Tray",feeds:"4",contents:"Rice",contains:["Milk" as const],
      stock:"20",price:"32",tax:"8.25",date:"2099-07-04",start:"18:00",end:"20:00",prep:"60",phone:"2145550100",
      city:"Prosper",address:"123 Sample Way",opens:"2020-01-01T09:00"};
    const incomplete=await db.save({id,revision:0,draft:empty});
    await assert.rejects(db.decide("",id,1,"submit"),/Invalid offer/);
    const second=await db.save({...incomplete,draft});
    await assert.rejects(db.decide("Wrong",id,2,"submit"),/changed/);
    await assert.rejects(db.decide(restaurant,id,2,"confirm"),/Missing approval/);
    await db.decide(restaurant,id,2,"submit");
    await assert.rejects(db.decide(restaurant,id,2,"publish"),/Missing approval/);
    await db.decide(restaurant,id,2,"confirm");
    assert.equal((await db.offers(restaurant))[0].approved_at,null);
    await db.decide(restaurant,id,2,"publish");
    await db.decide(restaurant,id,2,"publish");
    assert.ok((await db.offers(restaurant))[0].approved_at);
    const audit=await db.audit(id);
    assert.equal(audit.length,3);
    assert.equal(new Set(audit.map(a=>a.actor)).size,3);
    assert.ok(audit.every(a=>a.decided_at&&a.channel&&a.revision===2));
    await db.save({...second,draft:{...draft,commission:"14"}});
    const row=(await db.offers(restaurant))[0];
    assert.deepEqual([row.sent_at,row.confirmed_at,row.approved_at],[null,null,null]);
    for(const action of ["submit","confirm","publish"] as const)
      await assert.rejects(db.decide(restaurant,id,2,action),/changed/);
    await assert.rejects(db.decide(restaurant,id,3,"publish"),/Missing approval/);
    assert.deepEqual(await db.offers("Other"),[]);
  }finally{await db.close();}
});

test("[#439 RD-02] S-3 T-33 no hosted, reused or missing founder identity",()=>{
  const code=randomBytes(24).toString("hex");
  const env={HD_LOOPBACK_TEST:"1",HD_LOCAL_PUBLISH:"1",HD_STUDIO_SETUP:"1",HD_LOCAL_RESTAURANT:"Kitchen",
    HELLODROP_ENV:"staging",HELLODROP_STAGING:"1",HELLODROP_ALLOW_SMS:"false",LIVE_PAYMENTS:"off",
    NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1",HELLODROP_PRODUCTION_SUPABASE_REF:"productionref",
    HD_REHEARSAL_KEY:randomBytes(32).toString("hex"),HD_LOCAL_FOUNDER_DIGEST:createHash("sha256").update(code).digest("hex")};
  const host="127.0.0.1:3000";
  assert.equal(localPublishing(env,host),true);
  assert.equal(isFounder(env,code),true);
  assert.equal(isFounder(env,"wrong"),false);
  assert.equal(localPublishing(env,"staging.hellodrop.ai"),false);
  for(const change of [{HD_ACCESS_DIGESTS:env.HD_LOCAL_FOUNDER_DIGEST},{HD_LOCAL_PUBLISH:"0"},
    {HD_LOCAL_FOUNDER_DIGEST:undefined},{HD_LOCAL_RESTAURANT:""},{LIVE_PAYMENTS:"on"},{VERCEL:"1"}])
    assert.equal(localPublishing({...env,...change},host),false);
});

test("[#439 RD-01] R-20 T-73 empty migration rollback preserves original confirmation procedure",async()=>{
  const db=new PGlite();
  try{
    await db.exec("CREATE ROLE service_role");
    for(const file of ["001_studio.up","003_publication.up","003_publication.down"])
      await db.exec(readFileSync("db/slice1/"+file+".sql","utf8"));
    const result=await db.query<{allowed:boolean}>("SELECT has_function_privilege('service_role','hd_studio.confirm_draft(uuid,uuid,integer,uuid)','execute') AS allowed");
    assert.equal(result.rows[0].allowed,true);
  }finally{await db.close();}
});
