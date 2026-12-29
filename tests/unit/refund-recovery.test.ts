import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {gateway,sweep} from "../../lib/pilot/stripe";
import {initial,run,type Store,type Actor} from "../../lib/pilot/run";

const env={HELLODROP_ENV:"staging",HELLODROP_ALLOW_SMS:"false",LIVE_PAYMENTS:"off",HD_PILOT:"1",
  HD_STRIPE_TEST:"1",STRIPE_SECRET_KEY:["sk","test","fixture"].join("_"),
  HD_TEST_WEBHOOK:["whsec",randomBytes(20).toString("hex")].join("_"),VERCEL_ENV:"preview",HELLODROP_STAGING:"1"};
const hour=3600000;
async function setup(cancel=false){
  let now=1800000000000;
  const id=randomUUID(),intent="pi_Test";
  const batch=initial();
  batch.quantity=5;batch.mode="test";batch.opened=now-5000;
  batch.pickupSlot={start:now-1000,end:now+48*hour};
  batch.orders=[{id,units:2,buyer:"private",phone:"+12025550123",paid:now-3000,
    expires:now+120000,code:"PASS",stripe:{intent,session:"cs_test_sample"}}];
  let state={batch,revision:0};
  const db:Store={load:async()=>structuredClone(state),save:async(next,revision)=>{
    if(state.revision!==revision)return false;
    state=structuredClone({batch:next,revision:revision+1});return true;
  }};
  const command=(action:string,role:Actor["role"]="studio",previous?:string)=>run(db,{role,buyer:"private",stripe:true},
    {id,action,code:"PASS",previous,version:state.batch.version},()=>now);
  const receipt={created:Math.floor(now/1000),object:"refund",id:"re_Done",payment_intent:intent,amount:6400,currency:"usd",status:"succeeded"};
  const history={object:"list",has_more:false,data:[{...receipt,created:receipt.created as number|undefined}]};
  const posted:string[]=[],reads:string[]=[];
  let outage=false,loseNext=false;
  const pi={id:intent,amount:6400,currency:"usd",object:"payment_intent",livemode:false as boolean|undefined};
  const api=gateway(db,env,async(url,options)=>{
    const path=new URL(String(url)),headers=new Headers(options?.headers);
    assert.equal(path.origin,"https://api.stripe.com");assert.equal(options?.redirect,"error");
    assert.equal(headers.get("Stripe-Version"),"2025-03-31.basil");
    if(options?.method==="POST"){
      assert.equal(path.pathname,"/v1/refunds");
      posted.push(headers.get("Idempotency-Key")!);
      if(posted.length===1||loseNext){loseNext=false;throw Error("Lost response");}
      return Response.json(receipt);
    }
    reads.push(path.pathname);
    if(outage)return new Response(null,{status:503});
    if(path.pathname==="/v1/refunds"){
      assert.equal(path.searchParams.get("payment_intent"),intent);
      assert.equal(path.searchParams.get("expand[]"),"data.payment_intent");
      return Response.json({...history,data:history.data.map(row=>({...row,payment_intent:{...pi,id:row.payment_intent}}))});
    }
    assert.equal(path.pathname,"/v1/refunds/"+receipt.id);
    return Response.json(receipt);
  },()=>now);
  await command(cancel?"cancel":"refund");
  await assert.rejects(api.sync(id),/Lost response/);
  return {id,api,db,pi,lose:()=>loseNext=true,posted,reads,history,receipt,command,order:()=>state.batch.orders[0],
    outages:(on:boolean)=>outage=on,advance:(ms:number)=>now+=ms,sweep:()=>sweep(db,api.sync,false,()=>now)};
}

test("[#468 RD-01] C-30 O-12 T-31 T-78 recover a lost provider receipt after a day, exactly once under race",async()=>{
  const f=await setup();
  assert.deepEqual(await f.command("redeem","restaurant"),{error:"refunding"});
  f.advance(25*hour);
  await Promise.all([f.api.sync(f.id),f.api.sync(f.id)]);
  assert.deepEqual(f.posted,["hd-refund-"+f.id]);
  assert.ok(f.order().refund);
  assert.equal(f.order().stripe?.refundId,"re_Done");
  assert.equal((await f.db.load()).batch.audit.filter(a=>a.action==="refund-confirmed").length,1);
  assert.deepEqual(await f.command("check","restaurant"),{error:"refunded"});
});

test("[#468 RD-01] C-30 O-12 T-31 retry inside the safe interval uses one key; a delayed repeat cannot extend it",async()=>{
  const f=await setup();
  f.advance(22*hour-1);
  f.receipt.status="pending";
  await f.api.sync(f.id);
  assert.deepEqual(f.posted,["hd-refund-"+f.id,"hd-refund-"+f.id]);
  assert.ok(!f.order().refund);
  f.advance(2*hour);
  f.receipt.status="succeeded";
  await f.api.sync(f.id);
  assert.deepEqual(f.reads,["/v1/refunds/re_Done"]);
  assert.ok(f.order().refund);
});

test("[#468 RD-02] C-16 C-30 T-27 T-31 cancelled and legacy orders stay blocked on uncertainty and resolve on exact evidence",async()=>{
  for(const cancel of [true,false]){
    const f=await setup(cancel);
    if(cancel)f.advance(22*hour);
    else delete f.order().stripe!.refundRequestedAt;
    f.outages(true);
    assert.ok(await f.sweep());
    f.outages(false);
    async function review(){
      const report=await f.command("report");
      assert.ok("orders" in report&&Array.isArray(report.orders));
      assert.ok(!JSON.stringify(report).includes("2025550123"));
      return report.orders[0].reviewRefund;
    }
    assert.equal(await review(),true);
    assert.deepEqual(await f.command("retry-refund","studio","0"),{error:"stale"});
    if(!cancel)await f.command("cancel");
    f.history.data=[];
    await assert.rejects(f.api.sync(f.id));
    f.history.data=[f.receipt,f.receipt];
    await assert.rejects(f.api.sync(f.id));
    f.history.data=[f.receipt];f.history.has_more=true;
    await assert.rejects(f.api.sync(f.id));
    f.history.has_more=false;
    for(const change of [{payment_intent:"pi_Other"},{livemode:true},{amount:1},{currency:"eur"},{status:"unknown"},{id:"other"},{created:undefined},{created:1799999999},{created:1800200000}]){
      f.history.data=[{...f.receipt,...change}];
      await assert.rejects(f.api.sync(f.id));
      assert.ok(!f.order().refund&&f.order().stripe?.refundDue);
    }
    assert.equal(await review(),true);
    f.history.data=[f.receipt];
    if(!cancel){
      await assert.rejects(f.api.sync(f.id));
      assert.ok(!f.order().refund);
      continue;
    }
    for(const mode of [true,undefined]){
      f.pi.livemode=mode;
      await assert.rejects(f.api.sync(f.id));
    }
    f.pi.livemode=false;
    await f.api.sync(f.id);
    assert.ok(f.order().refund);
    assert.equal(await review(),false);
    assert.equal(f.posted.length,1);
  }
});

test("[#468 RD-02] C-30 T-31 confirmed failure permits one explicit retry and read-only recovery of that attempt",async()=>{
  for(const status of ["failed","canceled"]){
    const f=await setup();
    f.history.data[0].status=status;
    f.advance(23*hour);
    await f.api.sync(f.id);
    assert.equal(f.order().stripe?.failed,true);
    assert.equal(f.order().stripe?.refundId,"re_Done");
    await f.command("retry-refund","studio","0");
    assert.deepEqual(await f.command("retry-refund","studio","0"),{error:"stale"});
    f.lose();
    await assert.rejects(f.api.sync(f.id),/Lost response/);
    f.advance(23*hour);
    await assert.rejects(f.api.sync(f.id));
    assert.ok(f.order().stripe?.refundDue&&!f.order().stripe?.failed);
    f.history.data.unshift({...f.receipt,id:"re_Next",created:f.receipt.created+23*3600});
    f.history.data[1].status="pending";
    await assert.rejects(f.api.sync(f.id));
    f.history.data[1].status=status;
    await f.api.sync(f.id);
    assert.ok(f.order().refund);
    assert.equal(f.order().stripe?.refundId,"re_Next");
    assert.deepEqual(f.posted,["hd-refund-"+f.id,"hd-refund-"+f.id+"-1"]);
  }
});
