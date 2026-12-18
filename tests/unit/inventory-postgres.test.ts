import "./inventory-concurrency";
import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { PGlite } from "@electric-sql/pglite";
import { readFeed, type FeedTables } from "../../lib/feed/model";

// Test the SQL itself on a disposable in-memory Postgres, never a URL from env.
const migration = readFileSync("db/candidates/001_inventory.sql","utf8");
const db = new PGlite();
const query = (sql:string) => db.query<Record<string,unknown>>(sql);
const reject = (sql:string, reason:RegExp) => assert.rejects(query(sql),reason);
const roles = "create role anon; create role authenticated; create role service_role bypassrls;";
const confirm = "confirmed_by='restaurant',confirmed_version=offer_version,confirmation_channel='link'";
const approve = "approved_by='founder',approved_version=offer_version";
const chef = "00000000-0000-4000-8000-000000000001";
const founder = "00000000-0000-4000-8000-000000000002";
const other = "00000000-0000-4000-8000-000000000003";
const chefSession = "00000000-0000-4000-8000-000000000011";
const founderSession = "00000000-0000-4000-8000-000000000012";
const otherSession = "00000000-0000-4000-8000-000000000013";
type Gate = "restaurant" | "founder";
type Intent = { id: string; offer_version: string; ticket: string; gate: Gate };
async function runIdentity(n=1) {
  const row=(await db.query<{id:string;offer_version:string}>(
    "select id,offer_version from hd_inventory.drop_runs where run_number=$1",[n])).rows[0];
  assert.ok(row);
  return row;
}
async function issue(gate:Gate,n=1,session=gate==="restaurant"?chefSession:founderSession):Promise<Intent> {
  const row=await runIdentity(n);
  const result=await db.query<{ticket:string}>(
    "select hd_inventory.issue_gate_ticket($1,$2,$3,$4) as ticket",[session,row.id,row.offer_version,gate]);
  return {...row,ticket:result.rows[0].ticket,gate};
}
async function decide(intent:Intent) {
  await db.query("select hd_inventory.decide_offer($1,$2,$3,$4)",[intent.ticket,intent.id,intent.offer_version,intent.gate]);
}
async function gate(g:Gate,n=1,session?:string) {
  await decide(await issue(g,n,session));
}
async function asRole<T>(role:string,fn:()=>Promise<T>):Promise<T> {
  await query("set role "+role);
  try { return await fn(); } finally { await query("reset role"); }
}
const edit = (set:string, n=1) => `update drop_runs set ${set} where run_number=${n}`;
const run = (n=1, opens="interval '1 day'") => `
  insert into drop_runs (drop_id,run_number,name,description,includes,allergens,price_cents,
    quantity,opens_at,closes_at,use_starts_at,use_ends_at,use_window_text,prep_lead_minutes,video_url,poster_url)
  select id,${n},'Family Biryani','Chicken and rice.',array['1 tray'],array['milk'],2500,25,
    clock_timestamp()+${opens},now()+interval '2 days',now()+interval '2 days 45 minutes',
    now()+interval '2 days 3 hours','Restaurant pickup',30,'clip.mp4','poster.jpg' from drops`;
const seller = (n:number, cuisine=n, area="north", terms="now()") => `
  insert into restaurants(area_id,cuisine_id,slug,name,address,status,terms_accepted_at)
  select a.id,c.id,'seller-${n}','Test seller','Test address','active',${terms}
    from areas a cross join cuisines c where a.slug='${area}' and c.slug='food-${cuisine}'`;
const feed = async () => {
  // Use the same JSON values the server reader consumes (including ISO timestamps).
  const tables = (await query(`select json_build_object(
    'areas',(select json_agg(a) from areas a), 'cuisines',(select json_agg(c) from cuisines c),
    'restaurants',(select json_agg(r) from restaurants r), 'drops',(select json_agg(d) from drops d),
    'drop_runs',(select json_agg(b) from drop_runs b)) as data`)).rows[0].data as FeedTables;
  return readFeed(tables,Date.now()).slides[0]?.drops[0]?.run;
};
before(async () => {
  await db.exec(roles + "begin;" + migration + "commit;set search_path=hd_inventory,pg_catalog;");
  await db.exec(`
    insert into areas(slug,name,time_zone,is_default) values
      ('north','North','America/Chicago',true),('south','South','America/Chicago',false);
    insert into cuisines(slug,label) select 'food-'||n,'Food '||n from generate_series(1,8)n;
    ${seller(1)};
    insert into drops(restaurant_id,slug,dish_key,status)
      select id,'family-biryani','biryani','active' from restaurants;
    insert into approval_authorities(principal_id,gate,restaurant_id,expires_at)
      select '${chef}','restaurant',id,now()+interval '1 hour' from restaurants;
    insert into approval_authorities(principal_id,gate,expires_at) values
      ('${founder}','founder',now()+interval '1 hour');
    select hd_inventory.record_verified_gate_session('${chefSession}','${chef}',now()+interval '1 hour');
    select hd_inventory.record_verified_gate_session('${founderSession}','${founder}',now()+interval '1 hour');
    select hd_inventory.record_verified_gate_session('${otherSession}','${other}',now()+interval '1 hour');
    create role mock_gate_verifier;
    create role mock_gate_executor;
    grant usage on schema hd_inventory to mock_gate_verifier,mock_gate_executor;
    grant execute on function hd_inventory.record_verified_gate_session(uuid,uuid,timestamptz),
      hd_inventory.revoke_verified_gate_session(uuid),hd_inventory.issue_gate_ticket(uuid,uuid,uuid,text) to mock_gate_verifier;
    grant execute on function hd_inventory.decide_offer(text,uuid,uuid,text) to mock_gate_executor;
  `);
});
after(async () => { await db.close() });
async function resetRuns() {
  await db.exec("truncate hd_inventory.approval_tickets,hd_inventory.drop_runs");
  await query(run());
}

test("[#325 RD-01] §4 N-10 T-71 private catalog, constrained identities and fail-closed collision",async()=>{
  const res = await query(`select relname,relrowsecurity from pg_class
    where relnamespace='hd_inventory'::regnamespace and relkind='r' order by relname`);
  assert.deepEqual(res.rows.map(r=>r.relname),["approval_authorities","approval_tickets","areas","audit","cuisines","drop_runs","drops","restaurants","verified_gate_sessions"]);
  assert.ok(res.rows.every(r=>r.relrowsecurity));
  await reject("update restaurants set cuisine_id=gen_random_uuid()",/foreign key/);
  await reject("update cuisines set label='Too long to display'",/check constraint/);
  await reject("insert into drops(restaurant_id,slug,dish_key) select restaurant_id,slug,'other' from drops",/unique/);
  await reject("update drops set dish_key='other'",/new Drop/);
  await reject("update areas set is_default=true where slug='south'",/unique/);
  for(const role of ["anon","authenticated","service_role"]){
    await query("set role "+role);
    try {
      for(const row of res.rows){
        await reject("select * from hd_inventory."+row.relname,/permission denied/);
        await reject("insert into hd_inventory."+row.relname+" default values",/permission denied/);
      }
    } finally {await query("reset role")}
  }
  // Even if a later grant accidentally admits a browser role, RLS still denies it.
  await db.exec("begin; grant usage on schema hd_inventory to anon; grant select on hd_inventory.restaurants to anon; set local role anon;");
  try {assert.equal((await query("select * from hd_inventory.restaurants")).rows.length,0)}
  finally {await query("rollback")}
  await assert.rejects(db.exec("begin;"+migration+"commit;"),/already exists/);
  await query("rollback");
  assert.equal((await query("select * from areas")).rows.length,2);
});

test("[#325 RD-02] R-4 R-5 T-17 seven active pilot slots, one per cuisine, separately per area",async()=>{
  await reject(seller(2,2,"north","null"),/accept terms/);
  await reject(seller(2,1),/pilot_cuisine/);
  for(let n=2;n<=7;n++)await query(seller(n));
  await reject(seller(8),/no available pilot slot/);
  await query(seller(1,1,"south"));
  await query("update restaurants set status='paused' where slug='seller-2'");
  await query(seller(8));
  await reject("update restaurants set status='active' where slug='seller-2'",/no available pilot slot/);
  assert.deepEqual((await query("select count(*)::int n from restaurants where status='active' group by area_id order by n")).rows,[{n:1},{n:7}]);
});

test("[#325 RD-03] C-20 §12 T-20 supporting checks on time, price, pickup, allergens and counts",async()=>{
  await resetRuns();
  for(const set of [
    "price_cents=555","price_cents=400","price_cents=20100","quantity=4","quantity=501",
    "max_units_per_phone=5","max_units_per_phone=0","paid_units=-1","held_units=-1",
    "allergens='{}'","allergens='{milk,NULL}'","allergens=array['milk','None declared']",
    "allergens='{unknown}'","includes='{}'","name='BIRYANI'","format='dine_in'",
    "prep_lead_minutes=31","closes_at=opens_at","use_ends_at=use_starts_at"
  ])await reject(edit(set),/check constraint/);
  await reject(edit("held_units=1"),/draft or scheduled/);
  await reject(run(2,"interval '-1 minute'"),/future/);
  await query(edit("allergens=array['None declared'],max_units_per_phone=1"));
});

test("[#325 RD-04] R-1 R-10 T-73 only sequential, current-version decisions make a batch visible",async()=>{
  await resetRuns();
  assert.equal(await feed(),undefined);
  await reject(edit(approve),/confirmed current/);
  await reject(edit(confirm+","+approve),/separately/);
  await reject(edit("approved_at=now()"),/immutable/);
  await reject(edit("offer_version=gen_random_uuid()"),/immutable/);
  await reject(edit("confirmed_by='seller',confirmed_version=gen_random_uuid()"),/current version/);
  await reject(edit(confirm.replace("'link'","'phone'")),/verified decision ticket/);
  await reject(edit(confirm.replace("'link'","'board'")),/verified decision ticket/);
  await gate("restaurant");
  assert.equal(await feed(),undefined);
  await reject(edit("approved_by='founder',approved_version=gen_random_uuid()"),/confirmed current/);
  await reject(edit(approve+",price_cents=2800"),/separately/);
  await gate("founder");
  assert.equal((await feed())?.price_cents,2500);
  await query(run(2));
  await gate("restaurant",2);
  await assert.rejects(gate("founder",2),/already has/);
  await query(edit("quantity=20,max_units_per_phone=2"));
  assert.equal((await feed())?.quantity,20);
  const prior = (await query("select offer_version from drop_runs where run_number=1")).rows[0].offer_version;
  await query(edit("price_cents=2600"));
  assert.equal(await feed(),undefined);
  const decisions = await query(`select actor,action,after_data->>'confirmation_channel' as channel
    from audit where target=(select id from drop_runs where run_number=1) order by created_at,case action when 'restaurant_confirmed' then 1 when 'founder_approved' then 2 else 3 end`);
  assert.deepEqual(decisions.rows.slice(0,2),[
    {actor:chef,action:"restaurant_confirmed",channel:"link"},
    {actor:founder,action:"founder_approved",channel:"link"}
  ]);
  assert.equal(decisions.rows[2].action,"offer_invalidated");
  await assert.rejects(db.query(edit("confirmed_version=$1,confirmed_by='restaurant'"),[prior]),/current version/);
  await reject(edit(confirm.replace("'link'","'phone'")+",confirmation_caller='Test chef'"),/verified decision ticket/);
  await gate("restaurant");
  await gate("founder");
  assert.equal((await feed())?.price_cents,2600);
  for(const mutation of ["quantity=21","max_units_per_phone=3","video_url='new.mp4'","poster_url='new.jpg'",
      "includes=array['2 trays']","prep_lead_minutes=20","opens_at=opens_at+interval '1 hour'"]){
    await query(edit(mutation));
    const decision = (await query("select confirmed_at,approved_at from drop_runs where run_number=1")).rows[0];
    assert.deepEqual(decision,{confirmed_at:null,approved_at:null});
    await gate("restaurant");
    await gate("founder");
  }
});

test("[#325 RD-03] [#325 RD-04] R-9 T-18 T-73 opened inventory is bounded, cancelled repeat falls back",async()=>{
  await db.exec("truncate hd_inventory.approval_tickets,hd_inventory.drop_runs");
  await query(run(1,"interval '3 seconds'"));
  await query(edit("closes_at=opens_at+interval '3 seconds'"));
  await gate("restaurant");
  await gate("founder");
  await sleep(3100);
  await query(edit("paid_units=6,held_units=3"));
  await reject(edit("quantity=8"),/inventory_capacity/);
  await query(edit("quantity=9"));
  await reject(edit("held_units=4"),/inventory_capacity/);
  await reject(edit("price_cents=2700"),/frozen/);
  await reject(edit("quantity=10"),/frozen/);
  await reject(edit("max_units_per_phone=2"),/frozen/);
  await sleep(3100);
  await reject(edit("held_units=4"),/No new holds/);
  await query(run(2));
  await gate("restaurant",2);
  await gate("founder",2);
  assert.equal((await feed())?.run_number,2);
  await query(edit("cancelled_at=now()",2));
  await reject(edit("cancelled_at=null",2),/final/);
  assert.equal((await feed())?.run_number,1);
  await query(edit("cancelled_at=now()"));
  await reject(edit("held_units=4"),/No new holds/);
  assert.equal(await feed(),undefined);
});

test("[#325 RD-05] N-13 rehearsal restores a disposable pre-change image and rolls back candidate DDL",async()=>{
  const source=new PGlite();
  const snapshot=await (async()=>{
    try {
      await source.exec(roles+"create table public.sentinel (n int);insert into public.sentinel values(325)");
      const image=await source.dumpDataDir();
      await source.exec("begin;"+migration+"rollback;");
      assert.equal((await source.query<Record<string,unknown>>("select to_regnamespace('hd_inventory') as n")).rows[0].n,null);
      await source.exec("begin;"+migration+"commit;update public.sentinel set n=999;");
      assert.equal((await source.query<Record<string,unknown>>("select n from public.sentinel")).rows[0].n,999);
      return image;
    }finally{await source.close()}
  })();
  const restored = new PGlite({loadDataDir:snapshot});
  try {
    assert.deepEqual((await restored.query("select n, to_regnamespace('hd_inventory') as inv from public.sentinel")).rows,
      [{n:325,inv:null}]);
    await restored.exec("begin;"+migration+"commit;");
    assert.equal((await restored.query("select * from hd_inventory.drop_runs")).rows.length,0);
  }finally {await restored.close()}
});

test("[#344 RD-01] R-1 R-20 O-9 T-73 two verified distinct actors, scope and audit",async()=>{
  await resetRuns();
  const row=await runIdentity();
  await assert.rejects(issue("restaurant",1,otherSession),/No active authority/);
  await assert.rejects(issue("founder",1,chefSession),/No active authority/);
  await assert.rejects(issue("restaurant",1,founderSession),/No active authority/);
  await query(`insert into approval_authorities(principal_id,gate,restaurant_id,expires_at)
    select '${other}','restaurant',id,now()+interval '1 hour' from restaurants where slug='seller-2'`);
  await assert.rejects(issue("restaurant",1,otherSession),/No active authority/);
  await assert.rejects(gate("founder"),/confirmed current/);
  await reject(edit(confirm),/verified decision ticket/);
  await reject(edit(confirm.replace("'link'","'phone'")+",confirmation_caller='Chef'"),/verified decision ticket/);
  await assert.rejects(db.query("select hd_inventory.record_verified_gate_session($1,$2,now()+interval '1 hour')",[chefSession,founder]),/another principal/);
  const chefIntent=await asRole("mock_gate_verifier",async()=>{
    const res=await db.query<{ticket:string}>("select hd_inventory.issue_gate_ticket($1,$2,$3,'restaurant') as ticket",[chefSession,row.id,row.offer_version]);
    return {...row,ticket:res.rows[0].ticket,gate:"restaurant" as const};
  });
  await asRole("mock_gate_executor",()=>decide(chefIntent));
  assert.equal(await feed(),undefined);
  // A different session for the SAME verified principal is not a second actor.
  const dualSession="00000000-0000-4000-8000-000000000014";
  await db.exec(`insert into approval_authorities(principal_id,gate,expires_at) values ('${chef}','founder',now()+interval '1 hour');
    select hd_inventory.record_verified_gate_session('${dualSession}','${chef}',now()+interval '1 hour')`);
  await assert.rejects(gate("founder",1,dualSession),/distinct principals/);
  await query(`update approval_authorities set revoked_at=now() where principal_id='${chef}' and gate='founder'`);
  const founderIntent=await issue("founder");
  await asRole("mock_gate_executor",()=>decide(founderIntent));
  assert.equal((await feed())?.price_cents,2500);
  const rows=(await query(`select actor,action,gate_role,restaurant_scope,decision_version,decision_channel,
    verified_session_id,decision_ticket_id,authority_id from audit where target='${row.id}' order by created_at`)).rows;
  assert.deepEqual(rows.map(r=>[r.actor,r.action,r.gate_role,r.decision_version,r.decision_channel,r.verified_session_id]),[
    [chef,"restaurant_confirmed","restaurant",row.offer_version,"link",chefSession],
    [founder,"founder_approved","founder",row.offer_version,"authenticated",founderSession]
  ]);
  assert.ok(rows.every(r=>r.restaurant_scope && r.decision_ticket_id && r.authority_id));
  assert.ok(!JSON.stringify((await query(`select * from audit where target='${row.id}'`)).rows).includes(chefIntent.ticket));
});

test("[#344 RD-01] T-73 expired and revoked sessions, tickets and authorities cannot authorize",async()=>{
  await resetRuns();
  const principal="00000000-0000-4000-8000-000000000004";
  const session="00000000-0000-4000-8000-000000000015";
  await db.exec(`insert into approval_authorities(principal_id,gate,restaurant_id,expires_at)
    select '${principal}','restaurant',id,now()+interval '1 hour' from restaurants where slug='seller-1' and area_id=(select id from areas where slug='north');
    select hd_inventory.record_verified_gate_session('${session}','${principal}',now()+interval '1 hour')`);
  const revoked=await issue("restaurant",1,session);
  await db.query("select hd_inventory.revoke_verified_gate_session($1)",[session]);
  await assert.rejects(decide(revoked),/expired, revoked/);
  await assert.rejects(issue("restaurant",1,session),/expired or revoked/);
  await assert.rejects(db.query("select hd_inventory.record_verified_gate_session($1,$2,now()+interval '1 hour')",[session,principal]),/revoked/);
  const session2="00000000-0000-4000-8000-000000000016";
  await db.query("select hd_inventory.record_verified_gate_session($1,$2,now()+interval '1 hour')",[session2,principal]);
  const expired=await issue("restaurant",1,session2);
  // Simulate time passing without timing-dependent sleeps.
  await query(`update approval_authorities set valid_from=now()-interval '2 hours',expires_at=now()-interval '1 second' where principal_id='${principal}'`);
  await assert.rejects(decide(expired),/expired, revoked/);
  await assert.rejects(issue("restaurant",1,session2),/No active authority/);
  await query(`update approval_authorities set expires_at=now()+interval '1 hour' where principal_id='${principal}'`);
  const revokedGrant=await issue("restaurant",1,session2);
  await query(`update approval_authorities set revoked_at=now() where principal_id='${principal}'`);
  await assert.rejects(decide(revokedGrant),/expired, revoked/);
  assert.equal(await feed(),undefined);
  const timed=await issue("restaurant");
  await db.query("update approval_tickets set issued_at=now()-interval '2 minutes',expires_at=now()-interval '1 second' where token_digest=sha256(convert_to($1,'UTF8'))",[timed.ticket]);
  await assert.rejects(decide(timed),/expired, revoked/);
  const session3="00000000-0000-4000-8000-000000000017";
  await db.query("select hd_inventory.record_verified_gate_session($1,$2,now()+interval '1 hour')",[session3,chef]);
  const expiredSession=await issue("restaurant",1,session3);
  await db.query("update verified_gate_sessions set verified_at=now()-interval '2 minutes',expires_at=now()-interval '1 second' where id=$1",[session3]);
  await assert.rejects(decide(expiredSession),/expired, revoked/);
  assert.equal((await query("select count(*)::int n from approval_tickets where consumed_at is not null")).rows[0].n,0);
});

test("[#344 RD-02] R-20 T-73 cross-run/action/version rejection, replay, invalidation and reductions",async()=>{
  await resetRuns();
  await query(run(2));
  const chefIntent=await issue("restaurant");
  const another=await runIdentity(2);
  await assert.rejects(decide({...chefIntent,id:another.id,offer_version:another.offer_version}),/Invalid or consumed/);
  await assert.rejects(decide({...chefIntent,gate:"founder"}),/Invalid or consumed/);
  await assert.rejects(decide({...chefIntent,ticket:"0".repeat(64)}),/Invalid or consumed/);
  await decide(chefIntent);
  await assert.rejects(decide(chefIntent),/consumed/);
  await assert.rejects(gate("restaurant"),/already confirmed/);
  const staleFounder=await issue("founder");
  await query(edit("price_cents=2600"));
  assert.equal(await feed(),undefined);
  await assert.rejects(decide(staleFounder),/Stale or unknown/);
  const current=await runIdentity();
  assert.notEqual(current.offer_version,chefIntent.offer_version);
  await assert.rejects(db.query("select hd_inventory.issue_gate_ticket($1,$2,$3,'restaurant')",[chefSession,current.id,chefIntent.offer_version]),/Stale or unknown/);
  await gate("restaurant");
  const intent=await issue("founder");
  // PGlite serializes requests on one connection: not a native concurrency proof.
  const results=await Promise.allSettled([decide(intent),decide(intent)]);
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  const bad=results.find(r=>r.status==="rejected") as PromiseRejectedResult;
  assert.match(String(bad.reason),/consumed/);
  await query(edit("quantity=20,max_units_per_phone=2"));
  assert.equal((await runIdentity()).offer_version,current.offer_version);
  assert.equal((await feed())?.quantity,20);
  await query(edit("quantity=21"));
  assert.equal(await feed(),undefined);
  assert.deepEqual((await query("select confirmed_at,approved_at,confirmed_ticket_id,approved_ticket_id from drop_runs where run_number=1")).rows[0],
    {confirmed_at:null,approved_at:null,confirmed_ticket_id:null,approved_ticket_id:null});
  assert.notEqual((await runIdentity()).offer_version,current.offer_version);
  const old=(await query(`select count(*)::int n from audit where target='${current.id}' and decision_version='${current.offer_version}' and action in ('restaurant_confirmed','founder_approved')`)).rows[0];
  assert.equal(old.n,2);
});

test("[#344 RD-03] N-10 O-9 mock roles are narrowly granted and private",async()=>{
  const row=await runIdentity();
  for(const role of ["anon","authenticated","service_role","mock_gate_executor","mock_gate_verifier"]) {
    await asRole(role,async()=>{
      for(const sql of [
        "select * from hd_inventory.approval_tickets",
        "select * from hd_inventory.approval_authorities",
        "select * from hd_inventory.verified_gate_sessions",
        "update hd_inventory.drop_runs set confirmed_by='forged'",
        "insert into hd_inventory.audit default values"
      ])await reject(sql,/permission denied/);
      if(role!=="mock_gate_verifier") {
        await assert.rejects(db.query("select hd_inventory.record_verified_gate_session($1,$2,now()+interval '1 hour')",[chefSession,founder]),/permission denied/);
        await assert.rejects(db.query("select hd_inventory.issue_gate_ticket($1,$2,$3,'restaurant')",[chefSession,row.id,row.offer_version]),/permission denied/);
      }
      if(role!=="mock_gate_executor")await assert.rejects(db.query(
        "select hd_inventory.decide_offer($1,$2,$3,'restaurant')",["a".repeat(64),row.id,row.offer_version]),/permission denied/);
    });
  }
  const roles=await query(`select r.rolname,
      has_schema_privilege(r.rolname,'hd_inventory','USAGE') as schema_access,
      has_function_privilege(r.rolname,'hd_inventory.decide_offer(text,uuid,uuid,text)','EXECUTE') as decide,
      has_function_privilege(r.rolname,'hd_inventory.issue_gate_ticket(uuid,uuid,uuid,text)','EXECUTE') as issue
    from pg_roles r where rolname in ('anon','authenticated','service_role','mock_gate_executor','mock_gate_verifier') order by rolname`);
  assert.deepEqual(roles.rows,[
    {rolname:"anon",schema_access:false,decide:false,issue:false},
    {rolname:"authenticated",schema_access:false,decide:false,issue:false},
    {rolname:"mock_gate_executor",schema_access:true,decide:true,issue:false},
    {rolname:"mock_gate_verifier",schema_access:true,decide:false,issue:true},
    {rolname:"service_role",schema_access:false,decide:false,issue:false}
  ]);
  const functions=(await query(`select proname,proconfig,prosecdef from pg_proc where pronamespace='hd_inventory'::regnamespace and prosecdef`)).rows;
  assert.equal(functions.length,4);
  assert.ok(functions.every(f=>Array.isArray(f.proconfig)&&(f.proconfig as string[]).some(v=>v.startsWith("search_path="))));
});
