import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {differentOffer} from "../approved-offer-fixture";
import {localTime} from "../../lib/drops/setup";
import {studioRun} from "../../lib/pilot/studio-run";

test("[#549 RD-01] [#549 RD-02] Private practice scheduled discovery and direct link use the same approved opening",async()=>{
 const db=new PGlite();
 try{
  const {id,draft,open}=await differentOffer(db,"2099-01-16",false,{opens:"2099-01-16T10:00"});
  await open();
  await db.exec("SET ROLE hd_run_app");
  const source=studioRun(db,{id,revision:3});
  const opens=localTime(draft.opens)!;
  assert.equal(await source.card(false,opens-60000,true),undefined);
  assert.equal(await source.card(true,opens-60000,true),undefined);
  for(const direct of [false,true]){
   const view=await source.card(direct,opens-60000,true,false,true);
   assert.ok(view?.studioSeller);
   assert.deepEqual(view.run.openingWindow,{asOf:opens-60000,opensAt:opens});
   assert.equal(view.run.price_cents,2700);
   assert.equal(view.run.initialAvailability,"closed");
   const live=await source.card(direct,opens,true,false,true);
   assert.ok(live?.studioSeller);
   assert.equal(live.run.openingWindow,undefined);
   assert.equal(live.run.initialAvailability,"open");
  }
 }finally{await db.close();}
});
