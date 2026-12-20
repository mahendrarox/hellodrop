import test from "node:test";
import assert from "node:assert/strict";
import {execFile,execFileSync} from "node:child_process";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {promisify} from "node:util";
import {setupReservationFixture} from "./reservation-fixture";
const exec=promisify(execFile);
if(process.env.GITHUB_ACTIONS==="true"||process.env.INVENTORY_NATIVE_TEST==="1")test("[#320 RD-01] C-14 T-25 concurrent native PostgreSQL workers settle one session exactly once",async()=>{
  const bin=execFileSync("pg_config",["--bindir"],{encoding:"utf8"}).trim();
  const root=mkdtempSync("/tmp/hd-payment-"),data=join(root,"db");
  const env:NodeJS.ProcessEnv={NODE_ENV:"test",PATH:process.env.PATH,HOME:root,LC_ALL:"C",PGCONNECT_TIMEOUT:"5"};
  const ctl=(args:string[])=>execFileSync(join(bin,"pg_ctl"),["-D",data,"-w",...args],{env});
  const sql=async(query:string,role="postgres")=>(await exec(join(bin,"psql"),["-X","-v","ON_ERROR_STOP=1","-h",root,"-p","5432","-U",role,"-d","postgres","-qAt","-c",query],{env,timeout:30000})).stdout.trim();
  let started=false;
  try{
    execFileSync(join(bin,"initdb"),["-D",data,"-U","postgres","-E","UTF8","--locale=C","--auth-host=reject","--auth-local=trust"],{env});
    ctl(["-l",join(root,"server.log"),"-o","-c listen_addresses='' -c unix_socket_permissions=0700 -k "+root,"start"]);started=true;
    const ddl=["001_inventory.sql","002_reservations.sql","003_payment_passes.sql"].map(f=>readFileSync("db/candidates/"+f,"utf8")).join("\n");
    await sql("create role anon;create role authenticated;create role service_role bypassrls;"+ddl+setupReservationFixture+
      "grant execute on function hd_inventory.enqueue_test_payment(jsonb),hd_inventory.process_test_payment(text) to test_worker;");
    const [id,version]=(await sql("select id,offer_version from hd_inventory.drop_runs where quantity=5")).split("|");
    await sql(`select hd_inventory.confirm_offer('${id}','${version}')`,"test_restaurant");
    await sql(`select hd_inventory.authorize_offer('${id}','${version}')`,"test_founder");
    await sql("update hd_inventory.checkout_control set test_enabled=true,paused=false;select pg_sleep(greatest(0,extract(epoch from opens_at-clock_timestamp()))) from hd_inventory.drop_runs where quantity=5");
    const claim=await sql(`select hd_inventory.reserve_test_hold('${id}','+12025550123','${"a".repeat(64)}','${randomUUID()}',2)->>'id'`,"test_checkout");
    const event={id:"evt_native",livemode:false,kind:"paid",claimId:claim,sessionId:"cs_test_native",intentId:"pi_native",amountCents:5000,currency:"usd",completedAt:new Date(Math.floor(Date.now()/1000)*1000).toISOString()};
    const results=await Promise.all(Array.from({length:12},(_,i)=>{
      const e={...event,id:"evt_native"+(i%6)};
      return sql(`select hd_inventory.enqueue_test_payment('${JSON.stringify(e)}'::jsonb);select hd_inventory.process_test_payment('${e.id}')`,"test_worker");
    }));
    assert.ok(results.every(r=>r.endsWith("fulfilled")));
    assert.equal(await sql("select count(*) from hd_inventory.private_passes"),"1");
    assert.equal(await sql("select count(*) from hd_inventory.pass_delivery_jobs"),"1");
    assert.equal(await sql(`select paid_units,held_units from hd_inventory.drop_runs where id='${id}'`),"2|0");
    await assert.rejects(sql("select * from hd_inventory.private_passes","test_worker"),/permission denied/);
  }finally{if(started)ctl(["-m","fast","stop"]);rmSync(root,{recursive:true,force:true});}
});
