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
  const db=new PGlite();
  try{
    let transactions=0;
    const original=db.transaction.bind(db);
    db.transaction=(...args)=>{transactions++;return original(...args);};
    for(const change of [{HELLODROP_ENV:"production"},{VERCEL_ENV:"production"},{LIVE_PAYMENTS:"on"},
      {HELLODROP_ALLOW_SMS:"false"},{HELLODROP_ALLOW_TRANSACTIONAL_SMS:"false"},{HELLODROP_ALLOW_MARKETING_SMS:"true"},
      {HELLODROP_ALLOW_AUTH_SMS:"true"},{HELLODROP_SMS_ALLOWLIST:"+12025550102"}]){
      await assert.rejects(exercisePassSms(db,lease,{...config,...change},options));
    }
    const external="+13035550101";
    await assert.rejects(exercisePassSms(db,{...lease,destination:external},{...config,HELLODROP_SMS_ALLOWLIST:external},options));
    await assert.rejects(exercisePassSms(db,{...lease,channel:"email"},config,options));
    assert.equal(transactions,0);
  }finally{await db.close();}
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
    const queue=paymentCandidate({query:(sql,args)=>db.query(sql,args)});
    await db.exec(`create function hd_inventory.get_test_pass(text) returns jsonb
      language sql as $$ select '{"available":true}'::jsonb $$`);
    async function attempt(){
      const lease=await queue.leaseDelivery();
      assert.ok(lease);
      const messageId="SM"+randomBytes(16).toString("hex");
      const result=await exercisePassSms(db,lease,config,{...options,messageId});
      assert.ok(result.receive&&result.form);
      const url=result.form.get("StatusCallback")!;
      assert.equal(result.form.get("To"),destination);
      assert.ok(result.form.get("Body")?.endsWith("/pass-preview/"+lease.token));
      assert.ok(!url.includes(lease.token));
      return {lease,receive:result.receive,notice(status:string,extra:Record<string,string>={},origin=url){
        const fields={AccountSid:options.account,To:destination,MessageSid:messageId,MessageStatus:status,ExtraField:"a + b",...extra};
        const raw=new URLSearchParams(fields).toString();
        const signature=twilio.getExpectedTwilioSignature(options.signingKey,origin,fields);
        return [raw,signature] as const;
      }};
    }
    const initial=await attempt(), [body,sig]=initial.notice("delivered");
    await db.exec(`create or replace function hd_inventory.get_test_pass(text) returns jsonb
      language sql as $$ select '{"available":false}'::jsonb $$`);
    await assert.rejects(exercisePassSms(db,initial.lease,config,options),/Test message refused/);
    await db.exec(`create or replace function hd_inventory.get_test_pass(text) returns jsonb
      language sql as $$ select '{"available":true}'::jsonb $$`);
    await assert.rejects(exercisePassSms(db,{...initial.lease,token:"f".repeat(64)},config,options));
    await assert.rejects(exercisePassSms(db,{...initial.lease,attemptId:crypto.randomUUID()},config,options));
    await db.exec("update hd_inventory.claims set phone='+12025550102'");
    assert.equal(await initial.receive(body,sig),"unchanged");
    await db.query("update hd_inventory.claims set phone=$1",[destination]);
    await assert.rejects(initial.receive(body+"&To=bad",sig));
    await assert.rejects(initial.receive(body.replace("ExtraField","AddedField"),sig));
    await assert.rejects(initial.receive(...initial.notice("delivered",{},"https://example.invalid")));
    for(const change of [{MessageSid:"wrong"},{AccountSid:"wrong"},{To:"+12025550102"},{SmsStatus:"failed"}] as Record<string,string>[]){
      await assert.rejects(initial.receive(...initial.notice("delivered",change)));
    }
    for(const status of ["queued","sent"])assert.equal(await initial.receive(...initial.notice(status)),"unchanged");
    assert.equal(await queue.leaseDelivery(),null);
    await db.exec("update hd_inventory.pass_delivery_jobs set lease_until=now()-interval '1 second'");
    await assert.rejects(exercisePassSms(db,initial.lease,config,options));
    await assert.rejects(exercisePassSms(db,initial.lease,config,{...options,optedOut:true}));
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
    await db.exec("drop function hd_inventory.get_test_pass(text)");
    // Any pass lookup now throws. Opt-out must skip directly to email.
    for(const email of ["fixture@example.invalid",null]){
      const claim=crypto.randomUUID();
      await db.query("insert into hd_inventory.claims values($1,$2)",[claim,destination]);
      await db.query("insert into hd_inventory.private_passes values($1,$2)",[claim,"c".repeat(64)]);
      await db.query("insert into hd_inventory.pass_delivery_jobs(claim_id,provider_email) values($1,$2)",[claim,email]);
      const sms=await queue.leaseDelivery();
      assert.ok(sms&&sms.channel==="sms");
      const skip=()=>exercisePassSms(db,sms,config,{...options,optedOut:true});
      assert.deepEqual(await skip(),{fallback:"screen-and-email"});
      await assert.rejects(skip());
      const attempt=await db.query("select succeeded,finished_at is not null as done from hd_inventory.pass_delivery_attempts where claim_id=$1",[claim]);
      assert.deepEqual(attempt.rows,[{succeeded:false,done:true}]);
      const next=await queue.leaseDelivery();
      if(email){
        assert.ok(next&&next.channel==="email"&&next.destination===email);
        assert.equal(await queue.finishDelivery(next.attemptId,next.leaseId,true),true);
      }else{
        assert.equal(next,null);
        assert.equal((await db.query<{result:string}>("select result from hd_inventory.pass_delivery_jobs where claim_id=$1",[claim])).rows[0].result,"failed");
        assert.equal((await db.query("select * from hd_inventory.payment_incidents where incident_key=$1",["delivery:"+claim])).rows.length,1);
      }
      assert.equal(await queue.leaseDelivery(),null);
    }
  }finally{await db.close();}
});
