import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import {differentOffer} from "../approved-offer-fixture";
import {scope,migration} from "../connected-fixture";

test("[#478 RD-01] R-1 S-3 X-8 T-33 T-73 archived versions retain orders and media and cannot be reopened",async()=>{
 const db=new PGlite();
 try{
   const {id,open,prior,store,draft}=await differentOffer(db,"2099-01-16",true);
   const apply=(direction:string)=>db.exec("BEGIN;"+migration("010_archive."+direction)+"\nCOMMIT;");
   const rows=async()=>(await db.query("select drop_id,revision,state,terms_digest from hd_studio.test_run order by drop_id")).rows;
   const before=await rows();
   await apply("up");await apply("down");assert.deepEqual(await rows(),before);
   await apply("up");await open();
   const {old}=prior;
   for(const role of ["hd_run_app","anon","authenticated","service_role"]){
     await db.exec("SET ROLE "+role);
     await assert.rejects(store.archive(old,1),/permission denied/);
     await db.exec("RESET ROLE");
   }
   for(const pending of [{stripe:{session:"pending"}},{paid:1,stripe:{refundDue:true,failed:true}},{expires:Date.now()+60000}]){
     await db.exec("BEGIN");
     try{
       await db.query("update hd_studio.test_run set state=$1 where drop_id=$2",[JSON.stringify({orders:[pending]}),old]);
       assert.equal(await store.archive(old,1),false);
     }finally{await db.exec("ROLLBACK");}
   }
   const all=await rows();
   await db.exec("SET ROLE hd_studio_app");
   await assert.rejects(db.query("SELECT * FROM hd_studio.archived_drop"),/permission denied/);
   assert.equal((await db.query<{ok:boolean}>("select hd_studio.archive_drop($1,$2,1) ok",[randomUUID(),old])).rows[0].ok,false);
   assert.equal(await store.archive(id,3),false);
   await store.save({id,revision:3,draft:{...draft,date:"2021-01-01"}});
   assert.equal(await store.archive(id,4),false);
   assert.equal(await store.archive(old,2),false);
   assert.equal(await store.archive(old,1),true);
   assert.equal(await store.archive(old,1),false);
   assert.equal(await store.read(old),null);
   assert.deepEqual((await store.list()).map(r=>r.id),[id]);
   await assert.rejects(store.save({id:old,revision:1,draft}),/changed/);
   const blank=randomUUID();
   await store.save({id:blank,revision:0,draft});
   assert.equal(await store.archive(blank,1),true);
   await db.exec("RESET ROLE");
   await assert.rejects(db.query("update hd_studio.test_run set sales_enabled=true where drop_id=$1",[old]),/changed/);
   assert.deepEqual(await rows(),all);
   const pass=await db.query("select state from hd_studio.test_snapshot($1,1)",[old]);
   assert.equal(pass.rows.length,1);
   assert.ok((await db.query<{n:number}>("select count(*)::int n from hd_studio.media")).rows[0].n);
   await assert.rejects(apply("down"),/Preserve archive/);
   await db.exec("ROLLBACK");
 }finally{await db.close();}
});
