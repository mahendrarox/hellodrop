import test from "node:test";
import assert from "node:assert/strict";
import {execFile,execFileSync} from "node:child_process";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {createHash,randomUUID} from "node:crypto";
import {promisify} from "node:util";
import {setupReservationFixture} from "./reservation-fixture";
const exec=promisify(execFile);
if(process.env.GITHUB_ACTIONS==="true"||process.env.INVENTORY_NATIVE_TEST==="1")test("[#319 RD-02] C-8 T-20 five successful holds across fifty independent PostgreSQL sessions",async()=>{
  const bin=execFileSync("pg_config",["--bindir"],{encoding:"utf8"}).trim();
  const root=mkdtempSync("/tmp/hd-reserve-");const data=join(root,"db");
  const env:NodeJS.ProcessEnv={NODE_ENV:"test",PATH:process.env.PATH,HOME:root,LC_ALL:"C",PGCONNECT_TIMEOUT:"5"};
  const ctl=(args:string[])=>execFileSync(join(bin,"pg_ctl"),["-D",data,"-w",...args],{env});
  const sql=async(query:string,role="postgres")=>(await exec(join(bin,"psql"),["-X","-v","ON_ERROR_STOP=1","-h",root,"-p","5432","-U",role,"-d","postgres","-qAt","-c",query],{env,timeout:30000})).stdout.trim();
  let started=false;
  try{
    execFileSync(join(bin,"initdb"),["-D",data,"-U","postgres","-E","UTF8","--locale=C","--auth-host=reject","--auth-local=trust"],{env});
    ctl(["-l",join(root,"server.log"),"-o","-c listen_addresses='' -c unix_socket_permissions=0700 -k "+root,"start"]);started=true;
    const ddl=["001_inventory.sql","002_reservations.sql"].map(f=>readFileSync(`db/candidates/${f}`,"utf8")).join("\n");
    await sql(`create role anon; create role authenticated; create role service_role bypassrls; ${ddl} ${setupReservationFixture}`);
    const [id,version]=(await sql("select id,offer_version from hd_inventory.drop_runs where quantity=5")).split("|");
    await sql(`select hd_inventory.confirm_offer('${id}','${version}')`,"test_restaurant");
    await sql(`select hd_inventory.authorize_offer('${id}','${version}')`,"test_founder");
    await sql("update hd_inventory.checkout_control set test_enabled=true,paused=false; select pg_sleep(greatest(0,extract(epoch from opens_at-clock_timestamp()))) from hd_inventory.drop_runs where quantity=5");
    const results=await Promise.allSettled(Array.from({length:50},(_,i)=>sql(`select hd_inventory.reserve_test_hold('${id}','+1202555${String(100+i).padStart(4,"0")}','${createHash("sha256").update(`synthetic-${i}`).digest("hex")}','${randomUUID()}',1)->>'id'`,"test_checkout")));
    assert.equal(results.filter(r=>r.status==="fulfilled").length,5);
    for(const r of results)if(r.status==="rejected")assert.match(r.reason.stderr??r.reason.message,/No free units/);
    assert.equal(await sql(`select held_units, (select count(*) from hd_inventory.claims where run_id='${id}' and state='held') from hd_inventory.drop_runs where id='${id}'`),"5|5");
  }finally{if(started)ctl(["-m","fast","stop"]);rmSync(root,{recursive:true,force:true})}
});
