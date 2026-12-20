import test from "node:test";
import assert from "node:assert/strict";
import {execFile,execFileSync} from "node:child_process";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {createHash,randomUUID} from "node:crypto";
import {promisify} from "node:util";
import {setupRedemptionFixture} from "./redemption-refund-fixture";
const exec=promisify(execFile);
if(process.env.GITHUB_ACTIONS==="true"||process.env.INVENTORY_NATIVE_TEST==="1")test("[#321 RD-01] [#321 RD-02] C-16 C-29 T-27 T-78 native fifty-session cancellation and cashier scan/refund race",async()=>{
  const bin=execFileSync("pg_config",["--bindir"],{encoding:"utf8"}).trim();
  const root=mkdtempSync("/tmp/hd-redeem-"),data=join(root,"db");
  const env:NodeJS.ProcessEnv={NODE_ENV:"test",PATH:process.env.PATH,HOME:root,LC_ALL:"C",PGCONNECT_TIMEOUT:"5"};
  const ctl=(args:string[])=>execFileSync(join(bin,"pg_ctl"),["-D",data,"-w",...args],{env});
  const sql=async(query:string,role="postgres")=>(await exec(join(bin,"psql"),["-X","-v","ON_ERROR_STOP=1","-h",root,"-p","5432","-U",role,"-d","postgres","-qAt","-c",query],{env,timeout:60000})).stdout.trim();
  let started=false;
  try{
    execFileSync(join(bin,"initdb"),["-D",data,"-U","postgres","-E","UTF8","--locale=C","--auth-host=reject","--auth-local=trust"],{env});
    ctl(["-l",join(root,"server.log"),"-o","-c listen_addresses='' -c unix_socket_permissions=0700 -k "+root,"start"]);started=true;
    const ddl=["001_inventory.sql","002_reservations.sql","003_payment_passes.sql","004_redemption_refunds.sql"].map(f=>readFileSync("db/candidates/"+f,"utf8")).join("\n");
    await sql("create role anon;create role authenticated;create role service_role bypassrls;"+ddl+setupRedemptionFixture+
      "create role test_second_cashier login;grant usage on schema hd_inventory to test_second_cashier;"+
      "grant execute on function hd_inventory.cannot_fulfil_test_pass(text,text) to test_second_cashier;"+
      "insert into hd_inventory.cashier_principals(login_oid,login_name,principal_id,role,restaurant_id,valid_until) select oid,rolname,gen_random_uuid(),'cashier', (select id from hd_inventory.restaurants where slug='seller'),now()+interval '1 day' from pg_roles where rolname='test_second_cashier';");
    const rows=(await sql("select r.id,r.offer_version,d.slug from hd_inventory.drop_runs r join hd_inventory.drops d on d.id=r.drop_id where d.slug in ('second-tray','pickup-tray')")).split("\n").map(s=>s.split("|"));
    const [batch]=rows.find(r=>r[2]==="second-tray")!,[pick]=rows.find(r=>r[2]==="pickup-tray")!;
    for(const [id,v] of rows){await sql(`select hd_inventory.confirm_offer('${id}','${v}')`,"test_restaurant");await sql(`select hd_inventory.authorize_offer('${id}','${v}')`,"test_founder");}
    await sql("update hd_inventory.checkout_control set test_enabled=true,paused=false;select pg_sleep(greatest(0,extract(epoch from max(opens_at)-clock_timestamp()))) from hd_inventory.drop_runs");
    const hold=(run:string,i:number)=>sql(`select hd_inventory.reserve_test_hold('${run}','+1202555${String(100+i).padStart(4,"0")}','${createHash("sha256").update("native"+i).digest("hex")}','${randomUUID()}',1)->>'id'`,"test_checkout");
    const claims=await Promise.all(Array.from({length:50},(_,i)=>hold(batch,i)));
    assert.equal(new Set(claims).size,50);
    const event=(claim:string,i:number)=>({id:"evt_native321_"+i,livemode:false,kind:"paid",claimId:claim,sessionId:"cs_test_native321"+i,intentId:"pi_native321_"+i,amountCents:2500,currency:"usd",completedAt:new Date(Math.floor(Date.now()/1000)*1000).toISOString()});
    const settle=(e:ReturnType<typeof event>)=>sql(`select hd_inventory.enqueue_test_payment('${JSON.stringify(e)}'::jsonb);select hd_inventory.process_test_payment('${e.id}')`,"test_worker");
    const e=claims.map(event);
    await Promise.all(e.slice(0,5).map(settle));
    // 25 payment notices (with duplicate deliveries) race cancellation, other 20
    // remain held until terminal unpaid evidence. No real charge.
    await Promise.all([sql(`select hd_inventory.cancel_test_run('${batch}')`,"test_refund_admin"),...e.slice(5,30).flatMap(x=>[settle(x),settle(x)])]);
    for(let i=30;i<50;i++)await sql(`select hd_inventory.attach_test_session('${claims[i]}','cs_test_native321${i}',null);select hd_inventory.release_expired_test_session('${claims[i]}','cs_test_native321${i}')`,"test_worker");
    assert.equal(await sql(`select paid_units,held_units from hd_inventory.drop_runs where id='${batch}'`),"0|0");
    assert.equal(await sql("select count(*) from hd_inventory.test_refund_obligations where session_id like 'cs_test_native321%'"),"30");
    assert.equal(await sql("select count(*) from hd_inventory.test_payments where session_id like 'cs_test_native321%'"),"30");
    assert.equal(await sql(`select count(*) from hd_inventory.private_passes p join hd_inventory.claims c on c.id=p.claim_id where c.run_id='${batch}' and c.state<>'refund_pending'`),"0");
    assert.equal(await sql(`select count(*) from hd_inventory.claims where run_id='${batch}' and state='expired'`),"20");
    await assert.rejects(hold(batch,100),/Run not available/);
    const picked=await hold(pick,101);await settle(event(picked,101));
    const code=await sql(`select text_code from hd_inventory.private_passes where claim_id='${picked}'`);
    await sql(`alter table hd_inventory.drop_runs disable trigger user;update hd_inventory.drop_runs set opens_at=now()-interval '3 hours',closes_at=now()-interval '2 hours',use_starts_at=now()-interval '1 hour',use_ends_at=now()+interval '1 hour' where id='${pick}';alter table hd_inventory.drop_runs enable trigger user;`);
    const [scan,refund]=await Promise.all([
      sql(`select hd_inventory.redeem_test_pass('${code}',null,null)->>'status'`,"test_cashier"),
      sql(`select hd_inventory.cannot_fulfil_test_pass('${code}','ran_out')`,"test_second_cashier")
    ]);
    assert.ok((scan==="used"&&refund==="admin_required")||(scan==="refund_pending"&&refund==="refund_pending"),`unexpected race: ${scan}/${refund}`);
    assert.equal(await sql(`select (select count(*) from hd_inventory.redemption_records where claim_id='${picked}')+(select count(*) from hd_inventory.test_refund_obligations where session_id='cs_test_native321101')`),"1");
    assert.equal(await sql(`select paid_units from hd_inventory.drop_runs where id='${pick}'`),"1");
  }finally{if(started)ctl(["-m","fast","stop"]);rmSync(root,{recursive:true,force:true});}
});
