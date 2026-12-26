import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {run} from "../../lib/pilot/run";
import {pickupCodeFor,checkPickupCode} from "../../lib/pilot/pickup-code";
import {studioRun,runPin} from "../../lib/pilot/studio-run";
import {seed,approve,scope,migration} from "../connected-fixture";

test("[#447 RD-01] [#447 RD-02] [#447 RD-03] R-1 R-20 S-3 T-73 T-33 private run gates, competition, stale edit and redemption",async()=>{
  const db=new PGlite();
  try{
    const id=await seed(db),pin={id,revision:2},source=studioRun(db,pin);
    const env={HD_STUDIO_RUN:id+":2",HD_TEST_DIRECTORY:"hd-test-abcdef",HD_CUSTOMER_REHEARSAL_V2:"1",HD_STUDIO_SETUP:"1",
      HD_PILOT:"1",HD_LOOPBACK_TEST:"1",HD_REHEARSAL_KEY:"0".repeat(64),HELLODROP_ENV:"staging",HELLODROP_STAGING:"1",
      HELLODROP_ALLOW_SMS:"false",LIVE_PAYMENTS:"off",NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1",HELLODROP_PRODUCTION_SUPABASE_REF:"productionref"};
    assert.deepEqual(runPin(env,"127.0.0.1:3100"),pin);
    for(const host of ["staging-site.hellodrop.ai","www.hellodrop.ai","studio.hellodrop.ai"])assert.equal(runPin(env,host),undefined);
    for(const [k,v] of Object.entries({HD_STUDIO_RUN:"",HD_STRIPE_TEST:"1",LIVE_PAYMENTS:"on",HELLODROP_ALLOW_SMS:"true",HELLODROP_STAGING:"0"}))
      assert.equal(runPin({...env,[k]:v},"127.0.0.1:3100"),undefined);
    await assert.rejects(source.read(),/Unapproved/);
    await db.exec("BEGIN;"+migration("004_test_run.down")+"\nCOMMIT;BEGIN;"+migration("004_test_run.up")+"\nCOMMIT;");
    for(const wrong of [{owner:id},{target:scope},{version:1},{hash:"0".repeat(64)},{until:new Date(0)},{founder:scope}])
      await assert.rejects(approve(db,id,wrong),/Approval mismatch/);
    await db.exec("BEGIN");
    await db.query("SELECT hd_studio.save_draft($1,$2,2,$3)",[scope,id,JSON.stringify({price:"34"})]);
    await assert.rejects(approve(db,id),/Approval mismatch/);
    await db.exec("ROLLBACK");
    assert.equal((await db.query("select * from hd_studio.restaurant_confirmation")).rows.length,0);
    await approve(db,id);
    await assert.rejects(approve(db,id),/Approval mismatch/);
    await db.exec("BEGIN; UPDATE hd_studio.test_run SET terms_digest='wrong'");
    await assert.rejects(source.read(),/Unapproved/);
    await db.exec("ROLLBACK; BEGIN; UPDATE hd_studio.test_run SET cutoff=cutoff+interval '1 hour'");
    await assert.rejects(source.read(),/Unapproved/);
    await db.exec("ROLLBACK");
    await assert.rejects(db.exec("BEGIN;"+migration("004_test_run.down")+"\nCOMMIT;"),/retained/);
    await db.exec("ROLLBACK");
    for(const role of ["anon","authenticated","service_role"]){
      await db.exec("SET ROLE "+role);
      await assert.rejects(source.read(),/permission denied/);
      await db.exec("RESET ROLE");
    }
    await db.exec("SET ROLE hd_studio_app");
    await assert.rejects(db.query("select hd_studio.activate_test(null,null,null,null,null,null,null)"),/permission denied/);
    await assert.rejects(db.query("select * from hd_studio.test_run"),/permission denied/);
    await assert.rejects(studioRun(db,{id,revision:1}).read(),/Unapproved/);
    const actor={role:"customer" as const,buyer:"a",studioRun:true,rehearsal:true};
    const sale=source.store(true),version=id+":2",phone="2025550101";
    const hold={action:"hold",units:2,phone,version};
    const [a,b]=await Promise.all(["a","b"].map(buyer=>run(sale,{...actor,buyer},hold)));
    assert.equal([a,b].filter(x=>"own" in x&&x.own).length,1);
    const o=(await sale.load()).batch.orders[0];
    const batch=(await sale.load()).batch;
    const cutoff=batch.pickupSlot!.start-batch.leadMinutes!*60000;
    assert.deepEqual(await run(sale,{...actor,buyer:o.buyer},{action:"complete",id:o.id,version},()=>cutoff),{error:"paused"});
    await run(sale,{...actor,buyer:o.buyer},{action:"complete",id:o.id,version});
    const sold=(await sale.load()).batch.orders[0];
    assert.ok(sold.paid&&sold.pickupCode);
    assert.equal(checkPickupCode(sold.pickupCode),false);
    assert.deepEqual(await run(sale,{...actor,buyer:"other"},hold),{error:"limit"});
    await db.query("SELECT hd_studio.save_draft($1,$2,2,$3)",[scope,id,JSON.stringify({price:"34"})]);
    for(const now of [Date.now(),cutoff+1,batch.pickupSlot!.start]){
      assert.equal((await source.card(false,now))?.run.name,"Biryani Test Tray");
      const offer=await run(sale,{...actor,buyer:o.buyer},{action:"offer"},()=>now);
      assert.ok("closed" in offer&&offer.closed&&offer.receipt&&"pickupCode" in offer.receipt&&offer.receipt.pickupCode===sold.pickupCode);
    }
    assert.equal(await source.card(false,batch.pickupSlot!.end),undefined);
    assert.ok(await source.media("poster"));
    assert.deepEqual(await run(sale,{...actor,buyer:"c"},{...hold,phone:"2025550102"}),{error:"paused"});
    assert.equal(await sale.save((await sale.load()).batch,2),false);
    const hand={role:"restaurant" as const,buyer:"",studioRun:true,rehearsal:true,handover:true};
    const results=await Promise.all([1,2].map(()=>run(source.store(false),hand,{action:"redeem",simulatePickup:true,id:sold.id})));
    assert.equal(results.filter(r=>"error" in r&&r.error==="used").length,1);
    assert.ok((await sale.load()).batch.orders[0].used);
    for(let n=0;n<1000;n++){
      assert.ok(checkPickupCode(pickupCodeFor(n,true),true));
      assert.equal(checkPickupCode(pickupCodeFor(n),true),false);
    }
  } finally{await db.close();}
});

test("[#447 RD-01] R-20 S-3 reject matching approval inputs after the cutoff",async()=>{
  const db=new PGlite();
  try{
    const id=await seed(db,"2021-06-01");
    await assert.rejects(approve(db,id),/Approval mismatch/);
    assert.equal((await db.query("select * from hd_studio.restaurant_confirmation")).rows.length,0);
    assert.equal((await db.query("select * from hd_studio.test_run")).rows.length,0);
  }finally{await db.close();}
});
