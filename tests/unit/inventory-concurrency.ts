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
  test("[#325 RD-02] [#325 RD-03] [#319 RD-02] [#296 RD-02] [#325 RD-04] [#344 RD-02] R-5 R-10 T-17 T-20 T-73 race 50 independent SQL sessions", async()=>{
    const bin = execFileSync("pg_config",["--bindir"],{encoding:"utf8"}).trim();
    const root = mkdtempSync("/tmp/hd-pilot-");
    const data = join(root,"db");
    // Whitelist the environment so libpq cannot pick up a remote cluster.
    const env:NodeJS.ProcessEnv = {NODE_ENV:"test",PATH:process.env.PATH, HOME:root, LC_ALL:"C", PGCONNECT_TIMEOUT:"5"};
    const ctl = (args:string[]) => execFileSync(join(bin,"pg_ctl"),["-D",data,"-w",...args],{env});
    const sql = async (query:string, timeout=30000) => {
      const {stdout} = await exec(join(bin,"psql"),
        ["-X","-v","ON_ERROR_STOP=1","-h",root,"-p","5432","-U","postgres","-d","postgres","-qAt","-c",query],
        {env,timeout});
      return stdout.trim();
    };
    async function race(make:(i:number)=>string, accepted:number, reason:RegExp) {
      const results = await Promise.allSettled(Array.from({length:50},(_,i)=>sql(make(i+1))));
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
      const chef="00000000-0000-4000-8000-000000000001";
      const founder="00000000-0000-4000-8000-000000000002";
      const chefSession="00000000-0000-4000-8000-000000000011";
      const founderSession="00000000-0000-4000-8000-000000000012";
      await sql(`insert into hd_inventory.drops(restaurant_id,slug,dish_key,status)
          select id,'family-biryani','biryani','active' from hd_inventory.restaurants limit 1;
        insert into hd_inventory.drop_runs(drop_id,run_number,name,description,includes,allergens,price_cents,
          quantity,opens_at,closes_at,use_starts_at,use_ends_at,use_window_text,prep_lead_minutes,video_url,poster_url)
          select id,n,'Family Biryani','Rice.',array['1 tray'],array['milk'],2500,5,now()+interval '40 seconds',
            now()+interval '1 day',now()+interval '2 days',now()+interval '3 days','Pickup',30,'clip.mp4','poster.jpg'
          from hd_inventory.drops cross join generate_series(1,50)n;
        insert into hd_inventory.approval_authorities(principal_id,gate,restaurant_id,expires_at)
          select '${chef}','restaurant',restaurant_id,now()+interval '1 hour' from hd_inventory.drops;
        insert into hd_inventory.approval_authorities(principal_id,gate,expires_at)
          values ('${founder}','founder',now()+interval '1 hour');
        select hd_inventory.record_verified_gate_session('${chefSession}','${chef}',now()+interval '1 hour');
        select hd_inventory.record_verified_gate_session('${founderSession}','${founder}',now()+interval '1 hour');`);
      const [firstId,firstVersion,firstToken]=(await sql(`select id,offer_version,
        hd_inventory.issue_gate_ticket('${chefSession}',id,offer_version,'restaurant')
        from hd_inventory.drop_runs where run_number=1`)).split("|");
      // Race the same unconsumed ticket through 50 independent DB sessions.
      await race(()=>`select 1 from hd_inventory.decide_offer('${firstToken}','${firstId}','${firstVersion}','restaurant')`,
        1,/consumed approval ticket/);
      assert.equal(await sql(`select count(*) from hd_inventory.audit where target='${firstId}' and action='restaurant_confirmed'`),"1");
      await sql(`do $$declare r record; token text; begin
          for r in select id,offer_version from hd_inventory.drop_runs where confirmed_at is null loop
            token:=hd_inventory.issue_gate_ticket('${chefSession}',r.id,r.offer_version,'restaurant');
            perform hd_inventory.decide_offer(token,r.id,r.offer_version,'restaurant');
          end loop;
        end $$;`);
      const [editId,editVersion,editToken]=(await sql(`select id,offer_version,
        hd_inventory.issue_gate_ticket('${founderSession}',id,offer_version,'founder')
        from hd_inventory.drop_runs where run_number=50`)).split("|");
      const competing=await Promise.allSettled([
        sql(`update hd_inventory.drop_runs set price_cents=2600 where id='${editId}' returning 1`),
        sql(`select 1 from hd_inventory.decide_offer('${editToken}','${editId}','${editVersion}','founder')`)
      ]);
      assert.equal(competing[0].status,"fulfilled");
      if(competing[1].status==="rejected")assert.match(competing[1].reason.stderr??competing[1].reason.message,/Stale or unknown offer version/);
      assert.equal(await sql(`select (confirmed_at is null and approved_at is null and offer_version<>'${editVersion}')::int from hd_inventory.drop_runs where id='${editId}'`),"1");
      await sql(`do $$declare r record; token text; begin
        select id,offer_version into strict r from hd_inventory.drop_runs where id='${editId}';
        token:=hd_inventory.issue_gate_ticket('${chefSession}',r.id,r.offer_version,'restaurant');
        perform hd_inventory.decide_offer(token,r.id,r.offer_version,'restaurant');
      end $$;`);
      // Ticket is issued for the actual run version, not allocated at confirmation.
      // The tokens below exist only in this disposable test process.
      const ticketRows=(await sql(`select run_number,id,offer_version,
        hd_inventory.issue_gate_ticket('${founderSession}',id,offer_version,'founder')
        from hd_inventory.drop_runs order by run_number`)).split("\n").map(l=>l.split("|"));
      assert.equal(ticketRows.length,50);
      await race(i=>{
        const [,id,version,token]=ticketRows[i-1];
        return `select 1 from hd_inventory.decide_offer('${token}','${id}','${version}','founder')`;
      },1,/already has a scheduled or open run/);
      // Replays of the exact successful ticket are all denied; no extra audit.
      const accepted=await sql("select run_number from hd_inventory.drop_runs where approved_at is not null");
      const [,approvedId,approvedVersion,approvedToken]=ticketRows[Number(accepted)-1];
      await race(()=>`select 1 from hd_inventory.decide_offer('${approvedToken}','${approvedId}','${approvedVersion}','founder')`,
        0,/consumed approval ticket|Run is not reviewable/);
      assert.equal(await sql("select count(*) from hd_inventory.audit a join hd_inventory.drop_runs r on a.target=r.id and a.decision_version=r.offer_version where a.action='founder_approved'"),"1");
      // The fixture opens 40s after setup. Only this clock barrier may exceed 30s.
      await sql("select pg_sleep(greatest(0,extract(epoch from opens_at-clock_timestamp()))) from hd_inventory.drop_runs where approved_at is not null", 60000);
      await race(()=>"update hd_inventory.drop_runs set held_units=held_units+1 where approved_at is not null returning 1",
        5,/violates check constraint "inventory_capacity"/);
      assert.equal(await sql("select held_units,paid_units from hd_inventory.drop_runs where approved_at is not null"),"5|0");
      // #319: #325's synthetic counter-only capacity exercise is disposable,
      // not imported. Clear it BEFORE applying the candidate ledger.
      await sql("update hd_inventory.drop_runs set held_units=0 where approved_at is not null");
      await sql("begin;"+readFileSync("db/candidates/002_claim_ledger.sql","utf8")+"commit;");
      await sql("update hd_inventory.checkout_settings set test_checkout_enabled=true");
      await race(i=>`select 1 from hd_inventory.take_hold('${approvedId}','${approvedVersion}',
        '+1214555${String(i).padStart(4,"0")}',gen_random_uuid(),1)`,
        5,/Insufficient inventory/);
      assert.equal(await sql("select held_units,paid_units from hd_inventory.drop_runs where approved_at is not null"),"5|0");
      assert.equal(await sql("select count(*) from hd_inventory.claims where status='held'"),"5");
      await sql(`select hd_inventory.resolve_checkout(id,run_id,offer_version,'cs_test_'||replace(id::text,'-',''),
        amount_cents,'paid','pi_'||replace(id::text,'-',''),clock_timestamp()) from hd_inventory.claims`);
      assert.equal(await sql("select held_units,paid_units from hd_inventory.drop_runs where approved_at is not null"),"0|5");
    } finally {
      if(started)ctl(["-m","fast","stop"]);
      rmSync(root,{recursive:true,force:true});
    }
  });
}
