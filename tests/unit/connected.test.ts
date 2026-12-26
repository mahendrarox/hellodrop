import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {run} from "../../lib/pilot/run";
import {pickupCodeFor,checkPickupCode} from "../../lib/pilot/pickup-code";
import {readPreview} from "../../lib/feed/fixtures";
import {studioRun,runPin,optionalLookup} from "../../lib/pilot/studio-run";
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
    for(const step of ["005_test_video.down","004_test_run.down","004_test_run.up","005_test_video.up"])
      await db.exec("BEGIN;"+migration(step)+"\nCOMMIT;");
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
    for(const role of ["anon","authenticated","service_role","hd_studio_app"]){
      await db.exec("SET ROLE "+role);
      await assert.rejects(source.read(),/permission denied/);
      await db.exec("RESET ROLE");
    }
    await db.exec("SET ROLE hd_run_app");
    await assert.rejects(db.query("select hd_studio.save_draft(null,null,null,null)"),/permission denied/);
    await assert.rejects(db.query("select hd_studio.read_draft(null,null)"),/permission denied/);
    await assert.rejects(db.query("select * from hd_studio.media"),/permission denied/);
    await assert.rejects(db.query("insert into hd_studio.media default values"),/permission denied/);
    assert.equal((await db.query("select * from hd_studio.test_media($1,2,'phone')",[id])).rows.length,0);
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
    // Non-destructive operator recovery. Disable sales without losing the
    // original decisions, paid pass, approved media or ability to hand over.
    await db.exec("RESET ROLE; UPDATE hd_studio.test_run SET sales_enabled=false; SET ROLE hd_run_app");
    assert.equal(await sale.save(batch,2),false);
    assert.equal((await sale.load()).batch.paused,true);
    assert.equal((await sale.load()).batch.orders[0].pickupCode,sold.pickupCode);
    assert.equal(await source.store(false).save(batch,2),false);
    await db.exec("RESET ROLE; UPDATE hd_studio.test_run SET sales_enabled=true; SET ROLE hd_run_app");
    assert.equal((await sale.load()).batch.paused,false);
    await db.exec("RESET ROLE; SET ROLE hd_studio_app");
    await db.query("SELECT hd_studio.save_draft($1,$2,2,$3)",[scope,id,JSON.stringify({price:"34"})]);
    await db.exec("RESET ROLE; SET ROLE hd_run_app");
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
    // Model a historical, previously approved run, with the database clock
    // past cutoff. A flagged sale fails even with the correct generation.
    await db.query("INSERT INTO hd_studio.restaurant_confirmation VALUES ($1,2,$2,'2021-05-20')",[id,scope]);
    await db.exec(`INSERT INTO hd_studio.test_run(drop_id,revision,founder,approved_at,terms_digest,cutoff)
      SELECT drop_id,revision,gen_random_uuid(),'2021-05-21',encode(sha256(convert_to(terms::text,'UTF8')),'hex'),
      (terms->>'cutoff')::timestamp AT TIME ZONE 'America/Chicago' FROM hd_studio.drop_version WHERE revision=2;
      SET ROLE hd_run_app`);
    const source=studioRun(db,{id,revision:2});
    const {batch,revision}=await source.store(true).load();
    assert.equal(batch.paused,false);
    assert.equal(await source.store(true).save(batch,revision),false);
    assert.equal(await source.store(false).save(batch,revision),true);
  }finally{await db.close();}
});

test("[#447 RD-01] R-20 reject a mismatched offer even with its correct digest",async()=>{
  const db=new PGlite();
  try{
    const id=await seed(db,undefined,"34");
    await assert.rejects(approve(db,id),/Approval mismatch/);
    assert.equal((await db.query("select * from hd_studio.restaurant_confirmation")).rows.length,0);
  }finally{await db.close();}
});

test("[#447 RD-02] D-1 optional Studio outage leaves original feed available with backoff",async()=>{
  const discover=optionalLookup(30);
  let calls=0;
  const start=Date.now();
  for(let i=0;i<3;i++){
    const linked=await discover(async()=>{calls++;return new Promise<never>(()=>{});});
    const page=readPreview({kind:"route",area:"prosper",linked});
    assert.ok(page.kind==="view"&&page.view.snapshot.slides.some(s=>s.drops.some(d=>d.run.name==="Biryani Family Tray")));
  }
  assert.equal(calls,1);
  assert.ok(Date.now()-start<1500);
});

test("[#447 RD-01] S-3 hosted run requires its independent login on the customer staging host",async()=>{
  const ref="a".repeat(20),host="staging-site.hellodrop.ai";
  const id="00000000-0000-4000-8000-000000000447";
  const env={HD_STUDIO_SETUP:"1",HD_CUSTOMER_REHEARSAL_V2:"1",HD_STUDIO_RUN:id+":2",HELLODROP_ENV:"staging",
    HELLODROP_STAGING:"1",HELLODROP_ALLOW_SMS:"false",VERCEL_ENV:"preview",VERCEL_PROJECT_ID:"test",
    HD_STUDIO_PROJECT_ID:"test",LIVE_PAYMENTS:"off",HD_PILOT:"1",HD_PILOT_SERVER:"a".repeat(64),HD_REHEARSAL_KEY:"b".repeat(64),
    HELLODROP_PRODUCTION_SUPABASE_REF:"production",HELLODROP_STAGING_SUPABASE_REF:ref,
    NEXT_PUBLIC_SUPABASE_URL:"https://"+ref+".supabase.co",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"t".repeat(64),
    HD_STUDIO_REF:ref,HD_STUDIO_POOL:"aws-0-us-west-2.pooler.supabase.com",HD_RUN_PASSWORD:"x".repeat(32)};
  assert.deepEqual(runPin(env,host),{id,revision:2});
  const {NextRequest}=await import("next/server");
  const {POST}=await import("../../app/access/route");
  const original=process.env;
  try{
    process.env={...original,...env,HD_ACCESS_DIGESTS:["a","b","c"].map(c=>c.repeat(64)).join(".")};
    const origin="https://"+host;
    const res=await POST(new NextRequest(origin+"/access",{method:"POST",body:"action=logout",
      headers:{host,origin,"content-type":"application/x-www-form-urlencoded",cookie:"__Host-hd-studio-buyer=old; hd-studio-buyer=old"}}));
    assert.equal(res.status,303);
    for(const name of ["__Host-hd-studio-buyer","hd-studio-buyer"]){
      const cookie=res.cookies.get(name);
      assert.ok(cookie&&cookie.value===""&&cookie.maxAge===0&&cookie.secure&&cookie.httpOnly&&cookie.path==="/"&&!cookie.domain);
    }
  }finally{process.env=original;}
  for(const h of ["www.hellodrop.ai","studio.hellodrop.ai","staging-studio.hellodrop.ai"])assert.equal(runPin(env,h),undefined);
  assert.equal(runPin({...env,HD_RUN_PASSWORD:undefined,HD_STUDIO_PASSWORD:"z".repeat(32)},host),undefined);
  for(const [k,v] of Object.entries({VERCEL_ENV:"production",HD_STUDIO_REF:"wrong",HD_STUDIO_PROJECT_ID:"other",
    HELLODROP_ALLOW_SMS:"true",LIVE_PAYMENTS:"on",HD_STRIPE_TEST:"1"}))assert.equal(runPin({...env,[k]:v},host),undefined);
});

test("[#447 RD-01] [#447 RD-03] R-20 S-3 T-73 T-33 approved video upgrade preserves paid passes and inventory",async()=>{
  const db=new PGlite();
  try{
    const id=await seed(db,undefined,undefined,"004");
    await approve(db,id);
    const prev=studioRun(db,{id,revision:2}),sale=prev.store(true),version=id+":2";
    const actor={role:"customer" as const,buyer:"test",studioRun:true,rehearsal:true};
    const hold={action:"hold",units:2,phone:"2025550101",version};
    await run(sale,actor,hold);
    const order=(await sale.load()).batch.orders[0];
    await run(sale,actor,{action:"complete",id:order.id,version});
    const before=await prev.read();
    const paid=(await sale.load()).batch.orders[0];
    assert.ok(paid.paid&&paid.pickupCode&&paid.code);
    const install=async(direction:string)=>db.exec("BEGIN;"+migration("005_test_video."+direction)+"\nCOMMIT;");
    await install("up");await install("down");await install("up");
    assert.deepEqual(await prev.read(),before);
    const video=crypto.randomUUID();
    await db.query("INSERT INTO hd_studio.media VALUES ($1,'video/mp4',$2)",[video,Buffer.from("fixture")]);
    const edit=(changes:object)=>db.query("SELECT hd_studio.save_draft($1,$2,2,$3)",[scope,id,JSON.stringify(changes)]);
    const poster=crypto.randomUUID();
    await db.query("INSERT INTO hd_studio.media VALUES ($1,'image/webp',$2)",[poster,Buffer.from("replacement")]);
    // Each refusal must leave the exact existing run, both decisions and stock
    // unchanged, even inside a larger operator transaction.
    const snapshot=async()=>({
      run:(await db.query("SELECT * FROM hd_studio.test_run")).rows,
      decisions:(await db.query("SELECT * FROM hd_studio.restaurant_confirmation")).rows,
      history:(await db.query("SELECT * FROM hd_studio.test_run_history")).rows,
      stock:(await sale.load()).batch.quantity
    });
    const refused=async(target:string,options:Parameters<typeof approve>[2],error=/Approval mismatch/)=>{
      const original=await snapshot();
      assert.deepEqual(original.history,[]);
      await db.exec("SAVEPOINT decision");
      await assert.rejects(approve(db,target,options),error);
      await db.exec("ROLLBACK TO decision; RELEASE decision");
      assert.deepEqual(await snapshot(),original);
    };
    await db.exec("BEGIN");
    await refused(id,{version:2});
    await db.exec("ROLLBACK");
    for(const changes of [
      {poster},{video:""},{video:before.terms.video},{video:crypto.randomUUID()},
      {video,contents:"different raita"},{video,price:"33"},{video,stock:"21"},
      {video,date:"2099-07-05",cutoff:"2099-07-05T16:00"},{video,cutoff:"2099-07-04T15:00"},
      {video,start:"17:00"},{video,end:"21:00"}
    ]){
      await db.exec("BEGIN");
      await edit(changes);
      await refused(id,{version:3});
      await db.exec("ROLLBACK");
    }
    await db.exec("BEGIN");
    const other=crypto.randomUUID();
    for(const rev of [0,1,2])await db.query("SELECT hd_studio.save_draft($1,$2,$3,$4)",
      [scope,other,rev,JSON.stringify({...before.terms,video})]);
    await refused(other,{version:3});
    await db.exec("ROLLBACK");
    await edit({video});
    const next=studioRun(db,{id,revision:3});
    await assert.rejects(next.read(),/Unapproved/);
    assert.ok((await sale.load()).batch.paused);
    await db.exec("BEGIN");
    // The fixture always supplies scope as the restaurant actor.
    for(const override of [{hash:"0".repeat(64)},{founder:scope},{until:new Date(0)},{version:2},{version:1}])
      await refused(id,{version:3,...override});
    await db.exec(`UPDATE hd_studio.test_run SET state=jsonb_set(state,'{orders}',(state->'orders')||'[{"expires":4102444800000}]')`);
    await refused(id,{version:3},/pending hold/);
    await db.exec("ROLLBACK");
    assert.deepEqual((await prev.read()).state,before.state);
    for(const role of ["anon","authenticated","service_role","hd_studio_app","hd_run_app"]){
      await db.exec("SET ROLE "+role);
      await assert.rejects(db.query("SELECT * FROM hd_studio.test_run_history"),/permission denied/);
      await assert.rejects(db.query("SELECT hd_studio.activate_test(null,null,null,null,null,null,null)"),/permission denied/);
      await db.exec("RESET ROLE");
    }
    await approve(db,id,{version:3});
    assert.deepEqual((await db.query("SELECT revision FROM hd_studio.test_run_history")).rows,[{revision:2}]);
    await assert.rejects(install("down"),/retained/);
    await db.exec("ROLLBACK; SET ROLE hd_run_app");
    await assert.rejects(prev.read(),/Unapproved/);
    assert.equal(await sale.save((await next.store(true).load()).batch,before.generation),false);
    const after=await next.read();
    assert.equal(after.generation,before.generation+1);
    assert.deepEqual(after.state,before.state);
    assert.equal(after.is_current,true);
    assert.equal((await next.media("video"))?.mime,"video/mp4");
    const offer=await run(next.store(true),actor,{action:"offer"});
    assert.ok("receipt" in offer&&offer.receipt&&offer.receipt.code===paid.code&&
      "pickupCode" in offer.receipt&&offer.receipt.pickupCode===paid.pickupCode);
    assert.deepEqual(await run(next.store(true),{...actor,buyer:"new"},{...hold,version:id+":3"}),{error:"limit"});
    const staff={role:"restaurant" as const,buyer:"",studioRun:true,rehearsal:true,handover:true};
    const redeem={action:"redeem",simulatePickup:true,id:paid.id};
    await run(next.store(false),staff,redeem);
    const again=await run(next.store(false),staff,redeem);
    assert.ok("error" in again&&again.error==="used");
  }finally{await db.close();}
});

test("[#447 RD-01] [#447 RD-02] R-20 T-73 S-3 paused Studio claims refuse before expired hold cleanup",async()=>{
  const db=new PGlite();
  try{
    const id=await seed(db);
    await approve(db,id);
    const source=studioRun(db,{id,revision:2}),sale=source.store(true);
    const actor={role:"customer" as const,buyer:"buyer",studioRun:true,rehearsal:true};
    const hold={action:"hold",units:1,phone:"2025550101",version:id+":2"};
    await run(sale,actor,hold);
    const {batch}=await sale.load();
    const expired=batch.orders[0].expires+1;
    const cutoff=batch.pickupSlot!.start-batch.leadMinutes!*60000;
    assert.ok(expired<cutoff);
    const check=async(now:number)=>{
      const before=await source.read();
      let writes=0;
      const observed={...sale,save:(...args:Parameters<typeof sale.save>)=>{writes++;return sale.save(...args);}};
      assert.deepEqual(await run(observed,actor,hold,()=>now),{error:"paused"});
      assert.equal(writes,0);
      assert.deepEqual(await source.read(),before);
    };
    await db.exec("UPDATE hd_studio.test_run SET sales_enabled=false");
    await check(expired);
    await db.exec("UPDATE hd_studio.test_run SET sales_enabled=true");
    await check(cutoff);
    await db.query("SELECT hd_studio.save_draft($1,$2,2,$3)",[scope,id,JSON.stringify({price:"34"})]);
    await check(expired);
  }finally{await db.close();}
});

test("[#447 RD-01] [#447 RD-03] R-20 S-3 T-73 T-33 fresh installation approves v3 first, then sells and redeems once",async()=>{
  const db=new PGlite();
  try{
    const id=await seed(db),video=crypto.randomUUID();
    await db.query("INSERT INTO hd_studio.media VALUES ($1,'video/mp4',$2)",[video,Buffer.from("v3")]);
    await db.query("SELECT hd_studio.save_draft($1,$2,2,$3)",[scope,id,JSON.stringify({video})]);
    const source=studioRun(db,{id,revision:3});
    await assert.rejects(source.read(),/Unapproved/);
    await assert.rejects(approve(db,id,{version:3,founder:scope}),/Approval mismatch/);
    await approve(db,id,{version:3});
    assert.deepEqual((await db.query("SELECT revision FROM hd_studio.restaurant_confirmation")).rows,[{revision:3}]);
    assert.deepEqual((await db.query("SELECT * FROM hd_studio.test_run_history")).rows,[]);
    await db.exec("SET ROLE hd_run_app");
    await assert.rejects(db.query("SELECT * FROM hd_studio.test_run"),/permission denied/);
    await assert.rejects(db.query("SELECT hd_studio.activate_test(null,null,null,null,null,null,null)"),/permission denied/);
    assert.equal((await source.read()).generation,0);
    assert.equal((await source.read()).is_current,true);
    assert.equal((await source.media("poster"))?.mime,"image/webp");
    assert.equal(Buffer.from((await source.media("video"))!.bytes).toString(),"v3");
    const sale=source.store(true),version=id+":3";
    assert.deepEqual((await sale.load()).batch.orders,[]);
    const customer={role:"customer" as const,buyer:"new",studioRun:true,rehearsal:true};
    await run(sale,customer,{action:"hold",version,units:1,phone:"2025550101"});
    const {id:order}=(await sale.load()).batch.orders[0];
    await run(sale,customer,{action:"complete",version,id:order});
    const paid=(await sale.load()).batch.orders[0];
    assert.ok(paid.paid&&paid.code&&paid.pickupCode);
    const staff={role:"restaurant" as const,buyer:"",studioRun:true,rehearsal:true,handover:true};
    const redeem={action:"redeem",simulatePickup:true,id:order};
    await run(source.store(false),staff,redeem);
    assert.ok((await sale.load()).batch.orders[0].used);
    const duplicate=await run(source.store(false),staff,redeem);
    assert.ok("error" in duplicate&&duplicate.error==="used");
  }finally{await db.close();}
});
