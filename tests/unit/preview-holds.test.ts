import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { previewConfig, previewRequest, queryOffer } from "../../lib/commerce/preview-holds";
import { previewCluster } from "./preview-cluster";

const host = "hellodrop-staging-synthetic-dealspros-projects.vercel.app";
const config = {
  HELLODROP_ENV:"staging", LIVE_PAYMENTS:"off", CLAIMS_PAUSED:"off", HELLODROP_ALLOW_SMS:"false",
  VERCEL:"1", VERCEL_ENV:"preview", VERCEL_URL:host, HELLODROP_SHARED_HOLDS:"on",
  HELLODROP_STAGING_SUPABASE_REF:"syntheticstage", HELLODROP_PRODUCTION_SUPABASE_REF:"syntheticprod",
  NEXT_PUBLIC_SUPABASE_URL:"https://syntheticstage.supabase.co",
  HELLODROP_PREVIEW_POOLER:"aws-0-us-west-2.pooler.supabase.com",
  HELLODROP_PREVIEW_DB_PASSWORD:randomBytes(32).toString("hex"),
  HELLODROP_PREVIEW_SIGNING_KEY:randomBytes(32).toString("hex")
};
test("[#387 RD-02] N-10 C-26 T-26 block production, mixed projects, forged origin or identity", async ()=>{
  for (const patch of [{HELLODROP_ENV:"production"},{VERCEL_ENV:"production"},{HELLODROP_SHARED_HOLDS:""},
    {LIVE_PAYMENTS:"on"},{CLAIMS_PAUSED:"on"},{HELLODROP_ALLOW_SMS:"true"},
    {HELLODROP_PREVIEW_SOCKET:"/tmp/hd-preview-123456"},{HELLODROP_PREVIEW_DB_PASSWORD:""},
    {HELLODROP_PRODUCTION_SUPABASE_REF:"syntheticstage"},{HELLODROP_STAGING_SUPABASE_REF:"wrongproject"},
    {HELLODROP_PREVIEW_SIGNING_KEY:""},{HELLODROP_PREVIEW_POOLER:"other.invalid"}])
    assert.equal(previewConfig({...config,...patch}),null);
  const preview = previewConfig(config)!;
  assert.equal(preview.db.user,"hd_preview_buyer.syntheticstage");
  assert.deepEqual(preview.db.ssl,{rejectUnauthorized:true});
  const url="https://"+host+"/api/preview-hold";
  const req=new Request(url,{headers:{host}});
  const version=randomUUID();
  const get=await previewRequest(req,config,async()=>({
    name:"Tray",seller:"Kitchen",address:"Synthetic",zone:"America/Chicago",pickupStart:"",pickupEnd:"",
    free:5,cents:2500,own:null,description:"",includes:[],allergens:[],limit:4,version,soldOut:false
  }));
  const header=get.headers.get("set-cookie")!;
  assert.match(header,/^__Host-hdPreview=.*HttpOnly; SameSite=Strict; Secure/);
  assert.match(get.headers.get("cache-control")!,/no-store/);
  const cookie=header.split(";")[0];
  let writes=0;
  const submit=(data:unknown,overrides={})=>previewRequest(new Request(url,{
    method:"POST",headers:{host,cookie,origin:"https://"+host,"content-type":"application/json",...overrides},
    body:JSON.stringify(data)
  }),config,async()=>{ writes++;throw new Error("private diagnostic"); });
  const order={phone:"2025550100",units:1,version};
  for (const bad of [{cookie:""},{origin:"https://other.invalid"},{cookie:cookie+"a"},{host:"other.invalid"}])
    assert.equal((await submit(order,bad)).status,403);
  for (const patch of [{phone:"2025550200"},{user:"founder"},{via:"marco"},{cents:1},{units:5},{version:"x".repeat(600)}])
    assert.equal((await submit({...order,...patch})).status,400);
  assert.equal(writes,0);
  const down=await submit(order);
  assert.equal(down.status,503);
  assert.deepEqual(await down.json(),{error:"unavailable"});
});

if (process.env.GITHUB_ACTIONS==="true" || process.env.INVENTORY_NATIVE_TEST==="1") {
  test("[#387 RD-01] [#387 RD-02] [#387 RD-03] R-20 N-10 T-73 T-20 T-42 scope, stale versions, retries and last-tray race", async ()=>{
    const db=await previewCluster();
    try {
      const user="hd_preview_buyer";
      const conn={host:db.root,user,port:5432,ssl:false,database:"postgres"};
      for (const sql of [
        "select phone from hd_inventory.claims","update hd_inventory.drop_runs set held_units=0",
        "select hd_inventory.authorize_offer(gen_random_uuid(),gen_random_uuid())",
        "select hd_inventory.confirm_offer(gen_random_uuid(),gen_random_uuid())",
        "select hd_inventory.reserve_test_hold(gen_random_uuid(),null,null,null,1)",
        "delete from hd_inventory.preview_selection"
      ]) await assert.rejects(db.query(sql,user),/permission denied/);
      for (const role of ["anon","authenticated","service_role"]) {
        await assert.rejects(db.query("set role "+role+"; select hd_inventory.preview_offer(repeat('a',64))"),/permission denied/);
      }
      const a="a".repeat(64), b="b".repeat(64), c="c".repeat(64);
      assert.equal(await queryOffer(conn,a),null);
      await db.approve();
      const order={version:db.version,phone:"+12025550100",units:4};
      assert.equal((await queryOffer(conn,a))?.free,5);
      await assert.rejects(queryOffer(conn,a,{...order,version:randomUUID()}),/unavailable/);
      await assert.rejects(queryOffer(conn,a,{...order,phone:"+12025550200"}),/Invalid preview input/);
      const holds=await Promise.all([queryOffer(conn,a,order),queryOffer(conn,a,order)]);
      assert.equal(holds[0]?.own?.units,4);
      assert.deepEqual(holds[1],holds[0]);
      await assert.rejects(queryOffer(conn,b,{...order,units:1}),/Checkout already open/);
      assert.equal((await queryOffer(conn,b))?.own,null);
      const race=await Promise.allSettled([b,c].map((buyer,i)=>queryOffer(conn,buyer,
        {...order,units:1,phone:"+1202555010"+(i+1)})));
      assert.equal(race.filter(x=>x.status==="fulfilled").length,1);
      for(const r of race) if(r.status==="rejected") assert.match(r.reason.message,/No free units/);
      assert.equal((await queryOffer(conn,a))?.free,0);
      assert.equal((await db.query("select count(*) from hd_inventory.claims")).rows[0].count,"2");
      await db.query("update hd_inventory.checkout_control set paused=true");
      assert.equal(await queryOffer(conn,a),null);
      await assert.rejects(queryOffer(conn,a,order),/unavailable/);
    } finally {db.close();}
  });
}
