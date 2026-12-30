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
  assert.ok(failure.needsHelp);assert.equal(failure.to,email);assert.match(failure.body,/Sample Street/);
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
  assert.equal(pass.channel,"sms");assert.equal(pass.sending,false);
  assert.equal(pass.to,b.orders[0].phone);
  assert.match(pass.body!,/HelloDrop test.*Tray.*Test Kitchen.*Pickup.*CT.*preview\.invalid\/saved-pass#/);
  assert.doesNotMatch(pass.body!,/DropList|Reply YES|show code|QR1\b|pickup code/i);
  assert.equal(r.orderMessage(founder,ref,"pass",start+1,"delivered"),undefined);
  r.markCountIssue(founder,ref);
  assert.match(r.orderMessage(founder,ref,"change",start+1,"delivered")!.body!,/count issue/);
  r.observe(ref,"cancelled",start+2);
  const cancelled=r.orderMessage(founder,ref,"cancelled",start+2,"delivered")!;
  assert.match(cancelled.body!,/cancelled/);assert.doesNotMatch(cancelled.body!,/saved-pass|refund is confirmed/i);
  r.observe(ref,"pending",start+3);
  assert.equal(r.orderMessage(founder,ref,"refund",start+3,"delivered"),undefined);
  r.observe(ref,"refund",start+4);
  assert.match(r.orderMessage(founder,ref,"refund",start+4,"delivered")!.body!,/refund is confirmed/);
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
  assert.equal(fallback.to,email);assert.equal(fallback.channel,"email");assert.equal(fallback.needsHelp,true);
  assert.match(fallback.subject!,/pickup pass/);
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
