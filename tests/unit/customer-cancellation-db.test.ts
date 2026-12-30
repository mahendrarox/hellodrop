import test from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {differentOffer} from "../approved-offer-fixture";
import {migration} from "../connected-fixture";
import {run} from "../../lib/pilot/run";
import {studioRun} from "../../lib/pilot/studio-run";
import {quote} from "../../lib/money/calculator";

test("[#518 RD-01] [#518 RD-02] [#518 RD-03] C-21 C-24 C-30 R-14 T-27 T-31 T-33 T-74 guarded refund persistence, role isolation, exact original cents and refresh",async()=>{
 const db=new PGlite();
 try{
  const {id,open}=await differentOffer(db,"2099-01-16");
  await open();
  const install=(name:string)=>db.exec("BEGIN;"+migration(name)+"\nCOMMIT;");
  await install("009_studio_card.up");
  for(const step of ["010_archive","011_catalog","012_pass_versions","013_next_drop","014_alerts"])await install(step+".up");
  const source=studioRun(db,{id,revision:3});
  assert.equal(await source.customerCancellationReady(),false);
  await install("015_customer_cancel.up");
  assert.equal(await source.customerCancellationReady(),true);
  const buyer="a".repeat(64),other="b".repeat(64),version=id+":3";
  const actor={role:"customer" as const,buyer,studioRun:true,rehearsal:true,customerCancellation:true};
  await db.exec("SET ROLE hd_run_app");
  const held=await run(source.store(true),actor,{action:"hold",phone:"2145550188",units:2,version});
  assert.ok("own" in held&&held.own);
  const orderId=held.own.id;
  const paid=await run(source.store(true),actor,{action:"complete",id:orderId,version});
  assert.ok("receipt" in paid&&paid.receipt&&"customerCancel" in paid.receipt);
  const q=quote(2700,2,{mode:"added",rate:825});
  const before=await source.store(false).load();
  const sql="SELECT hd_studio.cancel_test_order($1,$2,$3,$4,$5,$6,$7,$8) AS ok";
  const attempt=async(hash:string,total=q.total,tax=q.tax,stamp=Date.now())=>(await db.query<{ok:boolean}>(sql,[id,3,before.revision,orderId,hash,stamp,total,tax])).rows[0].ok;
  assert.equal(await attempt(other),false);
  assert.equal(await attempt(buyer,q.total-1),false);
  assert.equal(await attempt(buyer,q.total,q.tax-1),false);
  assert.equal(await attempt(buyer,q.total,q.tax,Date.now()+60000),false);
  assert.equal((await source.store(false).load()).revision,before.revision);
  const target=source.store(false,{buyer,id:orderId});
  const cancelled=await run(target,actor,{action:"customer-cancel",version,id:orderId});
  assert.ok("customerCancellation" in cancelled&&cancelled.customerCancellation);
  assert.equal(cancelled.customerCancellation.total,q.total);
  assert.equal(cancelled.customerCancellation.tax,q.tax);
  const refreshed=await run(source.store(false),actor,{action:"offer",version});
  assert.ok("receipt" in refreshed&&refreshed.receipt===null&&refreshed.free===13);
  assert.ok("customerCancellations" in refreshed&&refreshed.customerCancellations?.length===1);
  const after=await source.store(false).load();
  assert.equal(after.revision,before.revision+1);
  assert.equal(after.batch.orders.find(o=>o.id===orderId)?.refund,cancelled.customerCancellation.at);
  assert.deepEqual(await run(target,actor,{action:"customer-cancel",version,id:orderId}),cancelled);
  assert.equal((await source.store(false).load()).revision,after.revision);
  const wrong=await run(source.store(false),{...actor,buyer:other},{action:"offer",version});
  assert.ok("customerCancellations" in wrong&&wrong.customerCancellations?.length===0);
  await db.exec("RESET ROLE");
  for(const role of ["anon","authenticated","service_role","hd_studio_app"]){
    await db.exec("RESET ROLE; SET ROLE "+role);
    await assert.rejects(db.query(sql,[id,3,after.revision,orderId,buyer,Date.now(),q.total,q.tax]),/permission denied/);
  }
  await db.exec("RESET ROLE");
  await install("015_customer_cancel.down");
  assert.equal(await source.customerCancellationReady(),false);
  assert.deepEqual((await source.store(false).load()).batch.orders,after.batch.orders);
 }finally{await db.close();}
});
