import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { setupRedemptionFixture } from "./redemption-refund-fixture";
const exec = promisify(execFile);
if (process.env.GITHUB_ACTIONS === "true" || process.env.INVENTORY_NATIVE_TEST === "1")
  test("[#324 RD-02] [#364 RD-02] A-7 A-13 T-107 T-108 parallel holds reserve once and competing payments select one premium", async () => {
    const bin = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim();
    const root = mkdtempSync("/tmp/hd-creator-"),
      data = join(root, "db");
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "test",
      PATH: process.env.PATH,
      HOME: root,
      LC_ALL: "C",
      PGCONNECT_TIMEOUT: "5",
    };
    const ctl = (args: string[]) => execFileSync(join(bin, "pg_ctl"), ["-D", data, "-w", ...args], { env });
    const psql = join(bin, "psql");
    const args = (role: string) => [
      "-X", "-v", "ON_ERROR_STOP=1", "-h", root, "-p", "5432", "-U", role, "-d", "postgres", "-qAt",
    ];
    const sql = async (query: string, role = "postgres") =>
      (await exec(psql, [...args(role), "-c", query], { env, timeout: 60000 })).stdout.trim();
    let started = false;
    try {
      execFileSync(
        join(bin, "initdb"),
        [
          "-D",
          data,
          "-U",
          "postgres",
          "-E",
          "UTF8",
          "--locale=C",
          "--auth-host=reject",
          "--auth-local=trust",
        ],
        { env },
      );
      ctl([
        "-l",
        join(root, "server.log"),
        "-o",
        "-c listen_addresses='' -c unix_socket_permissions=0700 -k " + root,
        "start",
      ]);
      started = true;
      const ddl = [
        "001_inventory",
        "002_reservations",
        "003_payment_passes",
        "004_redemption_refunds",
        "005_settlement",
        "006_droplist",
        "007_creators",
      ]
        .map((f) => readFileSync("db/candidates/" + f + ".sql", "utf8"))
        .join("\n");
      // The combined schema exceeds Linux's per-argument limit. Keep setup
      // atomic, feed it over stdin and leave the competing sessions async.
      execFileSync(psql, [...args("postgres"), "-1", "-f", "-"], {
        env,
        timeout: 60000,
        input: "create role anon;create role authenticated;create role service_role bypassrls;" +
          ddl + setupRedemptionFixture,
      });
      await sql(`alter table hd_inventory.drop_runs disable trigger user;
      update hd_inventory.drop_runs set opens_at=now()-interval '1 day',confirmed_version=offer_version,
      confirmed_by='seller',confirmed_at=now(),confirmation_channel='link',approved_version=offer_version,approved_at=now(),approved_by='owner';
      alter table hd_inventory.drop_runs enable trigger user;
      update hd_inventory.checkout_control set test_enabled=true,paused=false;
      update hd_creator.control set enabled=true;
      insert into hd_creator.markets select id,'DFW' from hd_inventory.areas;
      insert into hd_list.customers(phone,verified_at) values('+12145550188',now()),('+12145550189',now());
      insert into hd_creator.accounts(customer,handle,display_name,social,area,independent,status,metros,terms,approved_by)
       select u.id,'marco','Marco','marco',m.area,true,'active',array['DFW'],'pilot',gen_random_uuid()
       from hd_list.customers u cross join hd_creator.markets m where u.phone='+12145550188';
      insert into hd_creator.policies(run_id,version,new_fee,repeat_fee,processing)
       select id,offer_version,150,75,103 from hd_inventory.drop_runs;`);
      const runs = (await sql("select id from hd_inventory.drop_runs order by id")).split("\n");
      const browser = randomUUID(),
        hash = "encode(sha256(convert_to('" + browser + "','UTF8')),'hex')";
      await sql(
        `insert into hd_list.sessions select '${browser}',id,now(),now()+interval '1 day' from hd_list.customers where phone='+12145550189'`,
      );
      const visit = () =>
        sql(`insert into hd_creator.visits(navigation,browser_hash,customer,creator,metros,platform)
       select gen_random_uuid(),${hash},hd_creator.identity_for(${hash}),id,metros,'instagram' from hd_creator.accounts`);
      const hold = (run: string) =>
        sql(
          `select hd_inventory.reserve_test_hold('${run}','+12145550189',${hash},'${randomUUID()}',1)->>'id'`,
        );
      await visit();
      await Promise.all([hold(runs[0]), hold(runs[1])]);
      assert.equal(await sql("select count(*) from hd_inventory.claims where visit_id is not null"), "1");
      await visit();
      await hold(runs[2]);
      const claims = (await sql("select id from hd_inventory.claims where visit_id is not null")).split("\n");
      assert.equal(claims.length, 2);
      await Promise.all(
        claims.map((id, i) =>
          sql(`update hd_inventory.claims set state='paid',test_session_id='cs_test_race${i}',
       provider_paid_at=clock_timestamp() where id='${id}'`),
        ),
      );
      assert.equal(
        await sql(
          "select count(*) as sales,sum(cents) as total,count(*) filter(where first_sale) as premiums from hd_creator.earnings",
        ),
        "2|225|1",
      );
      assert.equal(await sql("select count(*) from hd_creator.visits where consumed is not null"), "2");
    } finally {
      if (started) ctl(["-m", "fast", "stop"]);
      rmSync(root, { recursive: true, force: true });
    }
  });
