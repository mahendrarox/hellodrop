// Native multi-session complement to the single-connection PostgreSQL tests.
// Run on the existing Linux Actions runner or with INVENTORY_NATIVE_TEST=1.
// No database URLs, real roles, shared clusters or superuser shell access.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

if (process.env.GITHUB_ACTIONS === "true" || process.env.INVENTORY_NATIVE_TEST === "1") {
  test("[#325 RD-02] [#325 RD-03] [#325 RD-04] [#344 RD-02] R-5 R-10 R-20 T-17 T-20 T-73 race 50 independent SQL sessions", async()=>{
    const bin = execFileSync("pg_config",["--bindir"],{encoding:"utf8"}).trim();
    const root = mkdtempSync("/tmp/hd-pilot-");
    const data = join(root,"db");
    // Whitelist the environment so libpq cannot pick up a remote cluster.
    const env:NodeJS.ProcessEnv = {NODE_ENV:"test",PATH:process.env.PATH, HOME:root, LC_ALL:"C", PGCONNECT_TIMEOUT:"5"};
    const ctl = (args:string[]) => execFileSync(join(bin,"pg_ctl"),["-D",data,"-w",...args],{env});
    const sql = async (query:string, role="postgres") => {
      const {stdout} = await exec(join(bin,"psql"),
        ["-X","-v","ON_ERROR_STOP=1","-h",root,"-p","5432","-U",role,"-d","postgres","-qAt","-c",query],
        {env,timeout:30000});
      return stdout.trim();
    };
    async function race(make:(i:number)=>string, accepted:number, reason:RegExp,role="postgres") {
      const results = await Promise.allSettled(Array.from({length:50},(_,i)=>sql(make(i+1),role)));
      for(const r of results) {
        if(r.status==="rejected")assert.match(r.reason.stderr ?? r.reason.message,reason);
        else assert.equal(r.value,"1","a successful write must affect exactly one row");
      }
      assert.equal(results.filter(r=>r.status==="fulfilled").length,accepted);
    }
    let started = false;
    try {
      execFileSync(join(bin,"initdb"),["-D",data,"-U","postgres","-E","UTF8","--locale=C",
        "--auth-host=reject","--auth-local=trust"],{env});
      // A socket in the current user's private directory only. No TCP listener.
      ctl(["-l",join(root,"server.log"),"-o","-c listen_addresses='' -c unix_socket_permissions=0700 -k "+root,"start"]);
      started = true;
      const ddl=readFileSync("db/candidates/001_inventory.sql","utf8");
      await sql(`begin; create role anon; create role authenticated; create role service_role bypassrls;
        ${ddl}
        insert into hd_inventory.areas(slug,name,time_zone) values ('north','North','America/Chicago');
        insert into hd_inventory.cuisines(slug,label) select 'food-'||n,'Food '||n from generate_series(1,50)n;
        commit;`);
      await race(i=>`insert into hd_inventory.restaurants(area_id,cuisine_id,slug,name,address,status,terms_accepted_at)
        select a.id,c.id,'place-${i}','Test','Test address','active',now()
        from hd_inventory.areas a cross join hd_inventory.cuisines c where c.slug='food-${i}' returning 1`,
        7,/Area has no available pilot slot|restaurants_area_id_pilot_slot_key/);
      assert.equal(await sql("select count(distinct pilot_slot) from hd_inventory.restaurants"),"7");
      await sql(`insert into hd_inventory.drops(restaurant_id,slug,dish_key,status)
          select id,'family-biryani','biryani','active' from hd_inventory.restaurants limit 1;
        insert into hd_inventory.drop_runs(drop_id,run_number,name,description,includes,allergens,price_cents,
          quantity,opens_at,closes_at,use_starts_at,use_ends_at,use_window_text,prep_lead_minutes,video_url,poster_url)
          select id,n,'Family Biryani','Rice.',array['1 tray'],array['milk'],2500,5,now()+interval '20 seconds',
            now()+interval '1 day',now()+interval '2 days',now()+interval '3 days','Pickup',30,'clip.mp4','poster.jpg'
          from hd_inventory.drops cross join generate_series(1,50)n;
        create role test_restaurant login; create role test_founder login;
        grant usage on schema hd_inventory to test_restaurant,test_founder;
        grant execute on function hd_inventory.confirm_offer(uuid,uuid) to test_restaurant;
        grant execute on function hd_inventory.authorize_offer(uuid,uuid) to test_founder;
        insert into hd_inventory.approval_principals(login_oid,login_name,principal_id,decision_role,restaurant_id,valid_until)
          select l.oid,l.rolname,gen_random_uuid(),v.kind,case when v.kind='restaurant' then d.restaurant_id end,now()+interval '1 day'
          from (values ('test_restaurant','restaurant'),('test_founder','founder')) v(login,kind)
          join pg_roles l on l.rolname=v.login cross join hd_inventory.drops d;`);
      const offers=(await sql("select id,offer_version from hd_inventory.drop_runs order by run_number")).split("\n").map(row=>row.split("|"));
      const call=(kind:"confirm"|"authorize",n:number)=>`select hd_inventory.${kind}_offer('${offers[n-1][0]}','${offers[n-1][1]}')::int`;
      // Same offer/version replay races on distinct authenticated connections.
      await race(()=>call("confirm",1),1,/already confirmed/,"test_restaurant");
      // Regardless of lock order, a material edit wins over a stale approval.
      const editAndApprove=await Promise.allSettled([
        sql("update hd_inventory.drop_runs set price_cents=2600 where run_number=1"),
        sql(call("authorize",1),"test_founder")
      ]);
      assert.equal(editAndApprove[0].status,"fulfilled");
      if(editAndApprove[1].status==="rejected")assert.match(editAndApprove[1].reason.stderr,/stale/);
      assert.equal(await sql("select (price_cents=2600 and confirmed_at is null and approved_at is null)::int from hd_inventory.drop_runs where run_number=1"),"1");
      offers[0]=(await sql("select id,offer_version from hd_inventory.drop_runs where run_number=1")).split("|");
      await race(i=>call("confirm",i),50,/unexpected confirmation failure/,"test_restaurant");
      await race(i=>call("authorize",i),1,/already has a scheduled or open run/,"test_founder");
      assert.equal(await sql("select count(*) from hd_inventory.drop_runs where approved_at is not null"),"1");
      await sql("select pg_sleep(greatest(0,extract(epoch from opens_at-clock_timestamp()))) from hd_inventory.drop_runs where approved_at is not null");
      await race(()=>"update hd_inventory.drop_runs set held_units=held_units+1 where approved_at is not null returning 1",
        5,/violates check constraint "inventory_capacity"/);
      assert.equal(await sql("select held_units,paid_units from hd_inventory.drop_runs where approved_at is not null"),"5|0");
    } finally {
      if(started)ctl(["-m","fast","stop"]);
      rmSync(root,{recursive:true,force:true});
    }
  });
}
