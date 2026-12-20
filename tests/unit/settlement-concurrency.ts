import test from "node:test";
import assert from "node:assert/strict";
import {execFile,execFileSync} from "node:child_process";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {promisify} from "node:util";
import {setupRedemptionFixture} from "./redemption-refund-fixture";
const exec=promisify(execFile);
if(process.env.GITHUB_ACTIONS==="true"||process.env.INVENTORY_NATIVE_TEST==="1")test("[#322 RD-02] R-16 R-24 T-38 T-85 concurrent sends and crash recovery create one transfer and one statement",async()=>{
  const bin=execFileSync("pg_config",["--bindir"],{encoding:"utf8"}).trim();
  const root=mkdtempSync("/tmp/hd-settle-"),data=join(root,"db");
  const env:NodeJS.ProcessEnv={NODE_ENV:"test",PATH:process.env.PATH,HOME:root,LC_ALL:"C",PGCONNECT_TIMEOUT:"5"};
  const ctl=(args:string[])=>execFileSync(join(bin,"pg_ctl"),["-D",data,"-w",...args],{env});
  const sql=async(query:string,role="postgres")=>(await exec(join(bin,"psql"),["-X","-v","ON_ERROR_STOP=1","-h",root,"-p","5432","-U",role,"-d","postgres","-qAt","-c",query],{env,timeout:60000})).stdout.trim();
  let started=false;
  try{
    execFileSync(join(bin,"initdb"),["-D",data,"-U","postgres","-E","UTF8","--locale=C","--auth-host=reject","--auth-local=trust"],{env});
    ctl(["-l",join(root,"server.log"),"-o","-c listen_addresses='' -c unix_socket_permissions=0700 -k "+root,"start"]);started=true;
    const ddl=["001_inventory","002_reservations","003_payment_passes","004_redemption_refunds","005_settlement"]
      .map(f=>readFileSync("db/candidates/"+f+".sql","utf8")).join("\n");
    await sql("create role anon;create role authenticated;create role service_role bypassrls;"+ddl+setupRedemptionFixture+
      "grant execute on function hd_inventory.admin_start_test_settlement(uuid) to test_refund_admin;"+
      "grant execute on function hd_inventory.simulate_test_transfer(uuid,boolean),hd_inventory.reconcile_test_transfer(uuid) to test_worker;");
    const [run,version]=(await sql("select id,offer_version from hd_inventory.drop_runs where quantity=5")).split("|");
    await sql(`select hd_inventory.confirm_offer('${run}','${version}')`,"test_restaurant");
    await sql(`select hd_inventory.authorize_offer('${run}','${version}')`,"test_founder");
    // Move a synthetic clock only in this local, single-use cluster.
    await sql(`update hd_inventory.checkout_control set test_enabled=true,paused=false;
      alter table hd_inventory.drop_runs disable trigger user;
      update hd_inventory.drop_runs set opens_at=now()-interval '5 days' where id='${run}';
      alter table hd_inventory.drop_runs enable trigger user;`);
    const claim=await sql(`select hd_inventory.reserve_test_hold('${run}','+12025550102','${"b".repeat(64)}','${randomUUID()}',1)->>'id'`,"test_checkout");
    const event={id:"evt_race",livemode:false,kind:"paid",claimId:claim,sessionId:"cs_test_race",intentId:"pi_race",amountCents:2500,currency:"usd",completedAt:new Date().toISOString()};
    await sql(`select hd_inventory.enqueue_test_payment('${JSON.stringify(event)}'::jsonb);select hd_inventory.process_test_payment('evt_race')`,"test_worker");
    const report={run,complete:true,livemode:false,payments:[{session:"cs_test_race",intent:"pi_race",currency:"usd",amount:2500,refunded:0,chargeback:0,processing:103}]};
    await sql(`alter table hd_inventory.drop_runs disable trigger user;
      update hd_inventory.drop_runs set closes_at=now()-interval '55 hours',use_starts_at=now()-interval '53 hours',use_ends_at=now()-interval '50 hours' where id='${run}';
      alter table hd_inventory.drop_runs enable trigger user;
      select hd_inventory.import_test_export('${run}','${JSON.stringify(report)}'::jsonb);`);
    const sid=await sql(`select hd_inventory.prepare_test_settlement('${run}')`);
    const race=async(query:string,role:string)=>Promise.all(Array.from({length:8},()=>sql(query,role)));
    const starts=await race(`select hd_inventory.admin_start_test_settlement('${run}')`,"test_refund_admin");
    assert.equal(starts.filter(status=>status==="sending").length,1);
    assert.equal(starts.filter(status=>status==="reconcile_first").length,7);
    const transfers=await race(`select hd_inventory.simulate_test_transfer('${sid}',false)`,"test_worker");
    assert.ok(transfers.every(x=>x==="accepted"));
    const rec=await race(`select hd_inventory.reconcile_test_transfer('${sid}')`,"test_worker");
    assert.ok(rec.every(x=>x==="completed"));
    assert.equal(await sql("select count(*),sum(cents) from hd_inventory.test_transfers"),"1|2125");
    assert.equal(await sql("select count(*) from hd_inventory.test_statement_outbox"),"1");
  }finally{if(started)ctl(["-m","fast","stop"]);rmSync(root,{recursive:true,force:true});}
});
