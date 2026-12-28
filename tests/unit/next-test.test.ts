import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {seed,scope} from "../connected-fixture";
import {earlierTray} from "../next-test-fixture";
import {studioRun} from "../../lib/pilot/studio-run";
import {run} from "../../lib/pilot/run";

test("[#453 RD-01] [#453 RD-02] R-1 R-20 S-3 X-8 C-6 C-11 T-73 T-33 separate inventory, original dates and both pass states",async()=>{
  const db=new PGlite();
  try{
    const id=await seed(db,"2099-07-04","32","current",undefined,true);
    const {old,orders,upgrade,next}=await earlierTray(db,id);
    const retained=async()=>(await db.query("select to_jsonb(r)-'singleton' as untouched from hd_studio.test_run r where drop_id=$1",[old])).rows;
    const original=await retained();
    await upgrade("up");await upgrade("down");await upgrade("up");
    await assert.rejects(next(true),/Approval mismatch/);
    await assert.rejects(next(false,scope),/Invalid run decision/);
    await db.exec("SET ROLE hd_run_app");
    await assert.rejects(db.query("select hd_studio.next_test(null,null,null,null,null,null,null,null)"),/permission denied/);
    await db.exec("RESET ROLE");
    await db.exec("BEGIN; UPDATE hd_studio.test_run SET sales_enabled=false");
    await assert.rejects(next(),/unavailable/);
    await db.exec("ROLLBACK; BEGIN; UPDATE hd_studio.test_run SET state=jsonb_set(state,'{orders,0}',jsonb_build_object('expires',9999999999999))");
    await assert.rejects(next(),/unavailable/);
    await db.exec("ROLLBACK");
    assert.deepEqual(await retained(),original);
    await next();
    await assert.rejects(next(),/unavailable/);
    await assert.rejects(upgrade("down"),/retained/);
    await db.exec("ROLLBACK; SET ROLE hd_run_app");
    const prior=studioRun(db,{id:old,revision:1}).store(false);
    const before=await prior.load();
    assert.ok(before.batch.paused);
    assert.equal(await prior.save(before.batch,before.revision),false);
    const live=studioRun(db,{id,revision:2}).store(true);
    const buyer={role:"customer" as const,buyer:"older",studioRun:true,rehearsal:true};
    const offer=await run(live,buyer,{action:"offer"});
    assert.ok("free" in offer && offer.free===20 && !offer.receipt);
    const passes=offer.previousPasses!;
    assert.equal(passes.length,2);
    for(const order of orders){
      const pass=passes.find(p=>p?.code===order.code);
      assert.ok(pass && pass.pickupCode===order.pickupCode);
      assert.equal(pass.pickupStart,"2021-01-02T00:00:00.000Z");
      assert.equal(pass.expired,!order.used);
      assert.equal(!!pass.used,!!order.used);
    }
    const other=await run(live,{...buyer,buyer:"other"},{action:"offer"});
    assert.ok("previousPasses" in other && !other.previousPasses?.length);
    const hold={action:"hold",version:id+":2",units:2,phone:"2025550100"};
    assert.deepEqual(await run(live,buyer,{...hold,version:old+":1"}),{error:"expired"});
    const held=await run(live,buyer,hold);
    assert.ok("own" in held && held.own);
    const paid=await run(live,buyer,{action:"complete",id:held.own.id,version:hold.version});
    assert.ok("free" in paid && paid.free===18 && paid.receipt && "pickupCode" in paid.receipt && paid.receipt.pickupCode);
    const freshCode=paid.receipt.pickupCode;
    assert.equal(paid.previousPasses?.length,2);
    assert.ok(orders.every(o=>o.pickupCode!==freshCode));
    const staff={...buyer,role:"restaurant" as const};
    for(const order of orders){
      const scan=await run(live,staff,{action:"check",method:"scan",code:order.code,simulatePickup:true});
      assert.ok("error" in scan && scan.error===(order.used?"used":"window"));
    }
    await db.exec("RESET ROLE");
    assert.deepEqual(await retained(),original);
  }finally{await db.close();}
});
