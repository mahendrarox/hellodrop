import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {differentOffer} from "../approved-offer-fixture";
import {migration} from "../connected-fixture";
import {studioRun} from "../../lib/pilot/studio-run";
import {run} from "../../lib/pilot/run";

for(const card of [false,true]){
  test("[#495 RD-02] C-7 M-5 M-7 T-73 T-74 No-send intent is private, atomic and independent of payment, card="+card,async()=>{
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
      const hold=(buyer:string,phone:string,nextDrop?:unknown)=>run(source.store(!card),
        {buyer,role:"customer",studioRun:true,rehearsal:true,stripe:card},
        {action:"hold",phone,nextDrop,version:id+":3",units:1},()=>now);
      for(const role of ["anon","authenticated","service_role","hd_studio_app","hd_run_app"]){
        await db.exec("RESET ROLE; SET ROLE "+role);
        await assert.rejects(db.query("select * from hd_studio.next_drop_intent"),/permission denied/);
      }
      assert.deepEqual(await hold("wrong","invalid",true),{error:"input"});
      const first=await hold("first","2025550101");
      assert.ok("own" in first&&first.own);
      await hold("first","2025550101",true); // retry cannot opt in retroactively
      await hold("spoof","2025550102",{wording:"forged",at:1});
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
      const records=await db.query("select order_id,drop_id,revision,phone,accepted_at,wording from hd_studio.next_drop_intent");
      assert.deepEqual(records.rows,[{order_id:yes.own.id,drop_id:id,revision:3,phone:"+12145550123",
        accepted_at:new Date(now),wording:"Text me when the next Drop opens."}]);
      await assert.rejects(install("013_next_drop.down"),/Preserve next Drop/);
      await db.exec("ROLLBACK");
    }finally{await db.close();}
  });
}
