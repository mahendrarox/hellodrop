import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {day,initial,run,type Actor,type Input,type Store} from "../../lib/pilot/run";

function fixture(){
  let state={batch:initial(),revision:0},now=1800000000000;
  const db:Store={
    async load(){return structuredClone(state);},
    async save(batch,revision){
      if(revision!==state.revision)return false;
      state=structuredClone({batch,revision:revision+1});return true;
    }
  };
  const send=(role:Actor["role"],action:string,args:Partial<Input>={},buyer="a")=>
    run(db,{role,buyer},{action,version:state.batch.version,...args},()=>now);
  const open=async()=>{
    await send("studio","draft",{quantity:25});
    await send("restaurant","confirm");await send("studio","publish");
    assert.ok(state.batch.opened);
    for(const id of ["maya","leo"])await send("studio","approve",{id});
  };
  return {send,open,b:()=>state.batch,advance:(n:number)=>now+=n};
}
test("[#399 RD-01] R-1 R-20 T-73 exact version and two approvals in order",async()=>{
  const {send,b}=fixture();
  await send("studio","draft",{quantity:20});
  const version=b().version;
  await send("studio","confirm");await send("studio","publish");
  assert.ok(!b().opened&&!b().confirmed);
  await send("restaurant","confirm");assert.ok(b().confirmed);
  await send("studio","draft",{quantity:17});
  await send("restaurant","confirm",{version});await send("studio","publish");
  assert.ok(!b().opened&&!b().confirmed);
  await send("restaurant","confirm");await send("studio","publish");
  assert.ok(b().opened);
  await send("customer","cancel");assert.ok(!b().cancelled);
});
test("[#399 RD-02] A-2 A-8 E-1 T-55 T-59 T-63 T-65 latest referral consumed once, redemption and scoped statements",async()=>{
  const {open,send,b,advance}=fixture();await open();
  const first={creator:"maya",ticket:"1800000000000.a"};
  await send("customer","visit",first);advance(50);
  await send("customer","visit",{creator:"leo",ticket:"1800000000050.b"});
  await send("customer","visit",first);
  const order={units:1,phone:"2025550100"};
  await send("customer","hold",order);
  const id=b().orders[0].id;
  await send("customer","complete",{id},"other");assert.ok(!b().orders[0].paid);
  await Promise.all([send("customer","complete",{id}),send("customer","complete",{id})]);
  const {code,fee,visit}=b().orders[0];assert.equal(fee,150);assert.equal(visit?.creator,"leo");
  const summary=JSON.stringify(await send("leo","report"));
  assert.ok(summary.includes("pending")&&!summary.includes("202555")&&!summary.includes(code!));
  assert.ok(!JSON.stringify(await send("maya","report")).includes("pending"));
  await send("leo","redeem",{code});assert.ok(!b().orders[0].used);
  await send("studio","pause");
  const results=await Promise.all([send("restaurant","redeem",{code}),send("restaurant","redeem",{code})]);
  assert.equal(results.filter(r=>"error" in r).length,1);
  await send("studio","record",{id});assert.ok(!b().orders[0].settled);
  await send("studio","verify",{id});await send("studio","record",{id});
  assert.ok(b().orders[0].settled);
  await send("studio","resume");await send("customer","hold",{...order,previous:code});
  assert.ok(!b().orders[1].visit);
  await send("customer","complete",{id:b().orders[1].id});
  advance(day);await send("studio","restart");await open();
  await send("customer","visit",{creator:"maya",ticket:"1800086400050.c"});
  await send("customer","hold",order);await send("customer","complete",{id:b().orders[0].id});
  assert.equal(b().orders[0].fee,75);
});
test("[#399 RD-03] T-20 T-27 T-78 T-80 50 orders, expiry, refund and cancellation",async()=>{
  const {send,open,b,advance}=fixture();await open();
  await Promise.all(Array.from({length:50},(_,n)=>send("customer","hold",{units:1,phone:"20255501"+String(n).padStart(2,"0")},String(n))));
  assert.equal(b().orders.length,25);
  advance(300000);await send("customer","offer");assert.equal(b().orders.length,0);
  await send("customer","hold",{units:2,phone:"2025550101"});
  const id=b().orders[0].id;
  await send("customer","complete",{id});
  const code=b().orders[0].code;
  const report=await send("studio","report");
  assert.ok("restaurant" in report&&report.restaurant===5440);
  await Promise.all([send("studio","refund",{id}),send("restaurant","redeem",{code})]);
  assert.ok(b().orders[0].refund&&!b().orders[0].used);
  await send("customer","hold",{units:1,phone:"2025550101"});
  const next=b().orders[1].id;await send("studio","cancel");
  await send("customer","complete",{id:next});assert.equal(b().orders.length,1);
});
test("[#399 RD-01] S-3 T-117 staging-only RLS denies public reads and stale writes",async()=>{
  const db=new PGlite();
  try{
    const sql=readFileSync("db/staging/399_pilot.sql","utf8");
    await db.exec("create role anon; create role authenticated; create role service_role;begin;"+sql+"commit;");
    await db.exec("insert into public.hd_pilot_runs(id,capability_hash,batch) values(1,encode(sha256(convert_to('internal test','UTF8')),'hex'),'{}');set role anon;");
    const count=async()=> (await db.query("select id,revision,batch from public.hd_pilot_runs")).rows.length;
    assert.equal(await count(),0);
    await assert.rejects(db.query("select capability_hash from public.hd_pilot_runs"));
    await db.exec(`set request.headers='{"x-hd-pilot":"internal test"}'`);
    assert.equal(await count(),1);
    const attempt=()=>db.query("update public.hd_pilot_runs set revision=1 where id=1 and revision=0 returning revision");
    assert.equal((await attempt()).rows.length,1);assert.equal((await attempt()).rows.length,0);
  }finally{await db.close();}
});
test("[#399 RD-02] A-3 T-56 T-107 a new ticket after reload never renews or rearms the same visit",async()=>{
  const {open,send,b,advance}=fixture();await open();
  const visit=(t:number)=>send("customer","visit",{creator:"maya",ticket:t+".proof"});
  await visit(1800000000000);
  const original=b().visits.a;advance(10000);
  await visit(1800000010000);assert.deepEqual(b().visits.a,original);
  const order={phone:"2025550100",units:1};
  await send("customer","hold",order);await send("customer","complete",{id:b().orders[0].id});
  const code=b().orders[0].code;await send("restaurant","redeem",{code});
  advance(1000);await visit(1800000011000);
  assert.deepEqual(b().visits.a,original);
  await send("customer","hold",{...order,previous:code});
  assert.ok(!b().orders[1].visit);
});
test("[#399 RD-03] T-78 X-8 C-29 a refunded pass never throttles staff",async()=>{
  const {open,send,b}=fixture();await open();
  await send("customer","hold",{units:1,phone:"2025550100"});
  const id=b().orders[0].id;
  await send("customer","complete",{id});const code=b().orders[0].code;
  await send("studio","refund",{id});
  for(let n=0;n<6;n++)assert.deepEqual(await send("restaurant","check",{code}),{error:"refunded"});
  assert.equal(b().misses.length,0);
});
test("[#399 RD-01] T-117 bounded referral and operator growth preserves pickup capacity",async()=>{
  const {open,send,b}=fixture();await open();
  for(let n=0;n<96;n++)await send("customer","visit",{creator:"leo",ticket:"1800000000001."+"a".repeat(98)+n},String(n).padStart(64,"0"));
  assert.deepEqual(await send("customer","visit",{creator:"leo",ticket:"1800000000002.b"}),{error:"limit"});
  await send("customer","hold",{phone:"2025550100",units:1});
  for(let i=0;i<31;i++){await send("studio","pause");await send("studio","resume");}
  await send("studio","pause");
  assert.deepEqual(await send("studio","resume"),{error:"limit"});
  await send("customer","hold",{phone:"2025550100",units:1});
  await send("customer","complete",{id:b().orders[0].id});
  await send("restaurant","redeem",{code:b().orders[0].code});
  assert.ok(b().orders[0].used);
  assert.ok(Buffer.byteLength(JSON.stringify(b()))<60000);
});
test("[#405 RD-01] [#405 RD-03] K-2 A-12 K-20 T-42 T-65 Studio controls, scoped counts and suspension",async()=>{
  const {send,b,advance}=fixture();
  await send("studio","draft",{quantity:16});await send("restaurant","confirm");await send("studio","publish");
  const link={creator:"maya",ticket:"1800000000000.a"};
  const approve={id:"maya"};
  for(const who of ["restaurant","customer","maya","leo"] as const)await send(who,"approve",approve);
  await send("studio","approve",{...approve,version:"stale"});
  assert.equal(b().distribution,undefined);
  assert.deepEqual(await send("customer","visit",link),{error:"expired"});
  advance(10);await send("studio","approve",approve);
  assert.deepEqual(await send("customer","visit",link),{error:"stale"});
  const visit={...link,ticket:"1800000000010.b"};
  await send("customer","visit",visit);await send("customer","visit",visit);
  await send("customer","hold",{phone:"2025550100",units:1});
  const id=b().orders[0].id;
  await send("customer","complete",{id});
  const code=b().orders[0].code;
  await send("restaurant","redeem",{code});await send("studio","verify",{id});
  await send("studio","suspend",approve);await send("studio","record",{id});
  assert.ok(!b().orders[0].settled);assert.ok(b().orders[0].used);
  await send("studio","approve",approve);
  assert.deepEqual(await send("customer","visit",visit),{error:"expired"});
  const maya=await send("maya","report"),leo=await send("leo","report");
  assert.ok("stats" in maya&&"stats" in leo);
  assert.deepEqual(maya.stats,{status:"suspended",opens:1,claims:1,pickups:1,refunds:0,first:1,returning:0,recorded:0});
  assert.equal(maya.earnings[0].state,"void");assert.equal(leo.stats.claims,0);
  assert.ok(!JSON.stringify(maya).includes(code!)&&!JSON.stringify(maya).includes("202555"));
  advance(day);await send("studio","restart");
  assert.ok(!b().distribution);
});
test("[#405 RD-01] K-2 E-1 T-42 suspension between hold and acceptance never blocks the pass",async()=>{
  const {open,send,b}=fixture();await open();
  await send("customer","visit",{creator:"leo",ticket:"1800000000000.a"});
  await send("customer","hold",{phone:"2025550100",units:1});
  await send("studio","suspend",{id:"leo"});
  await send("customer","complete",{id:b().orders[0].id});
  assert.ok(b().orders[0].code);
  const report=await send("leo","report");
  assert.ok("earnings" in report&&report.earnings[0].state==="void");
});

test("[#409 RD-02] N-4 C-6 D-17 T-26 T-5 the public cutoff survives personal holds and ends before pickup",async()=>{
  const {open,send,b,advance}=fixture();
  const clock=async()=>{
    const result=await send("customer","offer");
    return "claimWindow" in result?result.claimWindow:undefined;
  };
  assert.equal(await clock(),undefined);
  await open();
  const start=b().opened!,closesAt=start+18*3600000;
  assert.deepEqual(await clock(),{asOf:start,closesAt});
  advance(11000);
  await send("customer","hold",{units:1,phone:"2025550100"});
  assert.ok(b().orders.length);
  assert.deepEqual(await clock(),{asOf:start+11000,closesAt});
  await send("studio","pause");assert.equal(await clock(),undefined);
  await send("studio","resume");advance(closesAt-start-11001);
  assert.equal((await clock())?.closesAt,closesAt);
  advance(1);assert.equal(await clock(),undefined);
});

test("[#419 RD-01] D-17 T-3 configured pickup slot sets the four-hour default cutoff",async()=>{
  const {open,send,b}=fixture();await open();
  const start=b().opened!;
  b().pickupSlot={start:start+day-3600000,end:start+day+3600000};
  const offer=await send("customer","offer");
  assert.ok("claimWindow" in offer);
  assert.equal(offer.claimWindow?.closesAt,start+day-5*3600000);
  assert.equal(offer.pickupStart,new Date(b().pickupSlot!.start).toISOString());
  assert.equal(offer.pickupEnd,new Date(b().pickupSlot!.end).toISOString());
});

test("[#423 RD-03] D-17 T-8 Studio lead controls the exact server cutoff",async()=>{
  const {send,b,advance}=fixture();
  await send("studio","draft",{quantity:18,leadMinutes:90});
  await send("restaurant","confirm");await send("studio","publish");
  const start=b().opened!;
  const offer=await send("customer","offer");assert.ok("claimWindow" in offer);
  assert.ok(offer.pickupStart);
  const cutoff=Date.parse(offer.pickupStart)-90*60000;
  assert.equal(offer.claimWindow?.closesAt,cutoff);
  advance(cutoff-start);
  assert.deepEqual(await send("customer","hold",{units:1,phone:"2025550100"}),{error:"paused"});
});

test("[#423 RD-03] D-17 T-8 C-20 preparation, confirmation and shared deadline",async()=>{
  const {send,b}=fixture();
  for(const leadMinutes of [1,74,75.5,10081])
    assert.deepEqual(await send("studio","draft",{quantity:25,leadMinutes}),{error:"lead"});
  assert.deepEqual(await send("studio","draft",{quantity:25,leadMinutes:1320}),{error:"cutoff"});
  await send("studio","draft",{quantity:25,leadMinutes:90});await send("restaurant","confirm");
  await send("studio","draft",{quantity:25,leadMinutes:120});assert.equal(b().confirmed,undefined);
  await send("restaurant","confirm");
  b().pickupSlot={start:1800000060000,end:1800003600000};
  assert.deepEqual(await send("studio","publish"),{error:"cutoff"});
  b().pickupSlot={start:1800086400000,end:1800093600000};await send("studio","publish");
  const report=await send("studio","report"),offer=await send("customer","offer");
  assert.ok("closesAt" in report&&"claimWindow" in offer);
  assert.equal(report.closesAt,offer.claimWindow?.closesAt);
});
