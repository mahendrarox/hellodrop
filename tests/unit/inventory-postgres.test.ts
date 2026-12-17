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
  `);
});
after(async () => { await db.close() });
async function resetRuns() {
  await db.exec("truncate hd_inventory.drop_runs");
  await query(run());
}

test("[#325 RD-01] §4 N-10 T-71 private catalog, constrained identities and fail-closed collision",async()=>{
  const res = await query(`select relname,relrowsecurity from pg_class
    where relnamespace='hd_inventory'::regnamespace and relkind='r' order by relname`);
  assert.deepEqual(res.rows.map(r=>r.relname),["areas","audit","cuisines","drop_runs","drops","restaurants"]);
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
  await reject(edit(confirm.replace("'link'","'phone'")),/check constraint/);
  await reject(edit(confirm.replace("'link'","'board'")),/check constraint/);
  await query(edit(confirm));
  assert.equal(await feed(),undefined);
  await reject(edit("approved_by='founder',approved_version=gen_random_uuid()"),/confirmed current/);
  await reject(edit(approve+",price_cents=2800"),/separately/);
  await query(edit(approve));
  assert.equal((await feed())?.price_cents,2500);
  await query(run(2));
  await query(edit(confirm,2));
  await reject(edit(approve,2),/already has/);
  await query(edit("quantity=20,max_units_per_phone=2"));
  assert.equal((await feed())?.quantity,20);
  const prior = (await query("select offer_version from drop_runs where run_number=1")).rows[0].offer_version;
  await query(edit("price_cents=2600"));
  assert.equal(await feed(),undefined);
  const decisions = await query(`select actor,action,after_data->>'confirmation_channel' as channel
    from audit where target=(select id from drop_runs where run_number=1) order by created_at,case action when 'restaurant_confirmed' then 1 when 'founder_approved' then 2 else 3 end`);
  assert.deepEqual(decisions.rows.slice(0,2),[
    {actor:"restaurant",action:"restaurant_confirmed",channel:"link"},
    {actor:"founder",action:"founder_approved",channel:"link"}
  ]);
  assert.equal(decisions.rows[2].action,"offer_invalidated");
  await assert.rejects(db.query(edit("confirmed_version=$1,confirmed_by='restaurant'"),[prior]),/current version/);
  await query(edit(confirm.replace("'link'","'phone'")+",confirmation_caller='Test chef'"));
  await query(edit(approve));
  assert.equal((await feed())?.price_cents,2600);
  for(const mutation of ["quantity=21","max_units_per_phone=3","video_url='new.mp4'","poster_url='new.jpg'",
      "includes=array['2 trays']","prep_lead_minutes=20","opens_at=opens_at+interval '1 hour'"]){
    await query(edit(mutation));
    const decision = (await query("select confirmed_at,approved_at from drop_runs where run_number=1")).rows[0];
    assert.deepEqual(decision,{confirmed_at:null,approved_at:null});
    await query(edit(confirm));
    await query(edit(approve));
  }
});

test("[#325 RD-03] [#325 RD-04] R-9 T-18 T-73 opened inventory is bounded, cancelled repeat falls back",async()=>{
  await db.exec("truncate hd_inventory.drop_runs");
  await query(run(1,"interval '3 seconds'"));
  await query(edit("closes_at=opens_at+interval '3 seconds'"));
  await query(edit(confirm));
  await query(edit(approve));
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
  await query(edit(confirm,2));
  await query(edit(approve,2));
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
