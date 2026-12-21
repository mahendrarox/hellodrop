import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { setupReservationFixture } from "./reservation-fixture";

// #387. A new socket directory and native cluster per test. Never use a URL,
// hosted connection or inherited PostgreSQL credentials.
export async function previewCluster() {
  const bin = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim();
  const root = mkdtempSync("/tmp/hd-preview-");
  const env: NodeJS.ProcessEnv = { NODE_ENV: "test", PATH: process.env.PATH, HOME: root, LC_ALL: "C" };
  const data = join(root, "db");
  const ctl = (...args: string[]) => execFileSync(join(bin,"pg_ctl"), ["-w", "-D", data, ...args], { env });
  let running = false;
  function close() {
    if (running) ctl("-m", "fast", "stop");
    running = false;
    rmSync(root, { recursive: true, force: true });
  }
  async function query(sql: string, user = "postgres", params?: unknown[]) {
    const c = new Client({ host: root, port: 5432, database: "postgres", user, ssl: false });
    await c.connect();
    try { return await c.query(sql, params); } finally { await c.end(); }
  }
  try {
    execFileSync(join(bin, "initdb"), ["-D", data, "-U", "postgres", "-E", "UTF8", "--locale=C",
      "--auth-host=reject", "--auth-local=trust"], { env });
    ctl("-l", join(root, "log"), "-o", "-c listen_addresses='' -c unix_socket_permissions=0700 -k " + root, "start");
    running = true;
    const files = ["001_inventory","002_reservations","003_payment_passes","004_redemption_refunds",
      "005_settlement","006_droplist","007_creators","008_demand","009_preview_hold"];
    const ddl = files.map(x => readFileSync("db/candidates/" + x + ".sql","utf8")).join("\n");
    const fixture = setupReservationFixture
      .replace("'north','North'", "'prosper','Prosper'")
      .replace("'seller','Synthetic seller'", "'preview-kitchen','Preview Kitchen'")
      .replace("interval '12 seconds'", "interval '4 seconds'")
      .replace("now()+interval '3 days'", "now()+interval '2 days 3 hours'");
    await query("begin; create role anon; create role authenticated; create role service_role bypassrls; " +
      "create role hd_preview_buyer login;\n" + ddl + "\n" + fixture + "\ncommit;");
    const { id, offer_version: version } = (await query("select id,offer_version from hd_inventory.drop_runs where quantity=5")).rows[0];
    await query("insert into hd_inventory.preview_selection(run_id,version) values($1,$2)", "postgres", [id,version]);
    await query("update hd_inventory.checkout_control set test_enabled=true,paused=false");
    async function approve() {
      await query("select hd_inventory.confirm_offer($1,$2)", "test_restaurant", [id,version]);
      await query("select hd_inventory.authorize_offer($1,$2)", "test_founder", [id,version]);
      await query("select pg_sleep(greatest(0,extract(epoch from opens_at-clock_timestamp()))) from hd_inventory.drop_runs where id=$1", "postgres", [id]);
    }
    return { root, close, query, id, version, approve };
  } catch (error) { close(); throw error; }
}
