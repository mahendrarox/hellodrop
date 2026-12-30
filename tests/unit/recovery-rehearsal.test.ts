import test from "node:test";
import assert from "node:assert/strict";
import {initial,type Batch,type Order} from "../../lib/pilot/run";
import {rehearseRecovery,paperList,lostResponse} from "../../scripts/recovery/rehearsal";

const founder={role:"founder" as const,id:"founder"};
const staff={role:"cashier" as const,id:"clerk",restaurant:"north"};
const customer={role:"customer" as const,id:"buyer"};
const start=Date.UTC(2027,0,16,0),end=start+7200000,cutoff=start-3600000;
const ref="abcd0001",email="buyer@example.invalid";
function batch(){
  const orders:Order[]=[1,2,3].map(n=>({id:"test-abcd000"+n,buyer:"private",phone:"+12145550100",
    units:n,expires:cutoff-1,paid:cutoff-100,code:"QR"+n,pickupCode:"301"+n}));
  const b:Batch={...initial(),version:"offer:1",orders,quantity:6,opened:cutoff-500,leadMinutes:60,pickupSlot:{start,end},
    practice:{name:"Tray",seller:"Test Kitchen",address:"Sample Street",contents:"Curry",contains:[],price:1000,
      unit:"tray",plural:"trays",limit:3,feeds:4,tax:{rate:0,mode:"included"},video:"",poster:""}};
  return b;
}
const make=(b=batch())=>rehearseRecovery(b,"north",[{orderId:b.orders[0].id,email}]);

test("[#507 RD-01] C-15 M-17 T-39 T-50 No-send pass, retry, cancellation and verified refund",()=>{
  const b=batch(),r=make(b),before=structuredClone(b);
  const id=r.prepare(founder,ref,cutoff)!;
  assert.ok(id);assert.equal(r.prepare(founder,ref,cutoff),id);
  assert.equal(r.preview(staff,id,start,"delivered"),undefined);
  const failure=r.preview(founder,id,start,"failed")!;
  assert.ok(failure.needsHelp);assert.equal(failure.to,email);assert.match(failure.body,/Code 3011.*Sample Street/);assert.doesNotMatch(failure.subject,/3011/);
  const retry=r.preview(founder,id,start+1,"delivered")!;
  assert.equal(retry.link,failure.link);assert.ok(retry.link?.startsWith("https://preview.invalid/saved-pass#"));
  assert.equal(r.preview(founder,id,start+2,"delivered"),undefined);
  r.observe(ref,"cancelled",start+3);
  const cancel=r.preview(founder,r.prepare(founder,ref,start+4)!,start+4,"delivered")!;
  assert.equal(cancel.subject,"Drop cancelled");assert.equal(cancel.link,undefined);
  r.observe(ref,"refund",start+5);
  const refund=r.preview(founder,r.prepare(founder,ref,start+6)!,start+6,"delivered")!;
  assert.equal(refund.subject,"Refund confirmed");assert.equal(refund.link,undefined);
  assert.deepEqual(b,before);
  assert.throws(()=>rehearseRecovery(b,"north",[{orderId:b.orders[0].id,email:"user@example.org"}]));
});

test("[#507 RD-01] C-15 T-39 A failed pass cannot be resent once collection is unavailable",()=>{
  for(const state of ["used","refund","pending","cancelled"] as const){
    const r=make(),id=r.prepare(founder,ref,start)!;
    r.preview(founder,id,start,"failed");r.observe(ref,state,start+1);
    assert.equal(r.preview(founder,id,start+2,"delivered"),undefined);
    assert.deepEqual(r.pending(founder),[]);
    if(state==="pending")assert.equal(r.prepare(founder,ref,start+3),undefined);
  }
});

test("[#507 RD-02] X-12 PX-2 T-34 T-74 Lost pass is neutral. Only founder can see exact status",()=>{
  const r=make();
  for(const [code,address] of [[ref,"wrong@example.invalid"],["bad",email],[ref,""],[ref,email]])
    assert.equal(r.lost("first",code,address,start),lostResponse);
  assert.deepEqual(r.pending(founder),[]);
  for(let i=0;i<2;i++)assert.equal(r.lost("second",ref,email,start),lostResponse);
  assert.equal(r.pending(founder)?.length,1);
  assert.equal(r.lookup(customer,ref,start),undefined);assert.equal(r.lookup(staff,ref,start),undefined);
  assert.equal(r.pending(customer),undefined);assert.equal(r.lookup(founder,ref.slice(1),start),undefined);
  assert.doesNotMatch(JSON.stringify(r.lookup(founder,ref,start)),/3011|QR1|555|@|saved-pass/);
  assert.equal(r.preview(founder,r.pending(founder)![0],start,"delivered")?.to,email);
  const b=batch();b.orders[1].id="another-"+ref;
  assert.equal(make(b).lookup(founder,ref,start),undefined);
});

test("[#507 RD-03] X-7 X-10 X-19 X-21 X-22 T-33 T-83 Printed backup scopes quantity, rejects stale codes and preserves pickup time",()=>{
  const r=make(),wrong={...staff,restaurant:"south"};
  assert.equal(r.print(wrong,start),undefined);assert.equal(r.print(staff,cutoff-1),undefined);
  r.observe("abcd0003","used",start);
  const list=r.print(staff,start)!;
  assert.deepEqual(list.rows,[{code:"3011",units:1},{code:"3012",units:2}]);
  const text=paperList(list);assert.match(text,/Test Kitchen/);assert.match(text,/Time \(CT\)/);
  assert.doesNotMatch(text,/QR|555|abcd000|3013|buyer|@/);
  r.observe(ref,"refund",start+1);
  assert.equal(r.reconcile(staff,list,"3011",start+2,end),"incident");
  assert.equal(r.reconcile(wrong,list,"3012",start+2,end),"refused");
  assert.equal(r.reconcile(staff,list,"3012",start+2,end+86400001),"refused");
  assert.equal(r.reconcile(staff,list,"3012",end,end+1),"refused");
  assert.equal(r.reconcile(staff,list,"3012",start+3,end+10),"recorded");
  assert.equal(r.reconcile(staff,list,"3012",start+3,end+11),"incident");
  assert.deepEqual(r.audit(founder),{entries:[{at:start+3,by:"clerk",recorded:end+10}],incidents:2});
  assert.equal(r.audit(staff),undefined);
});

test("[#509 RD-01] M-19 M-22 M-23 T-24 T-43 Preview only current order notices, no marketing or real recipients",()=>{
  const b=batch(),r=make(b),before=structuredClone(b);
  assert.equal(r.orderMessage(staff,ref,"pass",start,"delivered"),undefined);
  assert.equal(r.orderMessage(founder,ref,"change",start,"delivered"),undefined);
  const pass=r.orderMessage(founder,ref,"pass",start,"delivered")!;
  assert.equal(pass.previewLogo,"/icon.svg");
  assert.equal(pass.channel,"sms");assert.equal(pass.sending,false);
  assert.equal(pass.to,b.orders[0].phone);
  assert.match(pass.body!,/HelloDrop test: You\x27re set! Code 3011\. 1 x Tray from Test Kitchen\. Pickup Fri Jan 15, 6-8 PM CT, Sample Street\. Show your code or open your pass \(keep it private\): https:\/\/preview\.invalid\/saved-pass#/);
  assert.doesNotMatch(pass.body!,/DropList|Reply YES|QR1\b/);
  assert.match(pass.body!,/^[\x20-\x7e]+$/);
  assert.equal(r.orderMessage(founder,ref,"pass",start+1,"delivered"),undefined);
  r.markCountIssue(founder,ref);
  assert.match(r.orderMessage(founder,ref,"change",start+1,"delivered")!.body!,/count issue/);
  r.observe(ref,"cancelled",start+2);
  const cancelled=r.orderMessage(founder,ref,"cancelled",start+2,"delivered")!;
  assert.match(cancelled.body!,/cancelled/);assert.doesNotMatch(cancelled.body!,/saved-pass|refund is confirmed|3011/i);
  r.observe(ref,"pending",start+3);
  assert.equal(r.orderMessage(founder,ref,"refund",start+3,"delivered"),undefined);
  r.observe(ref,"refund",start+4);
  const refund=r.orderMessage(founder,ref,"refund",start+4,"delivered")!;
  assert.match(refund.body!,/refund is confirmed/);assert.doesNotMatch(refund.body!,/3011|saved-pass/);
  assert.deepEqual(b,before);
  b.orders[0].phone="+12145550200";assert.throws(()=>make(b));
  assert.throws(()=>rehearseRecovery(batch(),"north",[{orderId:"test-abcd0001",email:"buyer@example.com"}]));
});

test("[#509 RD-02] C-15 M-17 T-39 T-50 Timed retries, STOP and email fallback never send",()=>{
  const r=make(),minute=60000;
  for(const [attempt,due] of [[0,2],[2,5],[5,10],[10,10]]){
    const msg=r.orderMessage(founder,ref,"pass",start+attempt*minute,"failed")!;
    assert.equal(msg.sending,false);assert.equal(msg.channel,"sms");assert.equal(msg.needsHelp,false);
    assert.equal(msg.nextAt,start+due*minute);
    if(due>attempt)assert.equal(r.orderMessage(founder,ref,"pass",msg.nextAt!-1,"failed"),undefined);
  }
  const fallback=r.orderMessage(founder,ref,"pass",start+10*minute,"failed")!;
  assert.equal(fallback.previewLogo,"/hellodrop.svg");
  assert.equal(fallback.to,email);assert.equal(fallback.channel,"email");assert.equal(fallback.needsHelp,true);
  assert.match(fallback.subject!,/pickup pass/);assert.doesNotMatch(fallback.subject!,/3011/);assert.match(fallback.body!,/Code 3011/);
  assert.equal(r.orderMessage(founder,ref,"pass",start+11*minute,"failed"),undefined);
  const stopped=make();stopped.stopTexts(founder,ref);
  assert.equal(stopped.orderMessage(founder,ref,"pass",start,"delivered")!.to,email);
  assert.equal(stopped.lookup(founder,ref,start)?.status,"Paid");
  const missing=stopped.orderMessage(founder,"abcd0002","pass",start,"delivered")!;
  assert.equal(missing.needsHelp,true);assert.equal(missing.body,undefined);
  for(const state of ["used","cancelled","pending","refund"] as const){
    const stale=make();stale.orderMessage(founder,ref,"pass",start,"failed");
    stale.observe(ref,state,start+1);
    assert.equal(stale.orderMessage(founder,ref,"pass",start+2*minute,"delivered"),undefined);
  }
});

test("[#509 RD-03] X-12 PX-2 T-34 T-74 Recovery stays neutral and caps an order across devices",()=>{
  const r=make();
  for(let n=0;n<20;n++)assert.equal(r.lost("device"+n,ref,email,start+n*60000),lostResponse);
  assert.equal(r.pending(founder)?.length,3);
  assert.equal(r.lost("fresh",ref,email,start+3600000),lostResponse);
  assert.equal(r.pending(founder)?.length,4);
});

test("[#509 RD-02] C-15 M-17 T-39 T-50 Ambiguous provider result never retries before exact reconciliation",()=>{
  const minute=60000,r=make();
  const first=r.orderMessage(founder,ref,"pass",start,"unknown")!;
  assert.equal(first.sending,false);assert.ok(first.statusCheck);assert.equal(first.nextAt,undefined);
  assert.equal(r.orderMessage(founder,ref,"pass",start+10*minute,"delivered"),undefined);
  assert.equal(r.reconcileOrderMessage(staff,ref,"pass",first.statusCheck!,start+minute,"not_accepted"),undefined);
  assert.equal(r.reconcileOrderMessage(founder,ref,"pass","wrong",start+minute,"not_accepted"),undefined);
  assert.deepEqual(r.reconcileOrderMessage(founder,ref,"pass",first.statusCheck!,start+minute,"unknown"),{state:"unknown",needsHelp:true,nextAt:undefined});
  assert.equal(r.orderMessage(founder,ref,"pass",start+2*minute,"failed"),undefined);
  assert.equal(r.reconcileOrderMessage(founder,ref,"pass",first.statusCheck!,start+2*minute,"accepted")?.state,"accepted");
  r.stopTexts(founder,ref);
  assert.equal(r.orderMessage(founder,ref,"pass",start+12*minute,"delivered"),undefined);
  assert.equal(r.reconcileOrderMessage(founder,ref,"pass",first.statusCheck!,start+13*minute,"not_accepted"),undefined);
});
test("[#509 RD-02] C-15 T-39 Confirmed never accepted resumes the retry schedule; STOP and stale states fail closed",()=>{
  const minute=60000,r=make();
  const first=r.orderMessage(founder,ref,"pass",start,"unknown")!;
  assert.equal(r.reconcileOrderMessage(founder,ref,"pass",first.statusCheck!,start+minute,"not_accepted")?.nextAt,start+2*minute);
  assert.equal(r.orderMessage(founder,ref,"pass",start+minute,"delivered"),undefined);
  const second=r.orderMessage(founder,ref,"pass",start+2*minute,"unknown")!;
  assert.notEqual(second.statusCheck,first.statusCheck);
  assert.equal(r.reconcileOrderMessage(founder,ref,"pass",first.statusCheck!,start+3*minute,"not_accepted"),undefined);
  r.stopTexts(founder,ref);
  assert.equal(r.orderMessage(founder,ref,"pass",start+5*minute,"delivered"),undefined);
  assert.equal(r.reconcileOrderMessage(founder,ref,"pass",second.statusCheck!,start+5*minute,"not_accepted")?.state,"not_accepted");
  const fallback=r.orderMessage(founder,ref,"pass",start+5*minute,"unknown")!;
  assert.equal(fallback.channel,"email");assert.match(fallback.body!,/Code 3011/);
  assert.equal(r.orderMessage(founder,ref,"pass",start+10*minute,"delivered"),undefined);
  assert.equal(r.reconcileOrderMessage(founder,ref,"pass",fallback.statusCheck!,start+11*minute,"accepted")?.state,"accepted");
  assert.equal(r.orderMessage(founder,ref,"pass",start+12*minute,"delivered"),undefined);
  for(const state of ["used","cancelled","pending","refund"] as const){
    const stale=make(),msg=stale.orderMessage(founder,ref,"pass",start,"unknown")!;
    stale.observe(ref,state,start+1);
    assert.equal(stale.reconcileOrderMessage(founder,ref,"pass",msg.statusCheck!,start+2,"not_accepted")?.state,"obsolete");
    assert.equal(stale.orderMessage(founder,ref,"pass",start+10*minute,"delivered"),undefined);
  }
});
test("[#509 RD-01] M-19 M-22 M-23 T-24 T-43 Short plain-character notice, no code in other events or lookup",()=>{
  const b=batch();b.practice!.name="Café – Tray";b.practice!.seller="Test Kitchen";
  const r=make(b),msg=r.orderMessage(founder,ref,"pass",start,"delivered")!;
  assert.match(msg.body!,/Cafe - Tray/);assert.match(msg.body!,/^[\x20-\x7e]+$/);
  assert.doesNotMatch(JSON.stringify(r.lookup(founder,ref,start)),/3011|QR1|saved-pass/);
  r.markCountIssue(founder,ref);
  assert.doesNotMatch(r.orderMessage(founder,ref,"change",start+1,"delivered")!.body!,/3011|saved-pass/);
});

test("[#509 RD-02] C-15 T-39 Ambiguous final text blocks fallback until never accepted is confirmed",()=>{
  const r=make(),minute=60000;
  for(const offset of [0,2,5])assert.equal(r.orderMessage(founder,ref,"pass",start+offset*minute,"failed")!.channel,"sms");
  const last=r.orderMessage(founder,ref,"pass",start+10*minute,"unknown")!;
  assert.equal(r.orderMessage(founder,ref,"pass",start+11*minute,"failed"),undefined);
  assert.equal(r.reconcileOrderMessage(founder,ref,"pass",last.statusCheck!,start+12*minute,"not_accepted")?.nextAt,start+12*minute);
  const fallback=r.orderMessage(founder,ref,"pass",start+12*minute,"delivered")!;
  assert.equal(fallback.channel,"email");assert.equal(fallback.to,email);
  assert.equal(r.orderMessage(founder,ref,"pass",start+13*minute,"delivered"),undefined);
});

test("[#511 RD-02] M-19 C-15 T-39 A dish plain text cannot carry goes by email once, unchanged, and alerts the founder",()=>{
  for(const name of ["½ Tray Biryani","Party Pack 🎉","తాలి"]){
    const b=batch();b.practice!.name=name;
    const r=make(b),sent=r.orderMessage(founder,ref,"pass",start,"delivered")!;
    assert.equal(sent.channel,"email");assert.equal(sent.to,email);assert.equal(sent.needsHelp,true);
    assert.ok(sent.body!.includes(name));assert.match(sent.body!,/Code 3011/);
    assert.equal(r.orderMessage(founder,ref,"pass",start+600000,"delivered"),undefined);
    const waiting=make(b),unsure=waiting.orderMessage(founder,ref,"pass",start,"unknown")!;
    assert.equal(waiting.orderMessage(founder,ref,"pass",start+600000,"delivered"),undefined);
    assert.equal(waiting.reconcileOrderMessage(founder,ref,"pass",unsure.statusCheck!,start+1,"accepted")?.state,"accepted");
    assert.equal(waiting.orderMessage(founder,ref,"pass",start+600000,"delivered"),undefined);
    const failed=make(b),emailFailure=failed.orderMessage(founder,ref,"pass",start,"failed")!;
    assert.equal(emailFailure.channel,"email");assert.equal(emailFailure.needsHelp,true);
    assert.equal(failed.orderMessage(founder,ref,"pass",start+600000,"delivered"),undefined);
    const noContact=failed.orderMessage(founder,"abcd0002","pass",start,"delivered")!;
    assert.equal(noContact.channel,"email");assert.equal(noContact.needsHelp,true);
    assert.equal(noContact.to,undefined);assert.equal(noContact.body,undefined);
  }
});

test("[#511 RD-03] X-7 X-10 X-19 X-21 X-22 T-33 One unfinished checkout is counted, never listed, and does not hide paid orders",()=>{
  const b=batch();
  b.orders[2]={...b.orders[2],paid:undefined,stripe:{session:"cs_test_fixture"}};
  const r=make(b),list=r.print(staff,start)!;
  assert.deepEqual(list.rows,[{code:"3011",units:1},{code:"3012",units:2}]);assert.equal(list.unconfirmed,1);
  const text=paperList(list);assert.match(text,/1 checkout was not confirmed as paid/);assert.doesNotMatch(text,/3013|cs_test/);
  assert.equal(r.reconcile(staff,list,"3013",start+1,end),"refused");
  assert.doesNotMatch(paperList(make().print(staff,start)!),/not confirmed/);
  b.orders[2].stripe!.failed=true;assert.equal(make(b).print(staff,start)!.unconfirmed,0);
});
