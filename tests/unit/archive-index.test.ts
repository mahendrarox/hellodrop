import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import {differentOffer} from "../approved-offer-fixture";
import {scope,migration} from "../connected-fixture";
import {studioList} from "../../lib/drops/studio-list";

test("[#535 RD-04] R-1 S-3 X-8 T-33 T-73 archived index is scoped, read-only and reversible",async()=>{
  const db=new PGlite();
  try{
    const {id,draft,store}=await differentOffer(db,"2099-01-16",true);
    const apply=(name:string)=>db.exec("BEGIN;"+migration(name)+"\nCOMMIT;");
    await apply("010_archive.up");
    const target=randomUUID();
    const other=randomUUID();
    await db.exec("SET ROLE hd_studio_app");
    await store.save({id:target,revision:0,draft});
    await store.save({id:other,revision:0,draft:{...draft,address:"99 Other Sample Road"}});
    // [#535 RD-05] R-1 S-3 T-73: active list uses the exact current
    // saved terms without exposing the draft payload or inventing stock.
    const summary=await store.listSummary();
    const active=summary.find(row=>row.id===target)!;
    assert.deepEqual(active,{id:target,revision:1,name:draft.name,restaurant:draft.restaurant,
      address:draft.address,city:draft.city,date:draft.date,start:draft.start,end:draft.end,
      price:draft.price,stock:draft.stock,status:"unknown",remaining:null});
    assert.ok(!("phone" in active)&&!("terms" in active)&&!("orders" in active));
    assert.equal(studioList(summary).filter(group=>group.restaurant===draft.restaurant).length,2);
    assert.equal(await store.archive(target,1),true);
    assert.ok(!(await store.listSummary()).some(row=>row.id===target));
    assert.ok((await store.listSummary()).some(row=>row.id===other));
    await db.exec("RESET ROLE");
    const snapshot=async()=>(await db.query("SELECT drop_id,revision,terms FROM hd_studio.drop_version ORDER BY drop_id,revision")).rows;
    const before=await snapshot();
    const index=async(workspace=scope)=>(await db.query<Record<string,unknown>>("SELECT * FROM hd_studio.archived_index($1)",[workspace])).rows;
    await apply("020_archive_index.up");
    for(const role of ["hd_run_app","anon","authenticated","service_role"]){
      await db.exec("SET ROLE "+role);
      await assert.rejects(index(),/permission denied/);
      await db.exec("RESET ROLE");
    }
    await db.exec("SET ROLE hd_studio_app");
    assert.deepEqual(await index(randomUUID()),[]);
    const archived=await index();
    assert.equal(archived.length,1);
    assert.equal(archived[0].id,target);
    assert.equal(archived[0].revision,1);
    assert.equal(archived[0].address,draft.address);
    assert.equal(archived[0].name,draft.name);
    assert.equal(archived[0].price,draft.price);
    assert.ok(!("phone" in archived[0])&&!("terms" in archived[0])&&!("orders" in archived[0]));
    assert.equal(await store.read(target),null);
    assert.ok((await store.list()).some(row=>row.id===id));
    await assert.rejects(store.save({id:target,revision:1,draft}),/changed/);
    await db.exec("RESET ROLE");
    await apply("020_archive_index.down");
    assert.deepEqual(await snapshot(),before);
    assert.equal(await store.read(target),null);
    assert.equal((await db.query("SELECT * FROM hd_studio.archived_drop WHERE drop_id=$1",[target])).rows.length,1);
    await apply("020_archive_index.up");
    assert.equal((await index())[0].id,target);
  }finally{await db.close();}
});
