// Native PostgreSQL only. No connection URL, network listener, inherited PG
// variables, hosted credentials or owner connection available to the HTTP layer.
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { setupReservationFixture } from "../../tests/unit/reservation-fixture";
import { Refusal, type BuyerStore } from "../../lib/commerce/direct-checkout";

const migrations = [
  "001_inventory", "002_reservations", "003_payment_passes", "004_redemption_refunds",
  "005_settlement", "006_droplist", "007_creators", "008_demand"
];

type Sql = (query: string, login?: string) => Promise<string>;

function checkout(sql: Sql, run: string): BuyerStore {
  if (!/^[a-f0-9-]{36}$/.test(run)) throw new Error("Invalid fixture");
  // Only allow fixed alphabets in psql variable definitions, then use psql's
  // literal quoting. No inputs in argv. Error details never cross HTTP.
  function identity(hash: string) {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("Invalid digest");
    return "\\set run " + run + "\n\\set visitor " + hash + "\n";
  }
  return {
    async read(hash) {
      const value = await sql(identity(hash) +
        "select hd_inventory.buyer_offer(:'run', :'visitor');", "test_checkout");
      return value ? JSON.parse(value) : null;
    },
    async reserve(hash, phone, units, key) {
      if (!/^\+120255501\d{2}$/.test(phone) || !/^[a-f0-9]{32}$/.test(key)
        || !Number.isInteger(units) || units < 1 || units > 4) throw new Error("Invalid hold");
      const args = "\\set phone " + phone + "\n\\set units " + units + "\n\\set request " + key + "\n";
      await sql(identity(hash) + args +
        "select hd_inventory.reserve_test_hold(:'run', :'phone', :'visitor', :'request', :'units') is not null;",
        "test_checkout");
    }
  };
}

export async function disposableCheckout(prosper = false, payment = false) {
  const bin = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim();
  const root = mkdtempSync("/tmp/hd-direct-");
  const data = join(root, "db");
  const env: NodeJS.ProcessEnv = { NODE_ENV: "test", PATH: process.env.PATH, HOME: root, LC_ALL: "C", PGCONNECT_TIMEOUT: "5" };
  const ctl = (...args: string[]) => execFileSync(join(bin, "pg_ctl"), ["-D", data, "-w", ...args], { env });
  const sql: Sql = (query, login = "postgres") => new Promise((resolve, reject) => {
    const command = execFile(join(bin, "psql"), [
      "-X", "-v", "ON_ERROR_STOP=1", "-h", root, "-p", "5432", "-U", login, "-d", "postgres", "-qAt"
    ], { env, timeout: 30000, encoding: "utf8" }, (error, out, stderr) => {
      if (!error) return resolve(out.trim());
      if (login !== "test_checkout") return reject(new Error(stderr || "Database setup failed"));
      if (stderr.includes("Checkout already open")) return reject(new Refusal("wait"));
      if (stderr.includes("No free units")) return reject(new Refusal("capacity"));
      if (stderr.includes("Phone limit")) return reject(new Refusal("limit"));
      if (stderr.includes("rate limited")) return reject(new Refusal("rate"));
      if (/Reservation (retry|awaiting)/.test(stderr)) return reject(new Refusal("retry"));
      if (/Claims paused|not available|not live|disabled/.test(stderr)) return reject(new Refusal("paused"));
      reject(new Error("Checkout unavailable"));
    });
    command.stdin?.on("error", reject);
    command.stdin?.end(query + "\n");
  });
  let running = false;
  function close() {
    if (running) ctl("-m", "fast", "stop");
    running = false;
    rmSync(root, { recursive: true, force: true });
  }
  try {
    execFileSync(join(bin, "initdb"), ["-D", data, "-U", "postgres", "-E", "UTF8", "--locale=C",
      "--auth-host=reject", "--auth-local=trust"], { env });
    ctl("-l", join(root, "server.log"), "-o",
      "-c listen_addresses='' -c unix_socket_permissions=0700 -k " + root, "start");
    running = true;
    const ddl = migrations.map(name => readFileSync("db/candidates/" + name + ".sql", "utf8")).join("\n");
    // Match the approved feed fixture before confirming either version.
    const fixture = prosper ? setupReservationFixture
      .replace("'north','North'", "'prosper','Prosper'")
      .replace("'seller','Synthetic seller'", "'saffron-table','Saffron Table'")
      .replace("'Family Biryani','Chicken and rice.',array['1 tray'],array['milk'],2500",
        "'Biryani Family Tray','Chicken biryani and raita for four.',array['Family tray of chicken biryani','Cucumber raita'],array['milk'],3200")
      .replace("then 5 else", "then 9 else")
      .replace("now()+interval '2 days',now()+interval '3 days','Pickup'",
        "(current_date+3+time '17:00') at time zone 'America/Chicago',(current_date+3+time '20:00') at time zone 'America/Chicago','5–8 PM'")
      : setupReservationFixture;
    const quantity = prosper ? 9 : 5;
    await sql("begin; create role anon; create role authenticated; create role service_role bypassrls;\n" +
      ddl + "\n" + fixture + "\n" + readFileSync("scripts/direct-checkout/offer.sql", "utf8") +
      (payment ? "\n" + readFileSync("scripts/direct-checkout/checkout.sql", "utf8") : "") +
      "\nupdate hd_creator.control set enabled=true; commit;");
    const [run, version] = (await sql("select id,offer_version from hd_inventory.drop_runs where quantity=" + quantity + ";")).split("|");
    const store = checkout(sql, run);
    if (!/^[a-f0-9-]{36}$/.test(version)) throw new Error("Invalid version");
    const args = "('" + run + "','" + version + "');";
    await sql("select hd_inventory.confirm_offer" + args, "test_restaurant");
    await sql("select hd_inventory.authorize_offer" + args, "test_founder");
    await sql("update hd_inventory.checkout_control set test_enabled=true,paused=false; " +
      "select pg_sleep(greatest(0,extract(epoch from opens_at-clock_timestamp()))) from hd_inventory.drop_runs where quantity=" + quantity + ";");
    return { store, run, close, fixtureSql: sql };
  } catch (err) {
    close();
    throw err;
  }
}
