import {readFileSync} from "node:fs";
import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {differentOffer} from "../approved-offer-fixture";
import {migration} from "../connected-fixture";
import {studioRun} from "../../lib/pilot/studio-run";
import {run} from "../../lib/pilot/run";
import {nextDropCopy,nextDropWordingVersion} from "../../lib/pilot/next-drop";

for(const card of [false,true]){
  test("[#495 RD-02] C-7 M-5 M-7 T-73 T-74 Private DropList receipt failures cannot block checkout, card="+card,async()=>{
    const db=new PGlite();
    try{
      const {id,open}=await differentOffer(db,"2099-01-16",card);
      await open();
      const install=(name:string)=>db.exec("BEGIN;"+migration(name)+"\nCOMMIT;");
      if(!card)await install("009_studio_card.up");
      for(const step of ["010_archive","011_catalog","012_pass_versions","013_next_drop"])await install(step+".up");
      await install("013_next_drop.down");
      await install("013_next_drop.up");
      const source=studioRun(db,{id,revision:3,card});
      const now=Date.now();
      const hold=(buyer:string,phone:string,nextDrop?:unknown,nextDropVersion:string|null=nextDropWordingVersion)=>run(source.store(!card),
        {buyer,role:"customer",studioRun:true,rehearsal:true,stripe:card},
        {action:"hold",phone,nextDrop,nextDropVersion:nextDropVersion??undefined,version:id+":3",units:1},()=>now);
      for(const role of ["anon","authenticated","service_role","hd_studio_app","hd_run_app"]){
        await db.exec("RESET ROLE; SET ROLE "+role);
        await assert.rejects(db.query("select * from hd_studio.drop_list_intent"),/permission denied/);
      }
      assert.deepEqual(await hold("wrong","invalid",true),{error:"input"});
      const first=await hold("first","2025550101");
      assert.ok("own" in first&&first.own);
      await hold("first","2025550101",true); // retry cannot opt in retroactively
      await hold("spoof","2025550102",{wording:"forged",at:1});
      for(const [buyer,phone,version] of [["old","2025550103","2026-12-29-v3"],["missing","2025550104",null]] as const){
        const stale=await hold(buyer,phone,true,version);
        assert.ok("own" in stale&&stale.own);
      }
      const yes=await hold("yes","(214) 555-0123",true);
      assert.ok("own" in yes&&yes.own);
      assert.doesNotMatch(JSON.stringify(yes),/nextDrop|2145550123/);
      await hold("yes","2025550111",true);
      if(!card){
        await run(source.store(false),{role:"customer",buyer:"yes",studioRun:true,rehearsal:true},
          {action:"offer"},()=>now+300001);
        assert.equal((await source.store(false).load()).batch.orders.length,0);
      }
      await db.exec("RESET ROLE");
      const records=await db.query("select order_id,drop_id,revision,source,phone,accepted_at,wording_version,wording from hd_studio.drop_list_intent");
      assert.deepEqual(records.rows,[{order_id:yes.own.id,drop_id:id,revision:3,source:"checkout",phone:"+12145550123",
        accepted_at:new Date(now),wording_version:nextDropWordingVersion,wording:nextDropCopy}]);
      assert.equal(nextDropWordingVersion,"2026-12-29-v4");
      assert.match(nextDropCopy,/^Yes, text me about new Drops\nBy checking this box, I agree/);
      assert.match(nextDropCopy,/HelloDrop/);
      assert.match(nextDropCopy,/Msg & data rates may apply/);
      const report=async()=> (await db.query(readFileSync("scripts/alerts/check-receipts.sql","utf8"))).rows[0];
      assert.deepEqual(await report(),{receipts:1,unique_numbers:1,mismatch_count:0,mismatches:[]});
      assert.match(nextDropCopy,/recurring|automated/i);
      assert.match(nextDropCopy,/not a condition of purchase/i);
      assert.match(nextDropCopy,/Msg frequency varies/);
      assert.match(nextDropCopy,/STOP.*HELP/);
      assert.match(nextDropCopy,/Terms and Privacy Policy/);
      // Force an actual receipt write failure on a new, ticked hold.
      await db.exec("ALTER TABLE hd_studio.drop_list_intent ADD CONSTRAINT fail_write CHECK (false) NOT VALID; SET ROLE hd_run_app");
      const blocked=await hold("broken-list","2025550112",true);
      assert.ok("own" in blocked&&blocked.own);
      const order=(await source.store(false).load()).batch.orders.find(o=>o.id===blocked.own!.id);
      assert.equal(order?.nextDrop?.version,nextDropWordingVersion);
      await db.exec("RESET ROLE; ALTER TABLE hd_studio.drop_list_intent DROP CONSTRAINT fail_write");
      assert.equal((await db.query("select id from hd_studio.drop_list_intent")).rows.length,1);
      for(const origin of ["homepage","sold_out","alerts"]){
        await db.query("insert into hd_studio.drop_list_intent(source,phone,accepted_at,wording_version,wording) values ($1,$2,now(),$3,$4)",
          [origin,"+12025550113",nextDropWordingVersion,nextDropCopy]);
      }
      assert.equal((await db.query("select id from hd_studio.drop_list_intent where order_id is null")).rows.length,3);
      // Three surfaces share a number. Keep each receipt, count it once,
      // and find the failed write without returning a phone or buyer ID.
      const mismatch={drop_id:id,revision:3,order_id:blocked.own.id};
      assert.deepEqual(await report(),{receipts:4,unique_numbers:2,mismatch_count:1,mismatches:[mismatch]});
      await assert.rejects(install("013_next_drop.down"),/Preserve DropList/);
      await db.exec("ROLLBACK");
    }finally{await db.close();}
  });
}
