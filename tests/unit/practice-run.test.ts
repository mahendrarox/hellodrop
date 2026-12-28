import {PGlite} from "@electric-sql/pglite";
import {approve,seed} from "../connected-fixture";
import {studioRun} from "../../lib/pilot/studio-run";
import {run} from "../../lib/pilot/run";
import {pickupCodeFor} from "../../lib/pilot/pickup-code";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import assert from "node:assert/strict";
import {empty,instant,type Draft} from "../../lib/drops/setup";
import {openStudio} from "../../lib/drops/studio-db";
import {previewSlide} from "../../lib/drops/preview-slide";

test("[#462 RD-01] [#462 RD-02] R-1 R-20 C-2 C-3 X-1 X-8 R-13 R-14 T-5 T-73 T-33 T-38 approved Studio prices and consistency of a supplied synthetic settlement export",async()=>{
  const db=await openStudio();
  try{
    const poster=await db.upload("image/png",new Uint8Array([1]));
    const video=await db.upload("video/mp4",new Uint8Array([2]));
    for(const [name,unit,plural,price,max,feeds] of [
      ["Taco Family Box","box","boxes",25,2,4],["Thali for Two","thali","thalis",24,1,2]
    ] as const){
      const id=randomUUID(),restaurant="Private "+unit+" kitchen";
      const draft:Draft={...empty,poster,video,restaurant,name,feeds:String(feeds),unit,plural,contents:"Test food",
        contains:["Milk"],stock:"25",price:String(price),tax:"8.25",mode:"included",limit:String(max),
        date:"2099-01-16",start:"18:00",end:"20:00",prep:"60",phone:"2145550100",city:"Prosper",
        address:"123 Sample Way",opens:"2020-01-01T09:00",cutoff:"2099-01-16T12:45"};
      const saved=await db.save({id,revision:0,draft});
      const shop=db.practice(id,1),version=id+":1";
      const offer=()=>shop.buyer("first",{action:"offer"});
      await assert.rejects(offer());
      await db.decide(restaurant,id,1,"submit");
      await db.decide(restaurant,id,1,"confirm");
      await assert.rejects(offer());
      await db.decide(restaurant,id,1,"publish");
      const active=await offer();
      assert.ok("prices" in active&&active.prices);
      assert.equal(active.name,previewSlide(saved).drops[0].run.name);
      assert.equal(active.seller,restaurant);
      assert.equal(active.feeds,feeds);
      assert.deepEqual(active.contains,["Milk"]);
      assert.equal(active.contents,"Test food");
      assert.equal(active.video,video);
      assert.equal(active.poster,poster);
      assert.equal(active.limit,max);
      assert.deepEqual(active.prices.map(p=>p.total),max===2?[2500,5000]:[2400]);
      const hold={action:"hold",phone:"202-555-0100",units:max,version};
      assert.deepEqual(await shop.buyer("first",{...hold,units:max+1}),{error:"input"});
      async function pay(who:string,phone:string,units:number){
        const h=await shop.buyer(who,{...hold,phone,units});
        assert.ok("own" in h&&h.own);
        const result=await shop.buyer(who,{action:"complete",id:h.own.id,version});
        assert.ok("receipt" in result&&result.receipt&&"pickupCode" in result.receipt&&result.receipt.pickupCode);
        assert.ok("contains" in result.receipt);
        assert.deepEqual(result.receipt.contains,["Milk"]);
        assert.equal(result.receipt.total,units*price*100);
        return {order:h.own.id,code:result.receipt.pickupCode,qr:result.receipt.code,payment:units*price*100};
      }
      const one=await pay("first","2025550100",max),two=await pay("other","2025550101",1);
      assert.notEqual(one.code,two.code);
      for(const action of ["staff","check","redeem"]){
        assert.throws(()=>shop.buyer("first",{action,method:"code",code:one.code,id:one.order}));
      }
      await assert.rejects(shop.handOver(one.order));
      await assert.rejects(shop.handOver(randomUUID()));
      const t=Date.now();
      const wrong=[0,1,2].map(i=>pickupCodeFor(i,true)).find(code=>code!==one.code&&code!==two.code)!;
      for(let i=0;i<5;i++)assert.deepEqual(await shop.lookup(wrong,()=>t),{error:"invalid"});
      assert.deepEqual(await shop.lookup(one.code,()=>t+59999),{error:"rate"});
      const timed=await shop.lookup(one.code,()=>t+60000);
      assert.ok("selection" in timed);
      await assert.rejects(shop.handOver(timed.selection,()=>t+60000+120000));
      await assert.rejects(shop.handOver(timed.selection,()=>t+60000+120001));
      await shop.simulateRefund(two.order);
      await assert.rejects(shop.simulateRefund(two.order));
      const revoked=await shop.lookup(two.code);
      assert.ok("error" in revoked&&revoked.error==="refunded");
      const changed=await db.save({...saved,draft:{...draft,price:"49",contains:["Wheat"]}});
      await assert.rejects(db.practice(id,changed.revision).buyer("visitor",{action:"offer"}));
      assert.deepEqual(await shop.buyer("visitor",{...hold,phone:"2025550102"}),{error:"paused"});
      const previous=await offer();
      assert.ok("receipt" in previous&&previous.receipt&&"pickupCode" in previous.receipt&&previous.receipt.pickupCode===one.code);
      const picked=await shop.lookup(one.code);
      assert.ok("selection" in picked&&"total" in picked&&picked.total===one.payment);
      assert.ok("contains" in picked);
      assert.deepEqual(picked.contains,["Milk"]);
      const scan=await shop.lookup(one.qr,Date.now,"scan");
      assert.ok("selection" in scan);
      const race=await Promise.all([shop.handOver(picked.selection),shop.handOver(scan.selection)]);
      assert.equal(race.filter(r=>!("error" in r)&&"used" in r&&r.used).length,1);
      assert.equal(race.filter(r=>"error" in r&&r.error==="used").length,1);
      const duplicate=await shop.lookup(one.code);
      assert.ok("error" in duplicate&&duplicate.error==="used");
      await assert.rejects(shop.handOver(picked.selection));
      const rows=[{order:one.order,payment:one.payment,refund:0,fee:max===2?175:100},{order:two.order,payment:two.payment,refund:two.payment,fee:max===2?103:100}];
      const close=()=>instant(draft.date,draft.end)!+48*3600000;
      await assert.rejects(shop.statement(rows));
      await assert.rejects(shop.statement(rows.slice(0,1),close));
      await assert.rejects(shop.statement([{...rows[0],payment:one.payment+1},rows[1]],close));
      for(const fee of [one.payment+1,rows[0].fee+1,-1]){
        await assert.rejects(shop.statement([{...rows[0],fee},rows[1]],close));
      }
      await assert.rejects(shop.statement([{...rows[0],fee:rows[0].fee+1},{...rows[1],fee:rows[1].fee-1}],close));
      await assert.rejects(shop.statement([{...rows[0],refund:one.payment},rows[1]],close));
      await assert.rejects(shop.statement([rows[0],{...rows[1],refund:two.payment-1}],close));
      const {result,csv}=await shop.statement(rows,close);
      assert.equal(csv.trim().split("\r\n").length,3);
      assert.ok(csv.includes(",pickedUp,")&&csv.includes(",restaurantRefund,")&&!csv.includes("202555"));
      assert.equal(result.payments,one.payment+two.payment);
      assert.equal(result.refunds,two.payment);
      assert.equal(result.stripe,max===2?278:200);
      assert.equal(result.difference,0);
    }
  }finally{await db.close();}
});

test("[#462 RD-02] C-8 C-16 T-20 T-27 50 simultaneous requests for five units and atomic cancellation of a different run",async()=>{
  const db=await openStudio();
  try{
    const poster=await db.upload("image/png",new Uint8Array([1]));
    const restaurant="Sample Restaurant";
    async function create(name:string,stock:number){
      const id=randomUUID(),draft:Draft={...empty,poster,restaurant,name,feeds:"2",unit:"box",plural:"boxes",
        contents:"Rice",contains:["Milk"],stock:String(stock),price:"12",tax:"8.25",mode:"added",limit:"1",
        date:"2099-01-16",start:"18:00",end:"20:00",prep:"60",phone:"2145550100",city:"Prosper",
        address:"123 Sample Way",opens:"2020-01-01T09:00",cutoff:"2099-01-16T12:45"};
      await db.save({id,revision:0,draft});
      for(const decision of ["submit","confirm","publish"] as const)await db.decide(restaurant,id,1,decision);
      const shop=db.practice(id,1),version=id+":1";
      const reserve=(i:number)=>shop.buyer("buyer"+i,{action:"hold",version,units:1,phone:"20255501"+String(i).padStart(2,"0")});
      const buy=async(i:number,hold:Awaited<ReturnType<typeof reserve>>)=>{
        assert.ok("own" in hold&&hold.own);
        return shop.buyer("buyer"+i,{action:"complete",version,id:hold.own.id});
      };
      return {shop,reserve,buy};
    }
    const {shop,reserve,buy}=await create("Rice Box",5);
    const results=await Promise.all(Array.from({length:50},(_,i)=>reserve(i)));
    const accepted=results.flatMap((h,i)=>"own" in h&&h.own?[buy(i,h)]:[]);
    assert.equal(accepted.length,5);
    const paid=await Promise.all(accepted);
    assert.equal(paid.filter(p=>"receipt" in p&&p.receipt).length,5);
    const full=await shop.buyer("other",{action:"offer"});
    assert.ok("soldOut" in full&&full.soldOut&&full.free===0);

    const next=await create("Paneer Box",60);
    const fulfilled=await next.buy(50,await next.reserve(50)),later=await next.buy(51,await next.reserve(51));
    assert.ok("receipt" in fulfilled&&fulfilled.receipt&&"pickupCode" in fulfilled.receipt&&fulfilled.receipt.pickupCode);
    assert.ok("receipt" in later&&later.receipt&&"pickupCode" in later.receipt&&later.receipt.pickupCode);
    const selected=await next.shop.lookup(fulfilled.receipt.pickupCode);
    assert.ok("selection" in selected&&"total" in selected&&selected.total===1299);
    await next.shop.handOver(selected.selection);
    const holds=await Promise.all(Array.from({length:50},(_,i)=>next.reserve(i)));
    assert.equal(holds.filter(h=>"own" in h&&h.own).length,50);
    assert.deepEqual(await next.shop.simulateCancellation(),{refunded:1,expired:50});
    const replay=await Promise.all(holds.map((h,i)=>next.buy(i,h)));
    assert.equal(replay.filter(p=>"error" in p&&p.error==="paused").length,50);
    assert.deepEqual(await next.reserve(52),{error:"paused"});
    assert.deepEqual(await next.shop.lookup(later.receipt.pickupCode),{error:"refunded"});
    assert.ok("used" in await next.shop.lookup(fulfilled.receipt.pickupCode));
    await assert.rejects(next.shop.simulateCancellation());

    const last=await create("Veggie Box",5);
    const held=await last.reserve(0);
    assert.ok("own" in held&&held.own);
    await last.buy(0,held);
    const end=instant("2099-01-16","20:00")!;
    await assert.rejects(last.shop.simulateCancellation(()=>end));
    const statement=await last.shop.statement([{order:held.own.id,payment:1299,fee:68,refund:0}],()=>end+172800000);
    assert.match(statement.csv,/,noShow,1299,0,68/);
    assert.equal(statement.result.difference,0);
  }finally{await db.close();}
});

test("[#462 RD-01] [#462 RD-02] R-20 C-2 X-1 T-73 hosted loader discards rehearsal terms and enforces staff boundaries and the 50-order cap",async()=>{
  const db=new PGlite();
  try{
    const id=await seed(db);
    await approve(db,id);
    const source=studioRun(db,{id,revision:2}),store=source.store(true);
    const version=id+":2",buyer={role:"customer",buyer:"shopper",rehearsal:true,studioRun:true} as const;
    const staff={...buyer,role:"restaurant",buyer:""} as const;
    const hold={action:"hold",phone:"2025550100",version,units:1};
    const practice={price:100,limit:4,name:"Other item",tax:{mode:"included",rate:0}};
    const inject=async(orders:unknown[])=>db.query("UPDATE hd_studio.test_run SET state=$1::jsonb WHERE drop_id=$2",[JSON.stringify({practice,orders}),id]);
    await inject([]);
    assert.equal((await store.load()).batch.practice,undefined);
    const offer=await run(store,buyer,{action:"offer"});
    assert.ok("cents" in offer&&offer.cents===3200&&offer.limit===2&&offer.name==="Biryani Test Tray");
    assert.deepEqual(await run(store,buyer,{...hold,units:3}),{error:"input"});
    for(const action of ["staff","check","redeem"]){
      assert.deepEqual(await run(store,buyer,{action,method:"code",code:"1234"}),{error:"access"});
    }
    assert.deepEqual(await run(store,staff,hold),{error:"access"});
    assert.deepEqual(await run(store,staff,{action:"redeem",method:"code",id:randomUUID()}),{error:"selection"});
    const refunded=Array.from({length:50},(_,i)=>({id:randomUUID(),buyer:"old"+i,phone:"2025550101",units:1,expires:1,paid:1,refund:2}));
    await inject(refunded);
    assert.deepEqual(await run(store,buyer,hold),{error:"limit"});
    await inject(refunded.slice(1));
    const accepted=await run(store,buyer,hold);
    assert.ok("own" in accepted&&accepted.own);
  }finally{await db.close();}
});
