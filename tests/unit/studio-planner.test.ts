import test,{before,after} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {openRehearsal} from "../../scripts/studio-local/database";
import {randomUUID} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import {creatorFixture} from "../fixtures/creator";
import {planner,draft,nextPickup,central,type Run} from "../../lib/studio/planner";
const native=process.env.HD321_NATIVE_TEST==="1";
const pool=native?new (require("pg").Pool)({host:"127.0.0.1",port:54921,user:"hd321",password:process.env.HD321_DB_PASSWORD,database:"postgres",max:50}):null;
const db=native?null:new PGlite();
const q=<T=Record<string,unknown>>(s:string,p:unknown[]=[])=>(
  native?pool.query(s,p):db!.query<T>(s,p)) as Promise<{rows:T[]}>;
const exec=(s:string)=>native?pool.query(s):db!.exec(s);
const f=creatorFixture(q,exec);
const admin=planner(q,f.admin,f.seller),chef=planner(q,f.staff,f.seller);
before(async()=>{
  await f.init();
  for(const file of ["006_settlement","007_studio"])await exec("begin;"+readFileSync("db/candidates/"+file+".sql","utf8")+"commit;");
});
after(async()=>native?pool.end():db!.close());
const input=()=>({request:randomUUID(),name:"Biryani Family Tray",description:"Chicken and rice · Serves 4",
  includes:"Biryani, Raita",allergens:["milk"],price:"25",processing:"1.03",quantity:25,prep:90,media:"biryani",
  ...nextPickup(new Date().toISOString())});
const ref=(r:Run)=>({id:r.id,revision:r.revision,version:r.version});
const lookup=async(id:string)=>(await admin.board()).runs.find(r=>r.id===id)!;
test("[#296 RD-03] O-2 O-9 N-10 scoped Studio reads, idempotent writes, actor and version protections",async()=>{
  const form=input(),id=await admin.save(form);
  assert.equal(await admin.save(form),id);
  await assert.rejects(admin.save({...form,price:"35"}),/already used/);
  await assert.rejects(chef.save(input()),/Staff sign-in/);
  await assert.rejects(planner(q,f.wrong,f.seller).board(),/Staff sign-in/);
  await assert.rejects(planner(q,randomUUID(),f.seller).board(),/Sign in/);
  await assert.rejects(admin.save({...input(),approved:true}),/Unexpected/);
  const board=await chef.board();
  assert.equal(board.runs.length,1);assert.equal(board.creator,null);assert.equal(board.runs[0].processing,null);
  assert.equal(central(board.runs[0].opens),form.opens);
  const r=await lookup(id);
  await assert.rejects(admin.decide({...ref(r),expected:122}),/confirm/i);
  await chef.decide({...ref(r),expected:null});
  await assert.rejects(admin.save({...input(),...ref(r),price:"27"}),/Refresh/);
  const confirmed=await lookup(id);
  assert.ok(confirmed.confirmed&&!confirmed.approved);
  await assert.rejects(admin.decide({...ref(confirmed),expected:121}),/Costs changed/);
  await admin.decide({...ref(confirmed),expected:122});
  assert.equal((await lookup(id)).approved,true);
  await assert.rejects(admin.decide({...ref(confirmed),expected:122}),/Refresh/);
  const audit=await q<{action:string}>("select action from hd_inventory.audit where target=$1 order by created_at",[id]);
  assert.deepEqual(audit.rows.map(a=>a.action),["studio_created","restaurant_confirmed","margin_review","founder_approved"]);
});
test("[#344 RD-02] T-73 R-20 reducing quantity preserves approval, price edit invalidates both decisions",async()=>{
  const id=await admin.save(input());
  await chef.decide({...ref(await lookup(id)),expected:null});
  await admin.decide({...ref(await lookup(id)),expected:122});
  const approved=await lookup(id);
  await admin.save({...input(),...ref(approved),quantity:20});
  const reduced=await lookup(id);assert.ok(reduced.approved);assert.equal(reduced.version,approved.version);
  await admin.save({...input(),...ref(reduced),quantity:20,price:"29"});
  const edited=await lookup(id);
  assert.ok(!edited.confirmed&&!edited.approved);assert.notEqual(edited.version,approved.version);
  await assert.rejects(chef.decide({...ref(approved),expected:null}),/Refresh/);
});
test("[#296 RD-03] R-2 R-3 C-20 reject losses without founder note, bad time windows, DST and invalid amounts",async()=>{
  for(const bad of [{price:"15.99"},{quantity:501},{quantity:[25]},{prep:false},{allergens:["None declared","milk"]},{media:"https://example.invalid"},
    {opens:"2030-03-10T02:30"},{opens:"2030-11-03T01:30"},{prep:166}]){
    assert.throws(()=>draft({...input(),...bad}));
  }
  assert.throws(()=>draft({...input(),opens:"2030-03-10T02:30"}),/valid Central/);
  assert.throws(()=>draft({...input(),opens:"2030-11-03T01:30"}),/occurs twice/);
  const id=await admin.save({...input(),price:"5"});
  await chef.decide({...ref(await lookup(id)),expected:null});
  const v=ref(await lookup(id));
  await assert.rejects(admin.decide({...v,expected:-178}),/founder budget/);
  await admin.decide({...v,expected:-178,note:"Synthetic test only"});
  assert.equal((await lookup(id)).approved,true);
  assert.equal((await q<{allowed:boolean}>("select has_function_privilege('service_role','hd_inventory.studio_board(uuid,uuid)','execute') allowed")).rows[0].allowed,false);
});
test("[#296 RD-03] N-3 O-2 duplicate confirmations and competing approval vs edit have one winner",async()=>{
  function oneWinner(results:PromiseSettledResult<unknown>[]){
    for(const result of results)if(result.status==="rejected")assert.match(result.reason.message,/Refresh/);
    assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  }
  const form=input();
  const ids=await Promise.all(Array.from({length:50},()=>admin.save(form)));
  assert.equal(new Set(ids).size,1);
  const current=ref(await lookup(ids[0]));
  oneWinner(await Promise.allSettled(Array.from({length:20},()=>chef.decide({...current,expected:null}))));
  const confirmed=await lookup(ids[0]);
  assert.ok(confirmed.confirmed&&!confirmed.approved);
  oneWinner(await Promise.allSettled([
    admin.save({...form,...ref(confirmed),request:randomUUID(),price:"29"}),
    admin.decide({...ref(confirmed),expected:122})
  ]));
  const last=await lookup(ids[0]);
  assert.ok((last.price===2500&&last.confirmed&&last.approved)||
    (last.price===2900&&!last.approved&&!last.confirmed));
});
test("[#296 RD-03] R-12 N-3 pause, revoked session, spoofed input and simultaneous save requests",async()=>{
  const form=input();
  const ids=await Promise.all(Array.from({length:5},()=>admin.save(form)));
  assert.equal(new Set(ids).size,1);
  assert.equal((await q<{n:number}>("select count(*)::int n from hd_inventory.audit where target=$1 and action='studio_created'",[ids[0]])).rows[0].n,1);
  await assert.rejects(admin.save({...input(),restaurant:f.other}),/Unexpected/);
  const run=await lookup(ids[0]);
  await assert.rejects(chef.decide({...ref(run),expected:null,role:"founder"}),/Unexpected/);
  await q("insert into hd_inventory.restaurant_reviews(restaurant_id,paused_at) values($1,clock_timestamp())",[f.seller]);
  assert.equal((await admin.board()).active,false);
  await assert.rejects(admin.save(input()),/unavailable/);
  await assert.rejects(chef.decide({...ref(run),expected:null}),/Refresh/);
  await q("select hd_inventory.revoke_verified_gate_session($1)",[f.staff]);
  await assert.rejects(chef.board(),/Sign in/);
});
test("[#296 RD-03] N-3 O-2 Studio drafts reopen from disk with a fresh verified session",async()=>{
  const path=mkdtempSync(join(tmpdir(),"studio-restart-"));
  let database:Awaited<ReturnType<typeof openRehearsal>>|undefined;
  try{
    async function connect(){
      database=await openRehearsal(path);
      const {q,seller}=database;
      const session=randomUUID(),principal=randomUUID();
      await q("select hd_inventory.record_verified_gate_session($1,$2,now()+interval '1 hour')",[session,principal]);
      await q("insert into hd_inventory.staff_roles(principal_id,role,expires_at) values($1,'admin',now()+interval '1 hour')",[principal]);
      return {store:planner(q,session,seller),close:()=>database!.db.close()};
    }
    const original=await connect();
    const id=await original.store.save(input());
    await original.close(); database=undefined;
    const reopened=await connect();
    const board=await reopened.store.board();
    assert.equal(board.runs.length,1);
    assert.equal(board.runs[0].id,id);
    assert.equal(board.runs[0].approved,false);
    await reopened.close();database=undefined;
  }finally{
    if(database)await (database as Awaited<ReturnType<typeof openRehearsal>>).db.close();
    rmSync(path,{recursive:true,force:true});
  }
});
