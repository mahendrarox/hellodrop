import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {differentOffer} from "../approved-offer-fixture";
import {migration,scope} from "../connected-fixture";
import {studioRun} from "../../lib/pilot/studio-run";
import {run} from "../../lib/pilot/run";
import {calculateDrop,quote} from "../../lib/money/calculator";
import {settlementTerms} from "../../lib/drops/money-preview";
import {nextDropWordingVersion} from "../../lib/pilot/next-drop";

for(const [mode,food,tax,total,restaurant] of [
  ["added",300000,24750,324750,255000],
  ["included",277136,22864,300000,235566]
] as const){
  test("[#530 RD-01] [#530 RD-03] R-1 C-24 R-14 T-5 T-31 T-73 four $750 units with tax "+mode,async()=>{
    const db=new PGlite();
    try{
      const {id,open,draft}=await differentOffer(db,"2099-01-16",false,{
        price:"750",limit:"4",stock:"300",mode,commission:"15",feeMode:"none"
      });
      const install=(name:string)=>db.exec("BEGIN;"+migration(name)+"\nCOMMIT;");
      for(const name of ["009_studio_card","010_archive","011_catalog","012_pass_versions","013_next_drop",
        "014_alerts","015_customer_cancel","016_test_sources","017_offer_limits"])await install(name+".up");
      const review=()=>db.query("SELECT hd_studio.review_terms($1,3)",[id]);
      await review();
      await install("017_offer_limits.down");
      await assert.rejects(review(),/Invalid offer/);
      await install("017_offer_limits.up");
      // Bypass form validation to prove the database enforces both bounds itself.
      for(const patch of [{price:"4"},{price:"751"},{stock:"4"},{stock:"301"}]){
        await db.exec("BEGIN");
        try{
          await db.query("SELECT hd_studio.save_checked_offer($1,$2,3,$3::jsonb)",[scope,id,JSON.stringify({...draft,...patch})]);
          await assert.rejects(db.query("SELECT hd_studio.review_terms($1,4)",[id]),/Invalid offer/);
        }finally{await db.exec("ROLLBACK");}
      }
      await open();
      const version=id+":3",buyer="a".repeat(64);
      const actor={role:"customer" as const,buyer,studioRun:true,rehearsal:true,customerCancellation:true};
      const source=studioRun(db,{id,revision:3});
      const terms=settlementTerms(draft);
      assert.deepEqual(quote(terms.price,4,terms.tax),{food,tax,total});
      const sale=calculateDrop(terms,[{id:"test",units:4,outcome:"pickedUp"}]);
      assert.deepEqual([sale.payments,sale.tax,sale.restaurant,sale.difference],[total,tax,restaurant,0]);
      const reversal=calculateDrop(terms,[{id:"test",units:4,outcome:"restaurantRefund"}]);
      assert.deepEqual([reversal.refunds,reversal.tax,reversal.restaurant,reversal.difference],[total,0,0,0]);
      await db.exec("SET ROLE hd_run_app");
      const held=await run(source.store(true),actor,{action:"hold",phone:"9725550199",version,units:4,
        nextDrop:true,nextDropVersion:nextDropWordingVersion});
      assert.ok("own" in held&&held.own);
      const order=held.own.id;
      const paid=await run(source.store(true),actor,{action:"complete",version,id:order});
      assert.ok("receipt" in paid&&paid.receipt&&"total" in paid.receipt&&paid.receipt.total===total);
      const result=await run(source.store(false,{buyer,id:order}),actor,{action:"customer-cancel",version,id:order});
      assert.ok("customerCancellation" in result&&result.customerCancellation);
      assert.deepEqual([result.customerCancellation.total,result.customerCancellation.tax],[total,tax]);
      const refreshed=await run(source.store(false),actor,{action:"offer"});
      assert.ok("free" in refreshed&&refreshed.free===300);
      await db.exec("RESET ROLE");
      assert.equal((await db.query("SELECT 1 FROM hd_studio.drop_list_intent WHERE order_id=$1",[order])).rows.length,1);
      await assert.rejects(install("017_offer_limits.down"),/Keep 017/);
      await db.exec("ROLLBACK");
    }finally{await db.close();}
  });
}
