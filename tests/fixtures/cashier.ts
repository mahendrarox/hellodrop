// Disposable synthetic DB only. Never point this at an application database.
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {createCheckoutStore,type CheckoutClaim} from "../../lib/commerce/checkout-store";
import {cashier} from "../../lib/commerce/cashier";
type Query=<T=Record<string,unknown>>(sql:string,params?:unknown[])=>Promise<{rows:T[]}>;
export const origin="https://staging.example.invalid";
export const schema="create role anon;create role authenticated;create role service_role bypassrls;begin;"+
  ["001_inventory","002_claim_ledger","003_private_pass","004_cashier"].map(n=>readFileSync("db/candidates/"+n+".sql","utf8")).join("\n")+"commit;";
export function fixture(q:Query,exec:(s:string)=>Promise<unknown>){
  const seller=randomUUID(),other=randomUUID(),admin=randomUUID(),staff=randomUUID(),wrong=randomUUID();
  const db=createCheckoutStore(q);
  let buyer=0;
  async function init(){
    await exec(schema);
    await exec(`insert into hd_inventory.areas(slug,name,time_zone) values('prosper','Prosper','America/Chicago');
      insert into hd_inventory.cuisines(slug,label) values('indian','Indian'),('pizza','Pizza');
      insert into hd_inventory.restaurants(id,area_id,cuisine_id,slug,name,address,status,terms_accepted_at)
        select case when c.slug='pizza' then '${other}'::uuid else '${seller}'::uuid end,a.id,c.id,c.slug,
        'Saffron Table','Demo pickup, Prosper','active',now() from hd_inventory.areas a cross join hd_inventory.cuisines c;
      update hd_inventory.checkout_settings set test_checkout_enabled=true;`);
    for(const [session,restaurant] of [[admin,null],[staff,seller],[wrong,other]]){
      const person=randomUUID();
      await q("select hd_inventory.record_verified_gate_session($1,$2,now()+interval '1 hour')",[session,person]);
      await q("insert into hd_inventory.approval_authorities(principal_id,gate,restaurant_id,expires_at) values($1,$2,$3,now()+interval '1 hour')",
        [person,restaurant?"restaurant":"founder",restaurant]);
      await q("insert into hd_inventory.staff_roles(principal_id,role,restaurant_id,expires_at) values($1,$2,$3,now()+interval '1 hour')",
        [person,restaurant?"cashier":"admin",restaurant]);
    }
  }
  async function run(quantity=10,owner=seller,price=3200,review?:(id:string,v:string)=>Promise<unknown>){
    const id=randomUUID();
    const {version}=(await q<{version:string}>(`with d as (insert into hd_inventory.drops(restaurant_id,slug,dish_key,status)
        values($1,$2,'biryani','active') returning id)
      insert into hd_inventory.drop_runs(id,drop_id,run_number,name,description,includes,allergens,price_cents,
        quantity,opens_at,closes_at,use_starts_at,use_ends_at,use_window_text,prep_lead_minutes,video_url,poster_url)
      select $3,id,1,'Biryani Family Tray','Rice',array['tray'],array['milk'],$5,$4,
        now()+interval '5 minutes',now()+interval '1 hour',now()+interval '2 hours',now()+interval '3 hours','Pickup',15,'clip','poster'
        from d returning offer_version as version`,[owner,"demo-"+id,id,quantity,price])).rows[0];
    for(const [gate,session] of [["restaurant",owner===seller?staff:wrong],["founder",admin]]){
      if(gate==="founder" && review)await review(id,version);
      const {token}=(await q<{token:string}>("select hd_inventory.issue_gate_ticket($1,$2,$3,$4) token",[session,id,version,gate])).rows[0];
      await q("select hd_inventory.decide_offer($1,$2,$3,$4)",[token,id,version,gate]);
    }
    await exec(`begin;alter table hd_inventory.drop_runs disable trigger guard_offer;
      update hd_inventory.drop_runs set opens_at=now()-interval '4 days' where id='${id}';
      alter table hd_inventory.drop_runs enable trigger guard_offer;commit;`);
    return {id,version};
  }
  async function hold(r:{id:string;version:string},units=1){
    return db.hold({runId:r.id,offerVersion:r.version,browserId:randomUUID(),phone:"+1214555"+String(++buyer).padStart(4,"0"),units});
  }
  function binding(c:CheckoutClaim){
    return {claimId:c.id,runId:c.run_id,offerVersion:c.offer_version,sessionId:"cs_test_"+c.id.replaceAll("-",""),amount:c.amount_cents};
  }
  async function pay(c:CheckoutClaim,time=new Date()){
    await db.resolve({...binding(c),outcome:"paid",paymentId:"pi_"+c.id.replaceAll("-",""),completedAt:time});
    return (await q<{code:string;token:string}>("select pass_code code,pass_token token from hd_inventory.claims where id=$1",[c.id])).rows[0];
  }
  // Advance only fixture timestamps, keeping the immutable terms aligned.
  async function window(runId:string,offsetHours=0){
    await exec(`begin;alter table hd_inventory.drop_runs disable trigger guard_offer;
      update hd_inventory.drop_runs set closes_at=now()-interval '${offsetHours+2} hours',
        use_starts_at=now()-interval '${offsetHours+1} hours',use_ends_at=now()+interval '${1-offsetHours} hours',
        final_count_sent_at=now()-interval '${offsetHours+2} hours' where id='${runId}';
      alter table hd_inventory.drop_runs enable trigger guard_offer;
      alter table hd_inventory.pass_terms disable trigger freeze_pass_terms;
      update hd_inventory.pass_terms t set pickup_start=r.use_starts_at,pickup_end=r.use_ends_at from hd_inventory.claims c
        join hd_inventory.drop_runs r on r.id=c.run_id where c.id=t.claim_id and r.id='${runId}';
      alter table hd_inventory.pass_terms enable trigger freeze_pass_terms;commit;`);
  }
  return {init,run,hold,binding,pay,window,seller,other,admin,staff,wrong,db,desk:cashier(q,staff,origin)};
}
