import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {isDraft,issues,empty} from "../../lib/drops/setup";
import {dropTitle,newDropText} from "../../lib/drops/occasion";
import {previewSlide} from "../../lib/drops/preview-slide";
import {studioRun} from "../../lib/pilot/studio-run";
import {seed,approve,scope} from "../connected-fixture";

test("[#451 RD-01] R-25 T-73 strict optional copy, Central date and headcount",()=>{
  const draft={...empty,feeds:"4",date:"2026-12-31"};
  for(const occasion of ["","   ","New Year's Eve · Dinner for 4","Thu · Serves four","Game 7 · Feeds 4","One Night Only","Game Day · Feeds 4","a".repeat(32)])
    assert.ok(isDraft({...draft,occasion}),occasion);
  for(const occasion of [null,undefined,2,"a".repeat(33),"Game\nDay","Dinner!","GAME DAY","Dinner $4","USD 4","4 dollars",
    "Fri Night","Thursday & Friday","Christmas Eve","Game Day · Feeds 8","Party of two","Dinner for 4–6","8 guests","Dinner for eight","Feeds: 8","8-person meal","Just 4","USD4","Feeds up to 8","For about 6","Four to six people","Dinner for four to six","For 4+","6+ guests","Free dinner","Feeds – 6","Fri\u200bday","Dinner⁉",
    "Game Day 25% off","Save 10","15 percent off","Buy-one-get-one","Two for one","Dinner deal","Dinner BOGO","2-for-1","Half-price"])
    assert.equal(isDraft({...draft,occasion}),false,String(occasion));
  assert.ok(isDraft(draft));
  assert.ok(!isDraft({...draft,occasion:"",extra:true}));
  const {name,...missing}=draft;
  assert.ok(!isDraft({...missing,occasion:""}));
  assert.ok(isDraft({...draft,date:"2027-01-01",occasion:"Friday Night In"}));
  assert.ok(!isDraft({...draft,date:"2027-01-01",occasion:"New Year’s Eve"}));
});

test("[#451 RD-02] D-54 T-5 link preview and text keep the dish, URL and opt-out",()=>{
  const name="Biryani Test Tray",url="https://example.invalid/drop",occasion="Game Day · Feeds 4";
  assert.equal(dropTitle({name,occasion}),occasion+" · "+name);
  assert.equal(newDropText(name,occasion,url),"HelloDrop: "+occasion+" · "+name+" is live. "+url+" Reply STOP to opt out");
  for(const line of [undefined,"","  "]){
    assert.equal(dropTitle({name,occasion:line}),name);
    assert.equal(newDropText(name,line,url),"HelloDrop: "+name+" is live. "+url+" Reply STOP to opt out");
  }
});

test("[#451 RD-01] [#451 RD-02] R-20 R-25 D-54 T-73 historical approval and digest survive reads and occasion edits",async()=>{
  const db=new PGlite();
  try{
    const id=await seed(db);
    await approve(db,id);
    const snapshot=async()=>(await db.query("SELECT r.*,v.terms,c.actor FROM hd_studio.test_run r JOIN hd_studio.drop_version v USING(drop_id,revision) JOIN hd_studio.restaurant_confirmation c USING(drop_id,revision)")).rows;
    const before=await snapshot();
    const source=studioRun(db,{id,revision:2});
    const {terms}=await source.read();
    assert.ok(!Object.hasOwn(terms,"occasion")&&isDraft(terms));
    assert.ok(!issues(terms,0).some(Boolean));
    assert.equal(previewSlide({id,revision:2,draft:terms}).drops[0].run.occasion,undefined);
    assert.deepEqual(await snapshot(),before);
    const video=crypto.randomUUID();
    await db.query("INSERT INTO hd_studio.media VALUES ($1,'video/mp4',$2)",[video,Buffer.from("fixture")]);
    await db.query("SELECT hd_studio.save_draft($1,$2,2,$3)",[scope,id,JSON.stringify({video,occasion:"Game Day · Feeds 4"})]);
    await assert.rejects(approve(db,id,{version:3}),/Approval mismatch/);
    assert.equal((await source.read()).is_current,false);
    assert.deepEqual(await snapshot(),before);
  }finally{await db.close();}
});
