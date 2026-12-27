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
  for(const occasion of ["","   ","New Year's Eve · Dinner for 4","Thu · Serves four","Game 7 · Feeds 4","One Night Only","Gluten-free family dinner","Save the Date",
    "Sun-dried tomato night","Mon Cheri","Game 3-2 · Feeds 4","Best of 2026 · Feeds 4","May 2–4 · Dinner for 4","4 people · Game 3-2",
    "Dairy-free dinner","Sunny family picnic","Early dinner","Happy birthday","Salem family party","Bird watching","Freeport reunion",
    "Family Game Night","Game Day · Feeds 4","a".repeat(32)])
    assert.ok(isDraft({...draft,occasion}),occasion);
  for(const occasion of [null,undefined,2,"a".repeat(33),"Game\nDay","Dinner!","GAME DAY","Dinner $4","USD 4","4 dollars",
    "Fri Night","Thursday & Friday","Christmas Eve","Game Day · Feeds 8","Party of two","Dinner for 4–6","8 guests","Dinner for eight","Feeds: 8","8-person meal","Just 4","USD4","Feeds up to 8","For about 6","Four to six people","Dinner for four to six","For 4+","6+ guests","Free dinner","Feeds – 6","Fri\u200bday","Dinner⁉",
    "Game Day 25% off","Save 10","15 percent off","Buy-one-get-one","Two for one","Dinner deal","Dinner BOGO","2-for-1","Half-price","Half off","Buy two get one","Buy 3 get 2","Kids eat free","Free dessert",
    "Free samosas","Coupon night","Special offer","BOGO fries","Promo code","10 off","Save up to 5",
    "Flash Sale","Summer Sale","Clearance","Cheap eats","Bargain","Reduced","Markdown","Early bird","Early-bird supper",
    "Happy Hour","Freebie","On the house","No charge","Fri · Brunch","Fri-Thu","Fri-Sat","Table of six","Fri.","Sat dinner","Mon, 5 PM",
    "Dinner for 4 to 6","2-4 guests","Four to six people","2 to four people","For 4/6","Feeds four + six"])
    assert.equal(isDraft({...draft,occasion}),false,String(occasion));
  // Descriptive copy and pickup times must survive promotional wording checks.
  for(const occasion of ["Egg-free brunch","Soy free dinner","Fat-free meal","Lactose‑free lunch",
    "Peanut-free picnic","Shellfish-free dinner","Sesame-free meal",
    "Just two of us","Only one night","From 6 PM","Starting at 6:30 pm","Save the Date","Thu. dinner",
    "Dinner for 4","Game 7 · Dinner for 4","Game 3-2 · Feeds 4","4 people · July 4th",
    "Holiday gathering","Family reunion","Dinner for four people"])
    assert.ok(isDraft({...draft,occasion}),occasion);
  for(const occasion of ["Discounted dinner","Offering a discount","Offered tonight","Savers night",
    "Slashed prices","Prices slashed","Price slash","Reduced prices","Price reductions","Savings today",
    "Three for two","3-for-2","Three for 2","4 for 10","2for1","Two for one","3 for $9",
    "Starting at 12","Starts at 10","From 15","From ten","Priced from 5","Only five",
    "Weds night","Weds.","Weds · Dinner","Weds-Thu","Weds family meal","Free eggs","Egg-free sale","Soy-free · Free pie","Price:20","Just 9",
    "Feeds four hundred","Dinner for four hundred","Four hundred guests","Twenty-four people"])
    assert.equal(isDraft({...draft,occasion}),false,occasion);
  assert.ok(isDraft({...draft,date:"2026-12-30",occasion:"Weds dinner"}));
  assert.ok(!isDraft({...draft,feeds:"20",occasion:"Twenty-four guests"}));
  assert.ok(!isDraft({...draft,feeds:"4",occasion:"Twenty-four guests"}));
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
    const state={orders:[{id:crypto.randomUUID(),paid:123,units:1,pickupCode:"4321",code:crypto.randomUUID()}]};
    await db.query("UPDATE hd_studio.test_run SET state=$1 WHERE drop_id=$2",[JSON.stringify(state),id]);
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
    const changed={...terms,video,occasion:"Game Day · Feeds 4"};
    const save=(draft:typeof terms)=>db.query("SELECT hd_studio.save_draft($1,$2,2,$3)",[scope,id,JSON.stringify(draft)]);
    // Compare two branches off identical v2 terms. Roll the rejected edit
    // back because the database merges changes into the previous revision.
    await db.exec("BEGIN");
    await save(changed);
    const proposed=await db.query("SELECT terms FROM hd_studio.drop_version WHERE drop_id=$1 AND revision=3",[id]);
    assert.deepEqual(proposed.rows,[{terms:changed}]);
    assert.equal((await source.read()).is_current,false);
    await assert.rejects(approve(db,id,{version:3}),/Approval mismatch or pending hold/);
    await db.exec("ROLLBACK");
    assert.deepEqual(await snapshot(),before);
    await save({...terms,video});
    await approve(db,id,{version:3});
    const active=await studioRun(db,{id,revision:3}).read();
    assert.deepEqual(active.state,state);
    assert.deepEqual(active.terms,{...terms,video});
    const archived=await db.query(`SELECT h.terms_digest,h.founder,h.approved_at,c.actor,v.terms
      FROM hd_studio.test_run_history h JOIN hd_studio.drop_version v USING(drop_id,revision)
      JOIN hd_studio.restaurant_confirmation c USING(drop_id,revision) WHERE h.drop_id=$1 AND h.revision=2`,[id]);
    const {terms_digest,founder,approved_at,actor}=before[0] as Record<string,unknown>;
    assert.deepEqual(archived.rows,[{terms_digest,founder,approved_at,actor,terms}]);
  }finally{await db.close();}
});
