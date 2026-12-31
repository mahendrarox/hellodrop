import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import {differentOffer} from "../approved-offer-fixture";
import {nextDropWordingVersion} from "../../lib/pilot/next-drop";
import {migration,scope} from "../connected-fixture";
import {studioRun} from "../../lib/pilot/studio-run";
import {run,type Input,type Store} from "../../lib/pilot/run";

test("[#472 RD-01] R-1 R-20 S-3 T-73 approval pair and schedule must match the current saved revision",async()=>{
 const db=new PGlite();
 try{
   const {install,id,open,prior}=await differentOffer(db,"2099-01-16");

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
   await install("down");await install("up");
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

test("[#472 RD-01] R-1 R-20 S-3 T-73 refused switches preserve the previous run, orders, and approval",async()=>{
 const db=new PGlite();
 try{
   const {id,prior,open,draft,store:writer}=await differentOffer(db,"2099-01-16");
   const current=async()=> (await db.query<{drop_id:string}>("select drop_id,revision,state from hd_studio.test_run where singleton")).rows;
   const baseline=await current();
   for(const order of [{expires:Date.now()+600000},{expires:1,stripe:{session:"pending"}},{paid:1,stripe:{refundDue:true}}]){
      await db.query("update hd_studio.test_run set state=$1::jsonb where singleton",
        [JSON.stringify({orders:[...prior.orders,{id:randomUUID(),...order}]})]);
      const before=await current();
      await assert.rejects(open(),/Previous run still active/);
      assert.deepEqual(await current(),before);
   }
   await db.query("update hd_studio.test_run set state=$1::jsonb where singleton",[JSON.stringify({orders:prior.orders})]);
   assert.deepEqual(await current(),baseline);
   const {poster,video}=(await db.query<{poster:string;video:string}>(
     "select terms->>'poster' poster,terms->>'video' video from hd_studio.drop_version where drop_id=$1 and revision=3",[id])).rows[0];
   for(const change of [{stock:"201"},{stock:"500"},{tax:"8.255"},{tax:"-1"},{tax:"100.01"},
     {limit:"0"},{limit:"5"},{mode:"other"},{commission:"100.01"},{commission:""},
     {feeMode:"order",fee:"1.001"},{newPay:"percent",newRate:"200"},{returningPay:"fixed",returningRate:"-1"},
     {feeMode:"unknown"},{remitter:"bad"},{refundStripe:"bad"},{feeds:"0"},{feeds:"1.5"},{feeds:"1000"},
     {contains:[]},{contains:["Unknown"]},{contains:["Milk","None declared"]},{contains:["Milk","Milk"]},
     {name:"Too many words in this name"},{name:"LOUD"},{name:"!"},{name:"Long".repeat(8)},
     {name:" "},{city:" "},{restaurant:" "},{contents:" "},{address:" "},{unit:" "},{plural:" "},{phone:"12"},
     {stock:"4"},{stock:"501"},{price:"4"},{price:"201"},{poster:randomUUID()},{video:randomUUID()},
     {poster:video},{video:poster},{opens:"2021-01-01T19:00"},{start:"15:30"},{end:"18:00"},{}]){
      await db.exec("BEGIN");
      try{
        await writer.save({id,revision:3,draft:{...draft,...change} as typeof draft});
        const {digest,cutoff}=(await db.query<{digest:string;cutoff:Date}>(
          "select encode(sha256(convert_to(terms::text,'UTF8')),'hex') digest,hd_studio.offer_cutoff(terms) cutoff from hd_studio.drop_version where drop_id=$1 and revision=4",[id])).rows[0];
        const submitted=Object.keys(change).length?cutoff:new Date(cutoff.getTime()-60000);
        await assert.rejects(db.query("select hd_studio.open_offer($1,$2,4,$3,$4,$5,$4,$6)",
          [prior.old,id,scope,digest,randomUUID(),submitted]),change.opens?/Previous run still active/:/Invalid offer/);
      }finally{await db.exec("ROLLBACK");}
      assert.deepEqual(await current(),baseline);
   }
   await assert.rejects(open("wrong"),/Approval mismatch/);
   assert.deepEqual(await current(),baseline);
   await open();
   assert.equal((await current())[0].drop_id,id);
   const next=randomUUID(),active=await current();
   await writer.save({id:next,revision:0,draft:{...draft,
     date:"2099-01-18",opens:"2099-01-17T09:00",cutoff:"2099-01-18T15:30"}});
   await assert.rejects(db.query(`select hd_studio.open_offer($1,$2,1,$3,hash,$4,hash,cutoff) from
     (select encode(sha256(convert_to(terms::text,'UTF8')),'hex') hash,hd_studio.offer_cutoff(terms) cutoff
      from hd_studio.drop_version where drop_id=$2 and revision=1) next`,[id,next,scope,randomUUID()]),/Previous run still active/);
   assert.deepEqual(await current(),active);
   const store=studioRun(db,{id,revision:3}).store(false);
   const args={buyer:"staff",role:"restaurant" as const,studioRun:true,rehearsal:true};
   const scan={action:"check",method:"scan" as const,code:prior.orders[0].code};
   const expired=await run(store,args,scan);
   assert.deepEqual(expired,{error:"window"});
   // Replay a lookup during the archived window without changing its dates
   // or giving staff permission to redeem a closed order.
   const at=()=>Date.parse("2021-01-02T01:00:00Z");
   const old=await run(store,args,scan,at);
   assert.ok("name" in old&&old.name==="Biryani Test Tray");
   assert.ok("total" in old&&old.total===3200);
   const pending=await run(store,args,{action:"staff"},at);
   assert.ok("pending" in pending&&Array.isArray(pending.pending)&&pending.pending.some(o=>o.name==="Biryani Test Tray"));
 }finally{await db.close();}
});

test("[#530 RD-02] [#472 RD-01] [#472 RD-02] R-1 R-20 T-73 T-33 raw saves cannot open, 300 units can, and malformed archives are isolated",async()=>{
 const db=new PGlite();
 try{
   const {id,prior,store,draft}=await differentOffer(db,"2099-01-16");
   for(const name of ["009_studio_card","010_archive","011_catalog","012_pass_versions","013_next_drop","014_alerts",
     "015_customer_cancel","016_test_sources","017_offer_limits"])
     await db.exec("BEGIN;"+migration(name+".up")+"\nCOMMIT;");
   const activate=(version:number)=>db.query(`select hd_studio.open_offer($1,$2,$3,$4,hash,$5,hash,cutoff) from
     (select encode(sha256(convert_to(terms::text,'UTF8')),'hex') hash,hd_studio.offer_cutoff(terms) cutoff
      from hd_studio.drop_version where drop_id=$2 and revision=$3) t`,[prior.old,id,version,scope,randomUUID()]);
   await db.query("select hd_studio.save_draft($1,$2,3,$3)",[scope,id,JSON.stringify(draft)]);
   await assert.rejects(activate(4),/Invalid offer/);
   await db.exec("SET ROLE hd_run_app");
   await assert.rejects(db.query("select hd_studio.save_checked_offer($1,$2,4,$3)",[scope,id,JSON.stringify(draft)]),/permission denied/);
   await db.exec("RESET ROLE; SET ROLE hd_studio_app");
   await assert.rejects(db.query("select * from hd_studio.offer_check"),/permission denied/);
   await store.save({id,revision:4,draft:{...draft,stock:"300",price:"249",limit:"1"}});
   await db.exec("RESET ROLE");
   await activate(5);
   const source=studioRun(db,{id,revision:5}).store(false);
   const get=(buyer:string)=>run(source,{role:"customer",buyer,rehearsal:true,studioRun:true},{action:"offer"});
   for(const change of [{commission:"bad",stock:"unknown",phone:"legacy"},{tax:"invalid"},{date:"invalid"},{start:"25:00"}]){
      await db.exec("BEGIN");
      try{
        await db.query("update hd_studio.drop_version set terms=terms||$1::jsonb where drop_id=$2",[JSON.stringify(change),prior.old]);
        const older=await get("older");
        assert.ok("previousPasses" in older);
        if(change.commission){
          assert.equal(older.previousPasses?.length,prior.orders.length);
          assert.equal(older.previousPasses?.[0]?.total,3200);
          assert.equal(older.previousPasses?.[0]?.name,"Biryani Test Tray");
        }else assert.equal(older.previousPasses?.length,0);
        const offer=await get("fresh");
        assert.ok("free" in offer&&offer.free===300&&offer.name===draft.name);
        const orders=(await db.query<{orders:unknown}>("select state->'orders' orders from hd_studio.test_run where drop_id=$1",[prior.old])).rows[0].orders;
        assert.deepEqual(orders,prior.orders);
      }finally{await db.exec("ROLLBACK");}
   }
   // Use the actual activated snapshot with an isolated optimistic writer
   // for the 600 state transitions. No test contacts or external payments.
   let state=await source.load();
   const memory:Store={load:async()=>structuredClone(state),save:async(batch,revision)=>{
     if(state.revision!==revision)return false;
     state={batch,revision:revision+1};return true;
   }};
   const version=id+":5";
   const act=(buyer:string,input:Input)=>run(memory,{role:"customer",buyer,studioRun:true,rehearsal:true},input);
   assert.deepEqual(await act("no",{action:"hold",phone:"2145550200",units:1,version}),{error:"input"});
   for(let i=0;i<300;i++){
     const phone=["202","214","972"][Math.floor(i/100)]+"55501"+String(i%100).padStart(2,"0");
     const buyer=i.toString(16).padStart(64,"0");
     const held=await act(buyer,{action:"hold",version,phone,units:1,nextDrop:true,nextDropVersion:nextDropWordingVersion});
     assert.ok("own" in held&&held.own);
     const paid=await act(buyer,{action:"complete",version,id:held.own.id});
     assert.ok("free" in paid&&paid.free===299-i&&!!paid.receipt);
   }
   const full=await act("new",{action:"offer"});
   assert.ok("soldOut" in full&&full.soldOut&&full.free===0);
   assert.equal(new Set(state.batch.orders.map(o=>o.pickupCode)).size,300);
   assert.ok(Buffer.byteLength(JSON.stringify(state.batch))<800000);
   const size=await db.query<{bytes:number}>("SELECT octet_length(($1::jsonb)::text) AS bytes",[JSON.stringify(state.batch)]);
   assert.ok(size.rows[0].bytes<1048576);
   assert.ok(state.batch.orders.every(o=>o.paid&&o.code&&o.pickupCode&&o.nextDrop));
   assert.deepEqual(await act("new",{action:"hold",version,phone:"2025550101",units:1}),{error:"limit"});
 }finally{await db.close();}
});
