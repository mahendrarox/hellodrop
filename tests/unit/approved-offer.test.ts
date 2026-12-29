import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import {differentOffer} from "../approved-offer-fixture";
import {scope} from "../connected-fixture";
import {studioRun} from "../../lib/pilot/studio-run";
import {run,type Input} from "../../lib/pilot/run";

test("[#472 RD-01] R-1 R-20 S-3 T-73 approval pair and schedule must match the current saved revision",async()=>{
 const db=new PGlite();
 try{
   const {install,id,open,prior}=await differentOffer(db,"2099-01-16");
   await install("down");await install("up");
   for(const t of ["2027-03-14T02:30","2027-11-07T01:30"])
     await assert.rejects(db.query("SELECT hd_studio.central_wall($1)",[t]),/Invalid wall time/);
   for(const role of ["hd_run_app","hd_studio_app","service_role"]){
     await db.exec("SET ROLE "+role);
     await assert.rejects(open(),/permission denied/);
     await db.exec("RESET ROLE");
   }
   await assert.rejects(open("wrong"),/Approval mismatch/);
   await assert.rejects(open(undefined,scope),/Approval mismatch/);
   await assert.rejects(open(undefined,undefined,2),/Approval mismatch/);
   await assert.rejects(open(undefined,undefined,3,randomUUID()),/Wrong previous/);
   await db.query("SELECT hd_studio.save_draft($1,$2,3,$3)",[scope,id,JSON.stringify({price:"36"})]);
   await assert.rejects(open(),/Approval mismatch/);
   assert.deepEqual((await db.query("select drop_id from hd_studio.test_run where singleton")).rows,[{drop_id:prior.old}]);
 }finally{await db.close();}
});

test("[#472 RD-02] C-2 C-3 C-8 X-1 X-8 T-5 T-20 T-33 different tax, identity, held price, pickup and history",async()=>{
 const db=new PGlite();
 try{
   const {id,open,prior}=await differentOffer(db,"2099-01-16");
   await open();
   await db.exec("SET ROLE hd_run_app");
   const source=studioRun(db,{id,revision:3});
   const version=id+":3";
   const act=(buyer:string,input:Input)=>run(source.store(["hold","complete"].includes(input.action)),
      {buyer,role:"customer",studioRun:true,rehearsal:true},input);
   const offer=await act("client",{action:"offer"});
   assert.ok("prices" in offer);
   assert.equal(offer.free,13);assert.equal(offer.cents,2700);assert.equal(offer.seller,"Cedar Test Kitchen");
   assert.deepEqual(offer.prices?.[1],{food:5400,tax:446,total:5846});
   const past=await act("older",{action:"offer"});
   assert.ok("previousPasses" in past);
   assert.equal(past.previousPasses?.length,prior.orders.length);
   for(const receipt of past.previousPasses??[]){
      assert.equal(receipt?.name,"Biryani Test Tray");assert.equal(receipt?.total,3200);
   }
   const hold=await act("client",{action:"hold",version,units:2,phone:"2025550100"});
   assert.ok("own" in hold&&hold.own);assert.equal(hold.receipt,null);
   const paid=await act("client",{action:"complete",version,id:hold.own.id});
   assert.ok("receipt" in paid&&paid.receipt&&"total" in paid.receipt);
   assert.equal(paid.receipt.total,5846);assert.equal(paid.free,11);
   const args={buyer:"staff",role:"restaurant" as const,studioRun:true,rehearsal:true};
   const lookup={action:"check",method:"code" as const,code:paid.receipt.pickupCode,simulatePickup:true};
   const check=await run(source.store(false),args,lookup);
   assert.ok("id" in check&&"total" in check);assert.equal(check.total,5846);
   await db.exec("RESET ROLE");
   await db.query("SELECT hd_studio.save_draft($1,$2,3,$3)",[scope,id,JSON.stringify({price:"39"})]);
   await db.exec("SET ROLE hd_run_app");
   assert.deepEqual(await act("other",{action:"hold",version,units:1,phone:"2025550101"}),{error:"paused"});
   const picked=await run(source.store(false),{...args,handover:true},{action:"redeem",id:check.id,simulatePickup:true});
   assert.ok("used" in picked&&picked.used);
   const again=await run(source.store(false),args,lookup);
   assert.ok("error" in again&&again.error==="used");
 }finally{await db.close();}
});
