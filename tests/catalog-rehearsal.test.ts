import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import {differentOffer} from "./approved-offer-fixture";
import {migration,scope} from "./connected-fixture";
import {pickupCodeFor} from "../lib/pilot/pickup-code";
import {studioRun} from "../lib/pilot/studio-run";

test("[#483 RD-01] [#483 RD-02] R-1 S-3 X-8 D-7 T-33 T-73 T-74 Five independent test offers with role separation, stock, sales stop and collision guards",async()=>{
 const db=new PGlite();
 const apply=(name:string)=>db.exec("BEGIN;"+migration(name)+"\nCOMMIT;");
 const query=async(sql:string,...args:unknown[])=>(await db.query(sql,args)).rows;
 const role=(who:string)=>db.exec("RESET ROLE;SET ROLE "+who);
 try{
  const {store,draft,id,prior}=await differentOffer(db,"2099-01-16",true);
  await apply("010_archive.up");
  const old=()=>query("select drop_id,state from hd_studio.test_run where drop_id=$1",prior.old);
  const original=await old();
  await apply("011_catalog.up");await apply("011_catalog.down");await apply("011_catalog.up");
  assert.deepEqual(await old(),original);
  const founder=randomUUID(),owner=randomUUID();
  const request=(key:string,v=1)=>query("select hd_studio.request_review($1,$2)",key,v);
  const accept=(key:string,v=1)=>query("select hd_studio.accept_review($1,$2,$3)",key,v,owner);
  const publish=(key:string,actor:string=founder,v=1)=>query("select hd_studio.publish_review($1,$2,$3)",key,v,actor);
  const market=()=>query("select * from hd_studio.market_versions() where selling");
  const list=()=>query("select status,remaining from hd_studio.publication_list() where id=$1",id);
  const media=()=>query("select mime from hd_studio.review_media($1,3,'poster')",id);
  await role("hd_run_app");
  await assert.rejects(list(),/permission denied/);
  assert.deepEqual(await media(),[]);
  assert.equal((await market()).length,0);
  await assert.rejects(accept(id,3),/Review unavailable/);
  await assert.rejects(request(id,3),/permission denied/);
  await role("hd_studio_app");
  await request(id,3);
  assert.deepEqual(await list(),[{status:"In review",remaining:null}]);
  await assert.rejects(media(),/permission denied/);
  await assert.rejects(accept(id,3),/permission denied/);
  await assert.rejects(publish(id,founder,3),/Approval required/);
  await role("hd_run_app");await accept(id,3);assert.deepEqual(await media(),[{mime:"image/webp"}]);
  await assert.rejects(publish(id,founder,3),/permission denied/);
  await role("hd_studio_app");
  assert.deepEqual(await list(),[{status:"Approved",remaining:null}]);
  await assert.rejects(publish(id,owner,3),/Approval required/);
  await store.save({id,revision:3,draft:{...draft,price:"33"}});
  await assert.rejects(publish(id,founder,3),/Offer unavailable/);
  await assert.rejects(publish(id,founder,4),/Approval required/);
  const ids=Array.from({length:5},()=>randomUUID());
  for(const [index,key] of ids.entries()){
    await store.save({id:key,revision:0,draft:{...draft,name:"Tray "+index,price:String(15+index),restaurant:index<2?"Same Kitchen":"Kitchen "+index}});
    await request(key);
  }
  await role("hd_run_app");
  assert.deepEqual(await media(),[]);
  assert.equal((await query("select * from hd_studio.review_queue()")).length,5);
  for(const key of ids)await accept(key);
  await role("hd_studio_app");
  for(const key of ids)await publish(key);
  await assert.rejects(publish(ids[0]),/Offer unavailable/);
  await role("hd_run_app");
  assert.equal((await market()).length,5);
  const hold=(n:number)=>({id:randomUUID(),buyer:"buyer",phone:"2025550111",units:1,
    expires:Date.now()+300000,pickupCode:pickupCodeFor(n,true),stripe:{} as Record<string,unknown>});
  const save=(index:number,generation:number,orders:object[])=>query("SELECT hd_studio.save_test($1,1,$2,$3::jsonb,false) ok",
    ids[index],generation,JSON.stringify({mode:"test",orders,audit:[],misses:[]}));
  const orders=ids.map((_,i)=>hold(i));
  const ok=[{ok:true}];
  assert.deepEqual(await save(0,0,[orders[0]]),ok);
  await assert.rejects(save(1,0,[{...orders[1],pickupCode:orders[0].pickupCode}]),/unique constraint/);
  await assert.rejects(save(1,0,[{...orders[1],id:orders[0].id}]),/active_pickup_order_id_key/);
  // The pin-only path goes straight through studioRun without a catalog wrapper.
  const direct=studioRun(db,{id:ids[1],revision:1,card:true}).store(false);
  const first=await direct.load();
  const retry={...first.batch,orders:[{...orders[1],pickupCode:orders[0].pickupCode}]};
  assert.equal(await direct.save(retry,first.revision),false);
  assert.equal((await direct.load()).batch.orders.length,0);
  await assert.rejects(direct.save({...first.batch,orders:[{...orders[1],id:orders[0].id}]},first.revision),
    /active_pickup_order_id_key/);
  assert.equal(await direct.save({...first.batch,orders:[orders[1]]},first.revision),true);
  for(let i=2;i<5;i++)assert.deepEqual(await save(i,0,[orders[i]]),ok);
  for(let i=0;i<5;i++){
    const {batch}=await studioRun(db,{id:ids[i],revision:1,card:true}).store(false).load();
    assert.deepEqual(batch.orders.map(o=>o.id),[orders[i].id]);
    assert.equal(batch.quantity,13);
    assert.equal(batch.messageTerms!.name,"Tray "+i);
  }
  for(const [i,o] of orders.entries()){
    o.stripe.session="cs_test_"+i;
    if(i===1)await assert.rejects(save(i,1,[{...o,stripe:orders[0].stripe}]),/unique constraint/);
    assert.deepEqual(await save(i,1,[o]),ok);
  }
  await role("hd_studio_app");
  assert.deepEqual(await query("select hd_studio.stop_sales($1,1) ok",ids[1]),ok);
  assert.deepEqual(await query("select status,remaining from hd_studio.publication_list() where id=$1",ids[1]),[{status:"Stopped",remaining:12}]);
  await role("hd_run_app");
  assert.equal((await market()).length,4);
  assert.deepEqual(await save(1,3,[orders[1],hold(9)]),[{ok:false}]);
  const paid=orders.map((o,i)=>({...o,paid:Date.now(),code:randomUUID(),stripe:{...o.stripe,intent:"pi_"+i,event:"evt_"+i}}));
  for(const [i,o] of paid.entries()){
    if(i===1)await assert.rejects(save(1,3,[{...o,stripe:{...o.stripe,intent:"pi_0"}}]),/unique constraint/);
    assert.deepEqual(await save(i,i===1?3:2,[o]),ok);
  }
  // A phone left in the editor must not unpublish a paid offer.
  const snapshot=()=>query("select * from hd_studio.test_snapshot($1,1)",ids[0]);
  const before=await snapshot();
  const selling=await market();
  await role("hd_studio_app");
  const published=()=>query("select * from hd_studio.publication_list() where id=$1",ids[0]);
  const board=await published();
  assert.equal(board.length,1);
  assert.deepEqual(await query("select status,remaining from hd_studio.publication_list() where id=$1",ids[0]),[{status:"Open",remaining:12}]);
  const edit=(id:string)=>store.save({id,revision:1,draft:{...draft,price:"99"}});
  await assert.rejects(edit(ids[0]),/Published Drop is locked/);
  await assert.rejects(edit(ids[1]),/Published Drop is locked/); // stopped
  await assert.rejects(query("select hd_studio.save_draft($1,$2,1,$3)",scope,ids[0],'{"price":"40"}'),/Published Drop is locked/);
  assert.deepEqual(await published(),board);
  const copy=randomUUID();
  await store.save({id:copy,revision:0,draft:(await store.read(ids[0]))!.draft});
  await assert.rejects(publish(copy),/Approval required/);
  await request(copy);
  await assert.rejects(publish(copy),/Approval required/);
  await role("hd_run_app");
  assert.deepEqual(await market(),selling);
  assert.deepEqual(await snapshot(),before);
  assert.deepEqual((await studioRun(db,{id:ids[0],revision:1,card:true}).store(false).load()).batch.orders,[paid[0]]);
  const ask=paid.map(o=>({...o,stripe:{...o.stripe,refundDue:true,refundRequestedAt:Date.now()}}));
  const done=ask.map((o,i)=>({...o,refund:Date.now(),stripe:{...o.stripe,refundDue:false,refundId:"re_"+i}}));
  for(const [i,o] of ask.entries()){
    const gen=i===1?4:3;
    assert.deepEqual(await save(i,gen,[o]),ok);
    if(i===1)await assert.rejects(save(1,gen+1,[{...done[1],stripe:{...done[1].stripe,refundId:"re_0"}}]),/unique constraint/);
    assert.deepEqual(await save(i,gen+1,[done[i]]),ok);
  }
  await db.exec("RESET ROLE");assert.deepEqual(await old(),original);
  // Existing paid and picked up test rows are historical. Their pickup
  // windows have ended. Active reservations survive refunds until pickup end.
  const reserved=()=>query("SELECT pickup_code FROM hd_studio.active_pickup");
  assert.equal((await reserved()).length,5);
  await db.query("UPDATE hd_studio.active_pickup SET ends_at=statement_timestamp()-interval '1 second' WHERE drop_id=$1",[ids[2]]);
  await db.query("UPDATE hd_studio.test_run SET state=state WHERE drop_id=$1",[ids[0]]);
  assert.equal((await reserved()).length,4);
  assert.equal((await query("SELECT FROM hd_studio.catalog_identity")).length,5);
  // A legacy handover temporarily leaves no pinned run. The catalog rows
  // remain active, but cannot be selected as a predecessor or rewritten.
  const publications=()=>query("SELECT * FROM hd_studio.test_run WHERE catalog ORDER BY drop_id");
  const frozen=await publications();
  const next=randomUUID();
  await query("SELECT hd_studio.save_draft($1,$2,0,terms) FROM hd_studio.drop_version WHERE drop_id=$3 AND revision=2",scope,next,id);
  const advance=(previous:string)=>query(`select hd_studio.next_test($1,1,drop_id,revision,
    encode(sha256(convert_to(terms::text,'UTF8')),'hex'),
    (terms->>'cutoff')::timestamp AT TIME ZONE 'America/Chicago',$3,$4)
    from hd_studio.drop_version where drop_id=$2 and revision=1`,previous,next,scope,founder);
  await assert.rejects(advance(ids[0]),/Previous run unavailable/);
  await advance(prior.old);
  assert.deepEqual(await query("SELECT drop_id FROM hd_studio.test_run WHERE singleton AND NOT catalog"),[{drop_id:next}]);
  assert.deepEqual(await publications(),frozen);
  assert.deepEqual(await old(),original);
  await assert.rejects(apply("011_catalog.down"),/Preserve decisions/);
  await db.exec("ROLLBACK");
 }finally{await db.close();}
});
