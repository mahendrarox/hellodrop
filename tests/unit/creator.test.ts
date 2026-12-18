import {test,before,after} from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import {creatorFixture,digest,type Partner} from "../fixtures/creator";
import {creatorPilot} from "../../lib/commerce/creator";
import {createTestStripe} from "../../lib/commerce/stripe-test";
import {processRefund} from "../../lib/commerce/cashier";
const native=process.env.HD321_NATIVE_TEST==="1";
const pool=native?new (require("pg").Pool)({host:"127.0.0.1",port:54921,user:"hd321",password:process.env.HD321_DB_PASSWORD,database:"postgres",max:20}):null;
const db=native?null:new PGlite();
const q=<T=Record<string,unknown>>(sql:string,params:unknown[]=[])=>(
  native?pool.query(sql,params):db!.query<T>(sql,params)) as Promise<{rows:T[]}>;
const exec=(sql:string)=>native?pool.query(sql):db!.exec(sql);
const row=async(sql:string,...p:unknown[])=>(await q(sql,p)).rows[0];
const f=creatorFixture(q,exec);
const earn=(id:string)=>row("select * from hd_inventory.creator_earnings where claim_id=$1",id);
const refund=(id:string)=>q("select hd_inventory.support_action($1,$2,'goodwill')",[f.admin,id]);
const enabled=(on:boolean)=>q("update hd_inventory.creator_settings set enabled=$1",[on]);
let marco:Partner,priya:Partner;
before(async()=>{await f.init();marco=await f.partner("marco");priya=await f.partner("priya")});
after(async()=>native?pool.end():db!.close());

test("[#324 RD-01] T-52 T-54 T-61 T-109 T-110 disabled defaults, verified creators, metro tags and reviewed media",async()=>{
  const run=await f.offer(f.other,15),b=await f.verified(),pending=await f.partner("dev",false);
  assert.equal(await f.click(b,marco),null);
  await enabled(true);
  assert.equal(await f.click(b,pending),null);
  assert.equal(await f.click(b,marco,run),null);
  const catalog=()=>row("select * from hd_inventory.creator_catalog($1,$2) where run_id=$3",marco.browser,digest(marco),run.id);
  assert.equal((await catalog()).path,null);assert.equal((await catalog()).repeat_cents,75);
  const tag=await f.pilot.tag(marco,run.id);assert.ok(tag);
  assert.equal(await f.pilot.tag(marco,run.id),tag);
  await f.pilot.tag(priya,run.id);
  await assert.rejects(f.pilot.tag(await f.partner("sam"),run.id),/Full for this run/);
  const media=(s:number,disclosed:boolean)=>row("select hd_inventory.submit_creator_media($1,$2,$3,$4,$5,'social',$6,$7) id",
    marco.browser,digest(marco),tag,run.id,"a".repeat(64),s,disclosed);
  await assert.rejects(media(21,true));await assert.rejects(media(15,false));
  const asset=await media(15,true);
  assert.equal((await row("select approved from hd_inventory.creator_media where id=$1",asset.id)).approved,null);
  await assert.rejects(q("select hd_inventory.review_creator_media($1,$2,true,null)",[f.staff,asset.id]),/Staff/);
  await q("select hd_inventory.review_creator_media($1,$2,true,null)",[f.admin,asset.id]);
  assert.equal((await catalog()).social_digest,"a".repeat(64));assert.equal((await catalog()).web_digest,null);
  const low=await f.run();
  await assert.rejects(q("select hd_inventory.publish_creator_rates($1,$2,400)",[f.admin,low.id]),/budget/);
  await q("select hd_inventory.publish_creator_rates($1,$2,400,'founder-exception-demo')",[f.admin,low.id]);
  await f.pilot.tag(marco,run.id,true);assert.equal(await f.click(b,marco,run),null);
});
test("[#324 RD-01] T-52 T-56 deliberate arrival proof bound to visitor, no bot, refresh, replay or expiry extension",async()=>{
  assert.deepEqual(await row("select hd_inventory.referral_in_window(now(),now()+interval '24 hours',24) as expired_boundary,hd_inventory.referral_in_window(now(),now()+interval '24 hours 0 minutes' - interval '1 microsecond',24) as last_instant"),{expired_boundary:false,last_instant:true});
  const b=f.rawBuyer();let time=100;
  const pilot=creatorPilot(q,randomBytes(32),()=>time);
  const nav={path:"/@marco",channel:"instagram",kind:"external-click",userInitiated:true} as const;
  for(const kind of ["internal","direct","reload","prefetch","preview"] as const)assert.equal(pilot.issue(b,{...nav,kind}),null);
  const proof=pilot.issue(b,nav)!;
  assert.equal(await pilot.arrive(b,proof+"x"),null);
  assert.equal(await pilot.arrive(f.rawBuyer(),proof),null);
  const first=await pilot.arrive(b,proof);
  assert.ok(first?.cookies.every(x=>x.includes("HttpOnly; Secure; SameSite=Lax")));
  assert.deepEqual(await pilot.arrive(b,proof),first);
  time+=60000;assert.equal(await pilot.arrive(b,proof),null);
  const run=await f.offer();
  await q("update hd_inventory.creator_visits set qualified_at=now()-interval '24 hours' where id=$1",[first!.visit]);
  assert.equal((await f.hold(b,run)).visit_id,null);
  const second=await f.click(b,marco);
  await q("update hd_inventory.creator_visits set qualified_at=now()-interval '23 hours 59 minutes' where id=$1",[second!.visit]);
  assert.equal((await f.hold(b,await f.offer())).visit_id,second!.visit);
});
test("[#324 RD-01] T-53 T-55 T-59 T-106 Frisco to Prosper last click, approved metros at both boundaries, no fallback",async()=>{
  const origin=await f.offer(f.other),target=await f.offer(),b=await f.verified();
  await f.pilot.tag(priya,origin.id);
  await f.click(b,marco);const click=await f.click(b,priya,origin);
  const c=await f.hold(b,target,2);
  assert.equal(c.visit_id,click!.visit);assert.equal(c.attributed_creator_id,priya.id);assert.equal(c.amount_cents,6400);
  await assert.rejects(q("update hd_inventory.claims set attributed_creator_id=$1 where id=$2",[marco.id,c.id]),/Immutable/);
  await f.pay(c);assert.equal((await earn(c.id)).reason,"competing_click");
  await refund(c.id);
  assert.equal((await earn(c.id)).state,"void");
  assert.equal((await f.hold(b,await f.offer())).visit_id,null);
  const z=await f.verified();await f.click(z,marco);
  await q("update hd_inventory.creator_markets set metro='austin' where area_id=(select id from hd_inventory.areas where slug='prosper')");
  await q("select hd_inventory.review_creator($1,$2,'active',array['dfw','austin'])",[f.admin,marco.id]);
  assert.equal((await f.hold(z,target)).attributed_creator_id,null);
  await f.click(z,marco);
  assert.equal((await f.hold(z,await f.offer())).attributed_creator_id,marco.id);
  await q("update hd_inventory.creator_markets set metro='dfw'");
  await q("select hd_inventory.review_creator($1,$2,'active',array['dfw'])",[f.admin,marco.id]);
});
test("[#324 RD-01] T-57 signed-in cross-browser timeline, typed number and signed-out browser cannot import another device",async()=>{
  const phone=await f.verified(),laptop=await f.verified({browser:randomUUID(),phone:phone.phone});
  await f.click(phone,marco);await f.click(laptop,priya);
  const c=await f.hold(phone,await f.offer());assert.equal(c.attribution_source,"verified");assert.equal(c.attributed_creator_id,priya.id);
  await f.click(laptop,marco);
  const outsider={browser:randomUUID(),phone:phone.phone};
  assert.equal((await f.hold(outsider,await f.offer())).visit_id,null);
  await assert.rejects(f.pilot.checkout(phone).hold({browserId:laptop.browser,runId:c.run_id,offerVersion:c.offer_version,phone:phone.phone,units:1}),/Visitor mismatch/);
});
test("[#324 RD-01] T-107 simultaneous holds, terminal release, Stripe session metadata, consumption, organic return",async()=>{
  const b=await f.verified(),r=await f.offer(),s=await f.offer();
  const click=await f.click(b,marco);
  const both=await Promise.all([f.hold(b,r),f.hold(b,s)]);
  assert.equal(both.filter(x=>x.visit_id).length,1);
  const winner=both.find(x=>x.visit_id)!;
  assert.equal((await f.hold(b,winner.run_id===r.id?r:s)).id,winner.id);
  await f.db.resolve({...f.binding(winner),outcome:"expired"});
  const next=await f.offer(),c=await f.hold(b,next);assert.equal(c.visit_id,click!.visit);
  let sent=false;
  const stripe=createTestStripe({HELLODROP_ENV:"staging",HELLODROP_ENABLE_TEST_CHECKOUT:"true",STRIPE_SECRET_KEY:"sk_test_synthetic",HELLODROP_CHECKOUT_ORIGIN:"https://staging.example.invalid"},async(_,init)=>{
    const p=init!.body as URLSearchParams;
    assert.equal(p.get("metadata[hellodrop_visit_id]"),click!.visit);
    assert.equal(p.get("metadata[hellodrop_creator_id]"),marco.id);
    assert.equal(p.get("metadata[hellodrop_attribution_source]"),"browser");sent=true;
    throw Error("Synthetic interruption");
  });
  await assert.rejects(stripe.create(c));assert.equal(sent,true);
  const at=new Date();await f.pay(c,at);await f.pay(c,at);
  assert.equal((await row("select reserved_by from hd_inventory.creator_visits where id=$1 and consumed_at is not null",click!.visit)).reserved_by,c.id);
  await refund(c.id);
  assert.equal((await row("select count(*)::int n from hd_inventory.creator_earnings where claim_id=$1",c.id)).n,1);
});
test("[#324 RD-02] T-58 T-63 T-67 self-claim, review hold, unused, suspension and paused link",async()=>{
  const p=await f.partner("alex"),r=await f.offer();
  await f.click(p,p);const self=await f.hold(p,r);await f.pay(self);assert.equal((await earn(self.id)).reason,"self_claim");
  const guest=f.rawBuyer();await f.click(guest,p);const c=await f.hold(guest,r);await f.pay(c);
  assert.equal((await earn(c.id)).state,"held");await assert.rejects(f.review(c.id,"clear"),/verification/);
  await f.verified(guest);await f.review(c.id,"clear");assert.equal((await earn(c.id)).state,"pending");
  await f.window(r.id,27);await q("select hd_inventory.close_no_shows($1)",[r.id]);
  assert.equal((await earn(c.id)).reason,"unused");
  const newBuyer=await f.verified();await f.click(newBuyer,p);const x=await f.hold(newBuyer,await f.offer());await f.pay(x);
  await q("select hd_inventory.review_creator($1,$2,'suspended','{}')",[f.admin,p.id]);
  assert.equal((await earn(x.id)).state,"void");assert.equal(await f.click(newBuyer,p),null);
  await assert.rejects(f.review(x.id,"clear"),/Final earning/);
});
test("[#324 RD-02] T-108 split customer/run and concurrent first purchases earn one acquisition premium",async()=>{
  const p=await f.partner("meera"),b=await f.verified(),r=await f.offer();
  await f.click(b,p);const c=await f.hold(b,r,2);await f.pay(c);
  await f.click(b,marco);const split=await f.hold(b,r);await f.pay(split);
  assert.equal(await earn(split.id),undefined);assert.equal((await earn(c.id)).reason,"duplicate_run");
  await refund(c.id);assert.equal((await earn(c.id)).state,"void");
  const b2=await f.verified(),a=await f.offer(),d=await f.offer();
  await f.click(b2,p);const x=await f.hold(b2,a);await f.click(b2,p);const y=await f.hold(b2,d);
  await Promise.all([f.pay(x),f.pay(y)]);
  const both=await Promise.all([earn(x.id),earn(y.id)]);
  assert.deepEqual(both.map(e=>e.amount_cents).sort(),[150,75]);
  assert.equal(both.filter(e=>e.new_customer).length,1);
  assert.ok(both.some(e=>e.state==="held"));
});
test("[#324 RD-02] T-63 T-64 T-65 T-111 reconciled manual payout, retry, refund adjustment and new vs repeat",async()=>{
  const creator=await f.partner("nova"),b=await f.verified(),r=await f.offer();
  await f.click(b,creator);const c=await f.hold(b,r,3);
  await q("update hd_inventory.creator_settings set new_cents=180");
  const key=await f.pay(c);assert.equal((await earn(c.id)).amount_cents,150);
  await q("update hd_inventory.creator_settings set new_cents=150");
  await assert.rejects(f.review(c.id),/Redemption/);
  await f.window(r.id);await f.desk.submit(r.id,key.code,{action:"redeem"});
  await f.review(c.id);assert.equal((await earn(c.id)).state,"payable");
  await q("select hd_inventory.creator_risk($1,$2,'card_reuse','demo risk evidence')",[f.admin,c.id]);
  await assert.rejects(f.review(c.id),/clearance/);
  await f.review(c.id,"clear");await f.review(c.id);
  const payout=(amount:number,ref:string)=>row("select hd_inventory.record_creator_payment($1,$2,date_trunc('week',now() at time zone 'America/Chicago')::date,$3,$4) id",f.admin,creator.id,amount,ref);
  await assert.rejects(payout(151,"wrong-transfer"),/mismatch/);
  const results=await Promise.all([payout(150,"demo-proof"),payout(150,"demo-proof")]);
  assert.equal(results[0].id,results[1].id);assert.equal((await earn(c.id)).state,"paid");
  await assert.rejects(payout(150,"new-proof"),/Conflicting/);
  const organic=await f.hold(b,await f.offer());await f.pay(organic);assert.equal(await earn(organic.id),undefined);
  await f.click(b,creator);const repeat=await f.hold(b,await f.offer());await f.pay(repeat);
  assert.equal((await earn(repeat.id)).amount_cents,75);
  const incident=await row("select hd_inventory.support_action($1,$2,'open',null,'wrong_item') id",f.admin,c.id);
  await q("select hd_inventory.support_action($1,$2,'restaurant_failure',$3)",[f.admin,c.id,incident.id]);
  for(let i=0;i<10;i++)if(!await processRefund(q,{lookup:async()=>null,create:async(data,k)=>({...data,id:"re_"+k.replaceAll("-",""),status:"succeeded"})}))break;
  const report=await f.pilot.report(creator);
  assert.equal(report.adjustments_cents,-150);assert.equal(report.payments.length,1);
  assert.equal(report.earnings.length,2);assert.ok(!JSON.stringify(report).includes(b.phone));
  assert.equal((await f.pilot.report(priya)).payments.length,0);
  await assert.rejects(f.pilot.report({browser:b.browser,session:creator.session}));
});
test("[#324 RD-02] T-65 no public access to visit identifiers, earnings, transfers or creator actions",async()=>{
  for(const role of ["anon","authenticated","service_role"]){
    const sql="begin; set local role "+role+"; select * from hd_inventory.creator_earnings; commit;";
    if(native){
      const client=await pool.connect();
      try{await assert.rejects(client.query(sql),/permission denied/)}
      finally{await client.query("rollback");client.release()}
    }else{
      try{await assert.rejects(db!.exec(sql),/permission denied/)}
      finally{await db!.exec("rollback")}
    }
  }
});
test("[#324 RD-02] T-111 a paid refund offsets the next weekly record exactly once",async()=>{
  const partner=await f.partner("jamie");
  async function sale(){
    const customer=await f.verified(),r=await f.offer();
    await f.click(customer,partner);const c=await f.hold(customer,r);
    const key=await f.pay(c);await f.window(r.id);await f.desk.submit(r.id,key.code,{action:"redeem"});
    await f.review(c.id);
    return c;
  }
  const first=await sale();
  await q("update hd_inventory.creator_earnings set reconciled_at=now()-interval '8 days' where claim_id=$1",[first.id]);
  const record=(days:number,amount:number,reference:string)=>row("select hd_inventory.record_creator_payment($1,$2,date_trunc('week',now() at time zone 'America/Chicago')::date-$3::int,$4,$5) id",f.admin,partner.id,days,amount,reference);
  await record(7,150,"pilot-last-week");
  const incident=await row("select hd_inventory.support_action($1,$2,'open',null,'wrong_item') id",f.admin,first.id);
  await q("select hd_inventory.support_action($1,$2,'restaurant_failure',$3)",[f.admin,first.id,incident.id]);
  await assert.rejects(record(0,150,"pilot-this-week"),/Pending refund/);
  await processRefund(q,{lookup:async()=>null,create:async data=>({...data,id:"re_jamie",status:"succeeded"})});
  await sale();await sale();
  await assert.rejects(record(0,300,"pilot-this-week"),/mismatch/);
  const net=await record(0,150,"pilot-this-week");
  assert.deepEqual(net,await record(0,150,"pilot-this-week"));
  assert.equal((await row("select count(*)::int n from hd_inventory.creator_offsets where claim_id=$1",first.id)).n,1);
});
