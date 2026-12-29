import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {rehearsalLedger,contributionWarning} from "../../lib/creators/drop-ledger";
import {empty,type Draft} from "../../lib/drops/setup";
import {stripeTestProvider} from "../../lib/commerce/test-checkout-candidate";

const at=Date.parse("2027-01-15T19:00:00Z"),day=86400000;
const version="tray:1";
const creators=[{id:"01",handle:"maya",identity:"owner"},{id:"02",handle:"dev",identity:"second"}];
function example():Draft{
  return {...empty,restaurant:"Sample Kitchen",name:"Family tray",contents:"Biryani",feeds:"4",contains:["Milk"],
    poster:randomUUID(),stock:"20",price:"32",tax:"8.25",newPay:"fixed",newRate:"1.50",
    returningPay:"percent",returningRate:"2.50",address:"1 Sample",city:"Prosper",
    date:"2027-01-16",start:"18:00",end:"20:00",prep:"60",phone:"2145550100",opens:"2027-01-14T09:00"};
}
function setup(prior:string[]=[]){
  const ledger=rehearsalLedger(prior),draft=example();
  const [maya,dev]=ledger.register({version,draft,creators});
  const hold=(visitor:string,time=at,id:string=randomUUID(),target=version,units=1)=>
    ledger.reserve({id,version:target,visitor,at:time,units});
  const pay=(id:string,identity?:string,total=3464)=>{
    const p={intent:"payment-"+id,total,stripe:130,identity};
    ledger.accept(id,p);ledger.accept(id,p);
  };
  return {ledger,draft,maya,dev,hold,pay};
}
test("[#497 RD-01] A-2 A-7 T-52 T-55 T-56 Last valid opening on the correct Drop, strictly under 24h",()=>{
  const {ledger,draft,maya,dev,hold}=setup();
  const [other]=ledger.register({version:"box:2",draft,creators});
  assert.notEqual(maya,other);
  assert.throws(()=>ledger.register({version,draft,creators}));
  assert.equal(ledger.arrive("/@unknown/drop-tray-1","browser",at),undefined);
  ledger.arrive(maya,"browser",at-200);
  const visit=ledger.arrive(dev,"browser",at-100);
  ledger.arrive(maya,"browser",at-300);
  ledger.arrive(other,"browser",at-50);
  assert.equal(hold("other").referral,undefined);
  const a=hold("browser");
  assert.equal(a.referral?.visit_id,visit);
  assert.equal(a.referral?.attributed_creator_id,"02");
  assert.equal(hold("browser").referral,undefined);
  ledger.terminalUnpaid(a.id);
  assert.equal(hold("browser").referral?.visit_id,visit);
  ledger.arrive(maya,"old",at-day);
  ledger.arrive(maya,"recent",at-day+1);
  assert.equal(hold("old").referral,undefined);
  assert.equal(hold("recent").referral?.attributed_creator_id,"01");
});

test("[#497 RD-01] A-8 T-59 Held attribution survives retries and both payment metadata copies",async()=>{
  const {ledger,draft,maya,dev,hold}=setup();
  const visit=ledger.arrive(maya,"browser",at);
  draft.newRate="11";
  const a=hold("browser");
  ledger.arrive(dev,"browser",at+1);
  assert.deepEqual(hold("browser",at+1,a.id),a);
  assert.equal(a.referral?.fee_new,"cents:150");
  assert.equal(a.referral?.fee_repeat,"bps:250");
  const env={HELLODROP_ENV:"staging",HELLODROP_STAGING:"1",LIVE_PAYMENTS:"off",HD_PILOT:"1",
    HD_STRIPE_TEST:"1",HELLODROP_ALLOW_SMS:"false",STRIPE_SECRET_KEY:["sk","test","offline"].join("_")};
  let corrupt=false;
  const provider=stripeTestProvider(env,"https://staging-site.hellodrop.ai",async(_url,opts)=>{
    const body=new URLSearchParams(String(opts?.body));
    for(const [key,value] of Object.entries({...a.referral,claim_id:a.id})){
      assert.equal(body.get("metadata["+key+"]"),value);
      assert.equal(body.get("payment_intent_data[metadata]["+key+"]"),value);
    }
    assert.equal(body.get("metadata[visit_id]"),visit);
    assert.ok(!String(opts?.body).includes("browser"));
    return Response.json({livemode:false,id:"cs_test_fixture",url:"https://checkout.stripe.com/c/pay/cs_test_fixture",
      client_reference_id:a.id,mode:"payment",currency:"usd",amount_total:3464,status:"open",payment_status:"unpaid",
      metadata:{claim_id:a.id,...a.referral,...(corrupt?{fee_new:"cents:151"}:{})}});
  },version);
  assert.equal((await provider.create(a)).id,"cs_test_fixture");
  corrupt=true;
  await assert.rejects(provider.create(a),/does not match/);
});

test("[#497 RD-02] E-1 E-2 A-13 T-59 New once across Drops, returning percent on pre-tax food, one earning per customer",()=>{
  const {ledger,draft,maya,dev,hold,pay}=setup();
  const [second]=ledger.register({version:"box:2",draft,creators});
  draft.newRate="9";
  ledger.arrive(maya,"one",at);
  const a=hold("one",at,randomUUID(),version,2);
  pay(a.id,"buyer",6928);
  assert.throws(()=>ledger.statement(version),/Resolve/);
  ledger.finish(a.id,"pickedUp");
  ledger.arrive(dev,"two",at);
  const b=hold("two");pay(b.id,"buyer");ledger.finish(b.id,"pickedUp");
  assert.deepEqual(ledger.statement(version).earnings.map(e=>[e.cents,e.reason]),[[150,undefined],[0,"duplicate"]]);
  ledger.arrive(second,"next",at);
  const c=hold("next",at,randomUUID(),"box:2");pay(c.id,"buyer");ledger.finish(c.id,"pickedUp");
  assert.equal(ledger.statement("box:2").expected.influencer,80);
  ledger.finish(a.id,"restaurantRefund");
  assert.equal(ledger.statement(version).expected.influencer,0);
  assert.equal(ledger.statement(version).expected.refunds,6928);
});

test("[#497 RD-02] A-11 E-1 T-58 T-67 No commission for self-orders, refunds, no-shows, suspended or unverified creators",()=>{
  const {ledger,maya,dev,hold,pay}=setup();
  for(const [i,outcome] of (["pickedUp","restaurantRefund","noShow","pickedUp"] as const).entries()){
    ledger.arrive(i===3?dev:maya,"v"+i,at);
    const a=hold("v"+i);pay(a.id,i===0?"owner":"buyer"+i);ledger.finish(a.id,outcome);
  }
  ledger.suspend("02");
  assert.equal(ledger.arrive(dev,"after",at),undefined);
  const {expected,earnings}=ledger.statement(version);
  assert.equal(expected.influencer,0);
  assert.deepEqual(earnings.map(e=>e.reason),["self","restaurantRefund","noShow","suspended"]);
  ledger.arrive(maya,"unverified",at);
  const id=hold("unverified").id;pay(id);ledger.finish(id,"pickedUp");
  assert.throws(()=>ledger.statement(version),/unverified/);
});

test("[#497 RD-02] E-9 T-59 Check every cent and refuse mismatched statements, duplicate transfers and late mutation",()=>{
  const {ledger,maya,hold,pay}=setup();
  ledger.arrive(maya,"v",at);
  const id=hold("v").id;
  assert.throws(()=>pay(id,"buyer",3500),/mismatch/);
  pay(id,"buyer");ledger.finish(id,"pickedUp");
  const statement={payments:3464,refunds:0,tax:264,restaurant:2720,influencer:150,helloDrop:200,stripe:130,dispute:0};
  const report=ledger.statement(version);
  assert.deepEqual(report.expected,statement);
  assert.equal(report.difference,0);
  assert.equal(report.restaurantTransfer,2984);
  const evidence={...statement,creatorPayments:[{creator:"01",cents:150}]};
  for(const k of Object.keys(statement) as (keyof typeof statement)[]){
    assert.throws(()=>ledger.markPaid(version,{...evidence,[k]:statement[k]+1},"reference","founder",at),/mismatch/);
  }
  assert.throws(()=>ledger.markPaid(version,{...evidence,tax:265,restaurant:2719},"reference","founder",at),/mismatch/);
  assert.throws(()=>ledger.markPaid(version,evidence,"","founder",at));
  const record=ledger.markPaid(version,evidence,"reference","founder",at);
  assert.deepEqual(ledger.markPaid(version,evidence,"reference","founder",at+1),record);
  assert.throws(()=>ledger.markPaid(version,evidence,"second","founder",at));
  assert.throws(()=>ledger.finish(id,"noShow"));
});

test("[#497 RD-02] R-2 T-109 Negative projected contribution requires a recorded founder note and sufficient budget",()=>{
  const draft={...example(),newRate:"8"};
  const ledger=rehearsalLedger(),p={version,draft,creators};
  const warning=contributionWarning(draft);
  assert.ok(warning.warning&&warning.newClaim<0&&warning.returningClaim>0);
  assert.throws(()=>ledger.register(p),/loss/);
  const override={founder:"founder",note:"Pilot",budget:warning.lossBudget};
  assert.throws(()=>ledger.register({...p,override:{...override,budget:1}}));
  assert.equal(ledger.register({...p,override}).length,2);
});

test("[#497 RD-02] E-9 T-59 A balanced total cannot hide payment to the wrong influencer",()=>{
  const {ledger,maya,dev,hold,pay}=setup(["repeat"]);
  for(const [path,buyer] of [[maya,"first"],[maya,"second-buyer"],[dev,"repeat"]]){
    ledger.arrive(path,buyer,at);
    const {id}=hold(buyer);
    pay(id,buyer);
    ledger.finish(id,"pickedUp");
  }
  const {expected,creatorPayments}=ledger.statement(version);
  assert.equal(expected.influencer,380);
  assert.deepEqual(creatorPayments,[{creator:"01",cents:300},{creator:"02",cents:80}]);
  const mark=(lines:typeof creatorPayments)=>ledger.markPaid(version,{...expected,creatorPayments:lines},"transfer","founder",at);
  assert.throws(()=>mark([]),/mismatch/);
  assert.throws(()=>mark([{creator:"01",cents:80},{creator:"02",cents:300}]),/mismatch/);
  assert.throws(()=>mark([{creator:"01",cents:300},{creator:"01",cents:80}]),/mismatch/);
  assert.throws(()=>mark([{creator:"01",cents:300},{creator:"03",cents:80}]),/mismatch/);
  const original=structuredClone(creatorPayments.reverse());
  const receipt=mark(creatorPayments);
  creatorPayments[0].cents=0;
  assert.deepEqual(receipt.statement.creatorPayments,original);
  assert.deepEqual(mark(original),receipt);
});

test("[#497 RD-02] A-13 A-14 E-1 T-59 Review resolves a held earning once without rewriting the payment",()=>{
  const {ledger,maya,hold,pay}=setup();
  ledger.arrive(maya,"pending",at);
  const {id}=hold("pending");pay(id);ledger.finish(id,"pickedUp");
  const decision={action:"clear" as const,identity:"verified-customer",actor:"founder",evidence:"review-1",at:at+10,
    intent:"payment-"+id};
  assert.throws(()=>ledger.statement(version),/unverified/);
  assert.throws(()=>ledger.reviewAttribution(id,{...decision,actor:" "}),/evidence/);
  assert.throws(()=>ledger.reviewAttribution(id,{...decision,intent:"different"}),/intent/);
  assert.throws(()=>ledger.reviewAttribution(id,{...decision,identity:""}),/identity/);
  assert.throws(()=>ledger.reviewAttribution(id,{...decision,evidence:""}),/evidence/);
  const result=ledger.reviewAttribution(id,decision);
  result.actor="changed";
  assert.equal(ledger.reviewRecord(id)?.actor,"founder");
  assert.equal(ledger.statement(version).expected.influencer,150);
  pay(id); // exact payment redelivery is still idempotent
  assert.throws(()=>pay(id,"verified-customer"),/Conflicting payment/);
  assert.throws(()=>ledger.reviewAttribution(id,decision),/pending/);
  const report=ledger.statement(version);
  ledger.markPaid(version,{...report.expected,creatorPayments:report.creatorPayments},"ref","founder",at+15);
  assert.throws(()=>ledger.reviewAttribution(id,decision),/settled/);
});

test("[#497 RD-02] A-11 A-13 A-14 E-1 T-58 T-59 Voids, self orders and duplicate reviews cannot create premiums",()=>{
  const {ledger,maya,hold,pay}=setup(["known"]);
  function pickup(visitor:string,identity?:string){
    ledger.arrive(maya,visitor,at);
    const {id}=hold(visitor);pay(id,identity);ledger.finish(id,"pickedUp");
    return id;
  }
  const delayed=pickup("one"), other=pickup("two","same");
  const audit=(id:string)=>({intent:"payment-"+id,actor:"founder",at:at+1,evidence:"proof-"+id});
  const clear=(id:string,identity:string)=>ledger.reviewAttribution(id,{...audit(id),action:"clear",identity});
  assert.throws(()=>clear(other,"someone-else"),/pending/);
  clear(delayed,"same");
  clear(pickup("three"),"owner");
  clear(pickup("four"),"known");
  const denied=pickup("five");
  ledger.reviewAttribution(denied,{...audit(denied),action:"void"});
  assert.throws(()=>clear(denied,"same"),/pending/);
  const report=ledger.statement(version);
  assert.deepEqual(report.earnings.map(e=>[e.reason,e.cents]),
    [["duplicate",0],[undefined,150],["self",0],[undefined,80],["review_void",0]]);
  assert.equal(report.expected.payments,5*3464);
  assert.equal(report.difference,0);
});
