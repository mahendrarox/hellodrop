import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import twilio from "twilio";
import {paymentCandidate} from "../../lib/commerce/payment-pass-candidate";
import {exercisePassSms} from "../../lib/commerce/test-sms-receipt";

const options={account:"AC"+"a".repeat(32),signingKey:randomBytes(24).toString("hex"),
  messageId:"SM"+"b".repeat(32),optedOut:false};
const destination="+12025550101";
const config={HELLODROP_ENV:"staging",HELLODROP_STAGING:"1",VERCEL_ENV:"preview",LIVE_PAYMENTS:"off",
  HELLODROP_ALLOW_SMS:"true",HELLODROP_ALLOW_TRANSACTIONAL_SMS:"true",HELLODROP_SMS_ALLOWLIST:destination};
test("[#463 RD-01] M-17 M-19 C-15 T-39 T-43 T-50 test pass purpose, opt-out and one synthetic recipient",async()=>{
  const lease={attemptId:crypto.randomUUID(),leaseId:crypto.randomUUID(),destination,channel:"sms" as const,token:"a".repeat(64)};
  let lookups=0;
  const queue={current:async()=>true,leaseDelivery:async()=>lease,pass:async()=>{lookups++;return {available:true}},finishDelivery:async()=>false};
  for(const change of [{HELLODROP_ENV:"production"},{VERCEL_ENV:"production"},{LIVE_PAYMENTS:"on"},
    {HELLODROP_ALLOW_SMS:"false"},{HELLODROP_ALLOW_TRANSACTIONAL_SMS:"false"},{HELLODROP_ALLOW_MARKETING_SMS:"true"},
    {HELLODROP_ALLOW_AUTH_SMS:"true"},{HELLODROP_SMS_ALLOWLIST:"+12025550102"}]){
    await assert.rejects(exercisePassSms(queue,lease,{...config,...change},options));
  }
  const external="+13035550101";
  await assert.rejects(exercisePassSms(queue,{...lease,destination:external},{...config,HELLODROP_SMS_ALLOWLIST:external},options));
  await assert.rejects(exercisePassSms(queue,{...lease,channel:"email"},config,options));
  assert.deepEqual(await exercisePassSms(queue,lease,config,{...options,optedOut:true}),{fallback:"screen-and-email"});
  assert.equal(lookups,0);
  await assert.rejects(exercisePassSms({...queue,pass:async()=>({available:false})},lease,config,options));
  const offered=await exercisePassSms(queue,lease,config,options);
  assert.ok(offered.form);
  assert.ok(offered.form.get("Body")?.endsWith("/pass-preview/"+lease.token));
  assert.equal(offered.form.get("To"),destination);
  assert.ok(!offered.form.get("StatusCallback")?.includes(lease.token));
});

test("[#463 RD-02] O-12 C-15 T-39 signed SMS receipt bound to a disposable queue lease, retry and replay",async()=>{
  const db=new PGlite();
  try{
    const ddl=readFileSync("db/candidates/003_payment_passes.sql","utf8");
    // Real delivery table definitions and queue functions against only the
    // minimum synthetic claim, pass and incident tables needed for a receipt.
    await db.exec(`create schema hd_inventory;
      create table hd_inventory.claims(id uuid primary key, phone text);
      create table hd_inventory.private_passes(claim_id uuid primary key,token text);
      create table hd_inventory.payment_incidents(incident_key text primary key,reason text);
    `+ddl.slice(ddl.indexOf("create table hd_inventory.pass_delivery_jobs"),ddl.indexOf("create table hd_inventory.test_final_counts"))+
      ddl.slice(ddl.indexOf("create function hd_inventory.lease_test_pass_delivery"),ddl.indexOf("end $$;",ddl.indexOf("create function hd_inventory.finish_test_pass_delivery"))+7));
    const key=crypto.randomUUID();
    await db.query("insert into hd_inventory.claims values($1,$2)",[key,destination]);
    await db.query("insert into hd_inventory.private_passes values($1,$2)",[key,"b".repeat(64)]);
    await db.query("insert into hd_inventory.pass_delivery_jobs(claim_id) values($1)",[key]);
    const worker=paymentCandidate({query:(sql,args)=>db.query(sql,args)});
    const queue={...worker,pass:async()=>({available:true}),
      async current(lease:NonNullable<Awaited<ReturnType<typeof worker.leaseDelivery>>>){
        return (await db.query(`select 1 from hd_inventory.pass_delivery_jobs j
          join hd_inventory.pass_delivery_attempts a using(claim_id,step)
          join hd_inventory.claims c on c.id=j.claim_id
          join hd_inventory.private_passes p on p.claim_id=j.claim_id
          where j.result='pending' and j.lease_id=$1 and j.lease_until>clock_timestamp()
            and a.attempt_id=$2 and a.channel='sms' and c.phone=$3 and p.token=$4`,
          [lease.leaseId,lease.attemptId,lease.destination,lease.token])).rows.length===1;
      }};

    async function attempt(){
      const lease=await queue.leaseDelivery();
      assert.ok(lease);
      const messageId="SM"+randomBytes(16).toString("hex");
      const result=await exercisePassSms(queue,lease,config,{...options,messageId});
      assert.ok(result.receive&&result.form);
      const url=result.form.get("StatusCallback")!;
      return {lease,receive:result.receive,notice(status:string,extra:Record<string,string>={},origin=url){
        const fields={AccountSid:options.account,To:destination,MessageSid:messageId,MessageStatus:status,ExtraField:"a + b",...extra};
        const raw=new URLSearchParams(fields).toString();
        const signature=twilio.getExpectedTwilioSignature(options.signingKey,origin,fields);
        return [raw,signature] as const;
      }};
    }
    const initial=await attempt(), [body,sig]=initial.notice("delivered");
    await assert.rejects(initial.receive(body+"&To=bad",sig));
    await assert.rejects(initial.receive(body.replace("ExtraField","AddedField"),sig));
    await assert.rejects(initial.receive(...initial.notice("delivered",{},"https://example.invalid")));
    for(const change of [{MessageSid:"wrong"},{AccountSid:"wrong"},{To:"+12025550102"},{SmsStatus:"failed"}] as Record<string,string>[]){
      await assert.rejects(initial.receive(...initial.notice("delivered",change)));
    }
    for(const status of ["queued","sent"])assert.equal(await initial.receive(...initial.notice(status)),"unchanged");
    assert.equal(await queue.leaseDelivery(),null);
    await db.exec("update hd_inventory.pass_delivery_jobs set lease_until=now()-interval '1 second'");
    await assert.rejects(exercisePassSms(queue,initial.lease,config,options));
    assert.equal(await initial.receive(body,sig),"unchanged");
    const renewed=await attempt();
    assert.equal(await initial.receive(body,sig),"unchanged");
    assert.equal(await renewed.receive(...renewed.notice("undelivered")),"failed");
    assert.equal(await renewed.receive(...renewed.notice("delivered")),"unchanged");
    assert.equal(await queue.leaseDelivery(),null);
    await db.exec("update hd_inventory.pass_delivery_jobs set next_at=now()");
    const fresh=await attempt();
    await assert.rejects(fresh.receive(body,sig));
    const replies=await Promise.all([1,2].map(()=>fresh.receive(...fresh.notice("delivered"))));
    assert.deepEqual(replies.sort(),["delivered","unchanged"]);
    assert.equal(await fresh.receive(...fresh.notice("failed")),"unchanged");
    assert.deepEqual((await db.query("select result,step from hd_inventory.pass_delivery_jobs")).rows,[{result:"sent",step:1}]);
  }finally{await db.close();}
});
