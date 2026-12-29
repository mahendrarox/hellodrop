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
  f.request({...context,source:"checkout",requestId:"d",restaurant:"north"},input);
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
  assert.equal(f.request({...context,requestId:"e"},input),"stopped");
  assert.deepEqual(f.previewOpening({...run,id:"two"}),{receipts:4,uniqueNumbers:1,newlyMatched:0});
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
