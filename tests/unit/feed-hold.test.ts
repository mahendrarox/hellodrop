import {test} from "node:test";
import assert from "node:assert/strict";
import {disposableCheckout} from "../../scripts/direct-checkout/database";
import {fixturePhone} from "../../lib/commerce/direct-checkout";

test("[#389 RD-02] C-4 C-26 T-26 only the fictional phone range can reach checkout",()=>{
  assert.equal(fixturePhone("(202) 555-0100"),"+12025550100");
  assert.equal(fixturePhone("2025550200"),undefined);
  assert.equal(fixturePhone("2145550100"),undefined);
});

if(process.env.GITHUB_ACTIONS==="true"||process.env.INVENTORY_NATIVE_TEST==="1"){
  test("[#389 RD-03] C-8 D-19 T-20 two visitors race for the final Saffron Table tray",async t=>{
    const db=await disposableCheckout(true);
    t.after(()=>db.close());
    const hold=(id:string,units:number)=>db.store.reserve(id.repeat(64),"+1202555010"+id,units,id.repeat(32));
    const first=await db.store.read("1".repeat(64));
    assert.equal(first?.seller,"Saffron Table");
    assert.equal(first?.free,9);
    assert.equal(first?.cents,3200);
    await hold("1",4);
    await hold("1",4);
    await hold("2",4);
    assert.equal((await db.store.read("3".repeat(64)))?.free,1);
    const results=await Promise.allSettled([hold("3",1),hold("4",1)]);
    assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
    assert.equal(results.find(r=>r.status==="rejected")?.reason.code,"capacity");
    const fresh=await db.store.read("5".repeat(64));
    assert.equal(fresh?.free,0);
    assert.equal(fresh?.own,null);
    assert.equal(fresh?.soldOut,false);
    await db.fixtureSql("update hd_inventory.checkout_control set paused=true");
    assert.equal(await db.store.read("1".repeat(64)),null);
  });
}
