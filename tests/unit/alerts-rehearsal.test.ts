import assert from "node:assert/strict";
import {test} from "node:test";
import {rehearseAlerts} from "../../scripts/alerts/rehearsal";
import {nextDropCopy, nextDropWordingVersion} from "../../lib/pilot/next-drop";

const input = {phone:"(214) 555-0123",consent:true,version:nextDropWordingVersion};
const context = {source:"alerts",requestId:"a",at:100,area:"Prosper"} as const;
const run = {id:"one",area:"Prosper",restaurant:"north",open:true};

test("[#499 RD-01] M-5 M-7 M-12 DL-8 T-73 Only explicit current test requests create pending receipts",()=>{
  const fixture = rehearseAlerts();
  for (const consent of [false,"true",undefined,1,{}])
    assert.equal(fixture.request(context,{...input,consent}),"ignored");
  assert.equal(fixture.request(context,{...input,version:"2026-12-29-v3"}),"ignored");
  for (const phone of ["972-555-0100","214-444-0100","214-555-0200",null])
    assert.throws(()=>fixture.request(context,{...input,phone}));
  assert.equal(fixture.evidence("a"),null);
  const forged={...input,source:"checkout",area:"Frisco",confirmed:true,wording:"other",at:1};
  assert.equal(fixture.request(context,forged),"pending");
  assert.deepEqual(fixture.evidence("a"),{at:100,source:"alerts",scopes:["area:Prosper"],
    wording:nextDropCopy,version:nextDropWordingVersion});
  assert.equal(fixture.request({...context,at:101},input),"duplicate");
  assert.throws(()=>fixture.request({...context,area:"Frisco"},input),/mismatch/);
  assert.equal(fixture.verifiedReply("2145550111","a",101),false);
  assert.equal(fixture.verifiedReply(input.phone,"a",100+7*86400000),false);
  assert.deepEqual(fixture.previewOpening(run),{receipts:1,uniqueNumbers:1,newlyMatched:0});
});

test("[#499 RD-02] M-4 DL-10 DL-11 DL-14 T-74 One simulated match across four sources and none after STOP",()=>{
  const f=rehearseAlerts();
  f.request(context,input);
  f.request({...context,source:"homepage",requestId:"b"},{...input,phone:"+12145550123"});
  f.request({source:"sold_out",requestId:"c",restaurant:"north",at:100},input);
  f.request({...context,source:"checkout",requestId:"d",restaurant:"north",dropVersion:"tray:3"},input);
  assert.deepEqual(f.evidence("d")?.scopes,["area:Prosper","restaurant:north"]);
  assert.equal(f.previewOpening(run).newlyMatched,0);
  assert.equal(f.verifiedReply(input.phone,"c",110),true);
  assert.equal(f.verifiedReply(input.phone,"c",111),false);
  assert.equal(f.previewOpening({...run,restaurant:"south"}).newlyMatched,0);
  for(const id of ["a","b","d"]) assert.equal(f.verifiedReply(input.phone,id,112),true);
  assert.equal(f.previewOpening({...run,open:false}).newlyMatched,0);
  assert.deepEqual(f.previewOpening(run),{receipts:4,uniqueNumbers:1,newlyMatched:1});
  assert.equal(f.previewOpening(run).newlyMatched,0);
  f.stop("2145550123");
  assert.equal(f.request({...context,requestId:"a"},input),"duplicate");
  assert.deepEqual(f.previewOpening({...run,id:"two"}),{receipts:4,uniqueNumbers:1,newlyMatched:0});
  assert.equal(f.request({...context,requestId:"e"},input),"pending");
  assert.equal(f.verifiedReply(input.phone,"a",125),false);
  assert.equal(f.verifiedReply(input.phone,"e",126),true);
  assert.equal(f.previewOpening({...run,id:"three",area:"Prosper"}).newlyMatched,1);
});

test("[#499 RD-02] M-7 DL-10 T-74 Only an exact checkout receipt can cover a checked order",()=>{
  const f=rehearseAlerts();
  const checkout={...context,source:"checkout",restaurant:"north",dropVersion:"tray:3"} as const;
  const order={id:"a",phone:"+12145550123",dropVersion:"tray:3",
    nextDrop:{version:nextDropWordingVersion,wording:nextDropCopy,at:100}};
  const unchecked={...order,id:"unchecked",nextDrop:undefined};
  const missing={orderId:"a",dropVersion:"tray:3"};
  assert.deepEqual(f.auditCheckout([order,unchecked]).mismatches,[missing]);
  f.request(checkout,input);
  assert.throws(()=>f.request({...checkout,dropVersion:"tray:4"},input),/mismatch/);
  f.request({...context,requestId:"other"},input);
  f.stop(input.phone);
  assert.deepEqual(f.auditCheckout([order,unchecked]),{receipts:2,uniqueNumbers:1,mismatches:[]});
  assert.deepEqual(f.auditCheckout([{...order,id:"other"}]).mismatches,[{...missing,orderId:"other"}]);
  for(const change of [{phone:"2025550199"},{dropVersion:"tray:4"},
    ...[{at:99},{version:"stale"},{wording:"other"}].map(v=>({nextDrop:{...order.nextDrop,...v}}))]){
    const result=f.auditCheckout([{...order,...change}]);
    assert.equal(result.mismatches.length,1);
    assert.doesNotMatch(JSON.stringify(result),/555|wording|phone|buyer/);
  }
  assert.deepEqual(f.auditCheckout([]),{receipts:2,uniqueNumbers:1,mismatches:[]});
});

test("[#499 RD-01] M-5 M-12 T-73 Reject stale, unchecked or ambiguous standalone fields",()=>{
  const f=rehearseAlerts(),form=new FormData();
  form.set("phone",input.phone);
  form.set("nextDropVersion",input.version);
  assert.equal(f.submit(context,form),"ignored");
  form.set("nextDrop","false");
  assert.equal(f.submit(context,form),"ignored");
  form.set("nextDrop","on");
  form.set("nextDropVersion","old");
  assert.equal(f.submit(context,form),"ignored");
  form.set("nextDropVersion",input.version);
  for(const key of ["nextDrop","phone","nextDropVersion"]){
    const original=String(form.get(key));
    form.append(key,original);
    assert.equal(f.submit(context,form),"ignored");
    form.set(key,original);
  }
  assert.equal(f.evidence("a"),null);
  form.set("source","checkout");
  form.set("area","other");
  assert.equal(f.submit(context,form),"pending");
  assert.equal(f.submit(context,form),"duplicate");
  assert.deepEqual(f.evidence("a"),{source:"alerts",scopes:["area:Prosper"],at:100,
    wording:nextDropCopy,version:nextDropWordingVersion});
});

test("[#499 RD-01] M-12 T-73 All four forms use one wording and checkout remains optional",async()=>{
  const {createElement}=await import("react");
  const {renderToStaticMarkup}=await import("react-dom/server");
  const {AlertsConsent}=await import("../../app/p1a-preview/alerts-consent");
  for(const source of ["checkout","sold_out","homepage","alerts"] as const){
    const html=renderToStaticMarkup(createElement(AlertsConsent,{source,disabled:false}));
    const box=html.match(/<input [^>]*type="checkbox"[^>]*>/)?.[0];
    assert.ok(box);
    assert.doesNotMatch(box,/checked=/);
    assert.equal(box.includes("required="),source!=="checkout");
    assert.ok(html.includes('value="'+nextDropWordingVersion+'"'));
    const text=html.replace(/<[^>]+>/g,"").replaceAll("&amp;","&");
    assert.equal(text,nextDropCopy.replace("\n",""));
    assert.match(html,/href="\/terms".*href="\/privacy"/);
  }
});
