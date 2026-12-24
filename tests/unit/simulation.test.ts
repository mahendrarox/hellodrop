import {test} from "node:test";
import assert from "node:assert/strict";
import {transact,type Run,type Store,type Command} from "../../lib/simulation/ledger";
import {simulation} from "../../lib/simulation/config";

function fixture(){
  let record:{run:Run;etag:string}|null=null;
  let now=1000000;
  const db:Store={
    async load(){return structuredClone(record);},
    async save(run,etag){
      if(etag!==record?.etag)return false;
      record={run:structuredClone(run),etag:crypto.randomUUID()};
      return true;
    }
  };
  const send=(args:Partial<Command>)=>transact(db,{buyer:"A",staff:false,paused:false,
    action:"hold",units:4,phone:"2025550100",...args},()=>now);
  return {send,advance:(ms:number)=>{now+=ms;},db};
}

test("[#393 RD-01] C-7 C-8 C-11 T-26 T-42 competing reservations and expired checkout",async()=>{
  const {send,advance}=fixture();
  const first=await send({});
  assert.ok("own" in first&&first.own);
  assert.deepEqual(await send({}),first);
  assert.deepEqual(await send({buyer:"B"}),{error:"wait"});
  const results=await Promise.all(["1","2"].map(n=>send({buyer:n,phone:"202555010"+n})));
  assert.equal(results.filter(r=>"error" in r&&r.error==="capacity").length,1);
  advance(300000);
  assert.deepEqual(await send({action:"complete",id:first.own.id}),{error:"expired"});
  const after=await send({action:"offer"});
  assert.ok("free" in after&&after.free===9);
  assert.deepEqual(await send({units:-1}),{error:"input"});
  assert.deepEqual(await send({phone:"0000000000"}),{error:"input"});
  assert.deepEqual(await send({paused:true}),{error:"paused"});
});

test("[#393 RD-02] C-13 X-1 X-5 T-42 buyer-bound idempotent simulated approval survives fresh reads",async()=>{
  const {send,db}=fixture();
  const hold=await send({});
  assert.ok("own" in hold&&hold.own&&!hold.receipt);
  const cmd={action:"complete" as const,id:hold.own.id};
  assert.deepEqual(await send({...cmd,buyer:"other"}),{error:"expired"});
  const [one,two]=await Promise.all([send(cmd),send(cmd)]);
  assert.deepEqual(one,two);
  assert.ok("receipt" in one&&one.receipt?.code&&one.receipt.units===4);
  assert.equal((await db.load())?.run.claims.length,1);
  assert.deepEqual(await send({buyer:"other"}),{error:"limit"});
  const other=await send({buyer:"other",action:"offer"});
  assert.ok("receipt" in other&&!other.receipt);
});

test("[#393 RD-03] X-6 X-7 X-8 X-9 T-33 only staff can redeem once inside the run",async()=>{
  const {send,advance}=fixture();
  const hold=await send({});
  assert.ok("own" in hold&&hold.own);
  const paid=await send({action:"complete",id:hold.own.id});
  assert.ok("receipt" in paid&&paid.receipt);
  const cmd={action:"redeem" as const,code:paid.receipt.code};
  assert.deepEqual(await send(cmd),{error:"staff"});
  const staff={...cmd,staff:true};
  for(let i=0;i<5;i++)assert.deepEqual(await send({...staff,code:"bad"}),{error:"invalid"});
  assert.deepEqual(await send(staff),{error:"rate"});
  advance(60001);
  const check=await send({...staff,action:"check"});
  assert.ok("used" in check&&check.used===null);
  const both=await Promise.all([send(staff),send(staff)]);
  assert.equal(both.filter(r=>"error" in r&&r.error==="used").length,1);
  assert.ok(both.every(r=>"used" in r&&r.used===new Date(1060001).toISOString()));
  advance(86400000);
  assert.deepEqual(await send(staff),{error:"invalid"});
});

test("[#393 RD-02] simulation is off outside the selected preview or with provider credentials",()=>{
  const env={HELLODROP_ENV:"staging",HELLODROP_ALLOW_SMS:"false",VERCEL_ENV:"preview",
    HELLODROP_STAGING_SUPABASE_REF:"previewdb",HELLODROP_PRODUCTION_SUPABASE_REF:"production",
    NEXT_PUBLIC_SUPABASE_URL:"https://previewdb.supabase.co",BLOB_STORE_ID:"test",
    HELLODROP_STAGING:"1",HD_REHEARSAL_KEY:"1".repeat(64)};
  assert.equal(simulation(env),"blob");
  for(const change of [{VERCEL_ENV:"production"},{HELLODROP_ENV:"production"},{STRIPE_SECRET_KEY:"sk_test_fixture"},
    {HELLODROP_STAGING:"wrong"},{HELLODROP_STAGING:undefined},{LIVE_PAYMENTS:"on"},{HELLODROP_ALLOW_SMS:"true"},{HD_REHEARSAL_KEY:""}])
    assert.equal(simulation({...env,...change}),undefined);
});

test("[#393 RD-01] [#393 RD-03] X-9 T-33 a failed scan cannot start or shorten the pickup window",async()=>{
  const {send,advance,db}=fixture();
  const wrong={action:"check" as const,staff:true,code:"bad"};
  for(let i=0;i<5;i++)assert.deepEqual(await send(wrong),{error:"invalid"});
  assert.deepEqual(await send(wrong),{error:"rate"});
  assert.equal((await db.load())?.run.start,null);
  advance(23*3600000);
  const hold=await send({});
  assert.ok("own" in hold&&hold.own);
  assert.equal(Date.parse(hold.pickupEnd),1000000+47*3600000);
});

test("[#395 RD-03] C-7 C-8 X-8 T-26 T-33 T-42 repeat requires pickup, preserves limits and rejects stale attempts",async()=>{
  const {send,advance,db}=fixture();
  const first=await send({units:2});
  assert.ok("own" in first&&first.own);
  const pay={action:"complete" as const,id:first.own.id};
  const paid=await send(pay);
  assert.ok("receipt" in paid&&paid.receipt);
  const previous=paid.receipt.code;
  const again={previous,units:2};
  assert.deepEqual(await send(again),paid);
  const redeem={action:"redeem" as const,staff:true,code:previous};
  await send(redeem);
  assert.deepEqual(await send({units:1}),{error:"expired"});
  assert.deepEqual(await send({...again,units:3}),{error:"limit"});
  const [hold,retry]=await Promise.all([send(again),send(again)]);
  assert.deepEqual(hold,retry);
  assert.ok("own" in hold&&hold.own&&hold.free===5);
  assert.deepEqual(await send(pay),{error:"expired"});
  advance(300000);
  const restored=await send({action:"offer"});
  assert.ok("receipt" in restored&&restored.receipt?.used&&restored.free===7);
  assert.deepEqual(await send({action:"complete",id:hold.own.id}),{error:"expired"});
  const fresh=await send(again);
  assert.ok("own" in fresh&&fresh.own);
  const next=await send({action:"complete",id:fresh.own.id});
  assert.ok("receipt" in next&&next.receipt&&next.receipt.code!==previous);
  assert.equal((await send(redeem) as {error:string}).error,"used");
  await send({...redeem,code:next.receipt.code});
  assert.deepEqual(await send(again),{error:"expired"});
  assert.deepEqual(await send({previous:next.receipt.code,units:1}),{error:"limit"});
  assert.equal((await db.load())?.run.claims.length,2);
  advance(86400000);
  assert.deepEqual(await send(again),{error:"expired"});
});
