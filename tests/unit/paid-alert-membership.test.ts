import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";

test("[#558 RD-01] [#558 RD-02] Paid-order membership only, private role and reversible read",async()=>{
  const db=new PGlite();
  const file=(n:string,dir:string)=>readFileSync("db/slice1/"+n+"."+dir+".sql","utf8");
  const drop="11111111-1111-4111-8111-111111111111",order="22222222-2222-4222-8222-222222222222",buyer="a".repeat(64);
  const paid={id:order,buyer,phone:"+12145550123",paid:1700000000000,code:"synthetic"};
  const query=async(target=drop,v=3,id=order,owner=buyer)=>(await db.query<{member:boolean}>(
    "SELECT hd_studio.paid_alert_member($1,$2,$3,$4) AS member",[target,v,id,owner])).rows[0].member;
  const state=async(orders:object[],patch:object={})=>{
    await db.exec("RESET ROLE");
    await db.query("UPDATE hd_studio.test_run SET state=$1::jsonb",[JSON.stringify({orders,...patch})]);
    await db.exec("SET ROLE hd_run_app");
  };
  try{
    // Minimal isolated schema matches the columns read by the candidate; 014 is real.
    await db.exec("CREATE SCHEMA hd_studio; CREATE ROLE hd_run_app; CREATE ROLE hd_studio_app; CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; GRANT USAGE ON SCHEMA hd_studio TO hd_run_app,hd_studio_app,anon,authenticated,service_role; CREATE TABLE hd_studio.drop_draft(id uuid PRIMARY KEY,restaurant_id uuid NOT NULL); CREATE TABLE hd_studio.test_run(drop_id uuid,revision integer,state jsonb); ALTER TABLE hd_studio.test_run ENABLE ROW LEVEL SECURITY; BEGIN;"+file("014_alerts","up")+file("019_paid_alert_membership","up")+"COMMIT;");
    await db.query("INSERT INTO hd_studio.drop_draft VALUES($1,'00000000-0000-4000-8000-000000000441')",[drop]);
    await db.query("INSERT INTO hd_studio.test_run VALUES($1,3,$2::jsonb)",[drop,JSON.stringify({orders:[paid]})]);
    await db.exec("INSERT INTO hd_studio.alert_member(phone) VALUES('+12145550123'); SET ROLE hd_run_app;");
    assert.equal(await query(),true);
    assert.equal(await query(drop,4),false);
    assert.equal(await query(drop,3,"33333333-3333-4333-8333-333333333333"),false);
    assert.equal(await query(drop,3,order,"b".repeat(64)),false);
    assert.equal(await query(drop,3,order,"not-a-buyer"),false);
    for(const o of [{...paid,paid:null},{...paid,code:""},{...paid,refund:1},{...paid,customerRefund:{}},{...paid,stripe:{refundDue:true}},{...paid,phone:"+12145550124"}]){
      await state([o]);assert.equal(await query(),false);
    }
    await state([paid,paid]);assert.equal(await query(),false);
    await state([paid,{...paid,buyer:"b".repeat(64)}]);assert.equal(await query(),false);
    await state([]);assert.equal(await query(),false);
    await state([paid],{cancelled:1});assert.equal(await query(),false);
    await state([paid]);
    // False for a stopped member means show the existing optional unticked form,
    // not automatic enrollment. Only a fresh, explicitly consented request may rejoin.
    const request="44444444-4444-4444-8444-444444444444",fresh="55555555-5555-4555-8555-555555555555",token="c".repeat(64);
    const join=async(id:string,consent:boolean)=>(await db.query<{joined:boolean}>(
      "SELECT hd_studio.alert_join($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS joined",
      [id,paid.phone,"","Frisco","purchased","/test","","2026-12-29-v4","Synthetic isolated consent fixture. ".repeat(5),token,consent])).rows[0].joined;
    assert.equal(await join(request,true),true);
    await db.exec("RESET ROLE; UPDATE hd_studio.alert_member SET stopped_at=now(); SET ROLE hd_run_app");
    assert.equal(await query(),false);
    assert.equal(await join(fresh,false),false);
    assert.equal(await query(),false);
    assert.equal(await join(request,true),true);
    assert.equal(await query(),false); // An old idempotent replay cannot clear STOP.
    assert.equal((await db.query<{member:boolean}>("SELECT hd_studio.alert_check($1) AS member",[token])).rows[0].member,false);
    assert.equal(await join(fresh,true),true); // New explicit tick follows the existing rejoin rule.
    assert.equal(await query(),true);
    assert.equal((await db.query<{member:boolean}>("SELECT hd_studio.alert_check($1) AS member",[token])).rows[0].member,true);
    await db.exec("RESET ROLE");
    assert.equal((await db.query<{n:number}>("SELECT count(*)::int AS n FROM hd_studio.alert_receipt")).rows[0].n,2);
    await db.exec("SET ROLE hd_run_app");
    await assert.rejects(db.query("SELECT phone FROM hd_studio.alert_member"));
    await assert.rejects(db.query("SELECT state FROM hd_studio.test_run"));
    for(const role of ["anon","authenticated","service_role","hd_studio_app"]){
      await db.exec("RESET ROLE; SET ROLE "+role);
      await assert.rejects(query());
    }
    await db.exec("RESET ROLE; BEGIN;"+file("019_paid_alert_membership","down")+"COMMIT; SET ROLE hd_run_app;");
    await assert.rejects(query());
    await db.exec("RESET ROLE");
    assert.equal((await db.query<{n:number}>("SELECT count(*)::int AS n FROM hd_studio.alert_member")).rows[0].n,1);
    assert.equal((await db.query<{n:number}>("SELECT count(*)::int AS n FROM hd_studio.test_run")).rows[0].n,1);
  }finally{await db.close();}
});
