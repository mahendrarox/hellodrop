import assert from "node:assert/strict";
import {test} from "node:test";
import {PNG} from "pngjs";
import jsQR from "jsqr";
import {disposableCheckout} from "../../scripts/direct-checkout/database";
import {commerce} from "../../scripts/direct-checkout/commerce";
import {assertStripeKeyMode} from "../../lib/env/guards";
import {transport} from "./stripe-transport";
const env={HELLODROP_ENV:"staging",LIVE_PAYMENTS:"on",CLAIMS_PAUSED:"off",STRIPE_SECRET_KEY:"sk_test_fixture",NODE_ENV:"test" as const};

if(process.env.GITHUB_ACTIONS==="true"||process.env.INVENTORY_NATIVE_TEST==="1"){
  test("[#391 RD-01] [#391 RD-02] [#391 RD-03] C-6 C-11 C-13 X-1 T-20 T-21 T-26 T-42 expire, retry and issue one private QR from provider evidence",async t=>{
    const db=await disposableCheckout(true,true);
    t.after(()=>db.close());
    const mock=transport(),origin="https://test.invalid",end=Date.now()+3000000;
    const service=commerce(db,env,origin,end,mock.fetcher);
    const a="a".repeat(64),b="b".repeat(64),order={units:4,phone:"+12025550100"};
    const first=await service.pay(a,order);
    assert.equal((await service.read(a))?.free,5);
    assert.equal(await service.pay(a),first);
    await assert.rejects(service.pay(b,order),{code:"wait"});
    assert.equal((await service.read(b))?.own,null);
    await db.fixtureSql("update hd_inventory.claims set created_at=now()-interval '301 seconds',hold_expires_at=now()-interval '1 second'");
    mock.config.offline=true;
    await service.sweep();
    assert.equal((await service.read(b))?.free,5);
    mock.config.offline=false;
    mock.config.ignoreExpiry=true;
    await service.sweep();
    assert.equal((await service.read(b))?.free,5);
    mock.config.ignoreExpiry=false;
    await service.sweep();
    assert.equal((await service.read(b))?.free,9);
    mock.config.loseResponse=true;
    await assert.rejects(service.pay(a,order));
    mock.config.loseResponse=false;
    await db.fixtureSql("update hd_inventory.claims set created_at=now()-interval '25 seconds' where state='held'");
    await service.sweep();
    assert.notEqual(await service.pay(a),first);
    assert.equal(mock.sessions.size,2);
    assert.equal((await service.read(a))?.receipt,undefined);
    mock.paid();
    await service.sweep();
    await service.sweep();
    const receipt=(await service.read(a))?.receipt;
    assert.ok(receipt);
    assert.equal(receipt.units,4);
    const png=PNG.sync.read(Buffer.from(receipt.qr.split(",")[1],"base64"));
    const url=jsQR(new Uint8ClampedArray(png.data),png.width,png.height)?.data;
    assert.match(url!,/^https:\/\/test\.invalid\/pass\/[0-9a-f]{64}$/);
    const pass=await service.lookup(url!.split("/").pop()!);
    assert.equal(pass?.code,receipt.code);
    assert.equal(await service.lookup("0".repeat(64)),null);
    assert.equal((await service.read(b))?.receipt,undefined);
    assert.equal((await service.read(b))?.free,5);
    assert.equal(await db.fixtureSql("select count(*) from hd_inventory.private_passes"),"1");
    await assert.rejects(service.pay(a,order));
  });
}

test("[#391 RD-01] C-6 T-26 restricted sandbox key is staging-only and cannot enable ordinary deployments",()=>{
  const isolated={...env,STRIPE_SECRET_KEY:"rkcs_test_"+"fixture",HELLODROP_FEED_HOLD:"stripe-test",
    HELLODROP_ALLOW_SMS:"false",NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1"};
  assert.equal(assertStripeKeyMode(isolated),"staging");
  for(const overrides of [{HELLODROP_ENV:"production"},{VERCEL:"1"},{HELLODROP_FEED_HOLD:""},
    {NEXT_PUBLIC_SUPABASE_URL:"https://example.invalid"},{HELLODROP_ALLOW_SMS:"true"},{STRIPE_SECRET_KEY:"rkcs_live_fixture"}])
    assert.throws(()=>assertStripeKeyMode({...isolated,...overrides}));
});
