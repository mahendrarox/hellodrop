import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {placement,situations,fulfillment,validateEntry} from "../../lib/alerts/placement";
import {distantCity} from "../../lib/alerts/location";
import {nextDropCopy,nextDropWordingVersion as version} from "../../lib/pilot/next-drop";

test("[#504 RD-01] DL-8 M-1 M-5 D-1 D-7 T-5 T-73 All situations for new, joined and pass holders",()=>{
  const forms=["optional","none","afterPass","none","full","full","full","full","full","full","full","full","full","full","none","none","full"];
  assert.equal(forms.length,situations.length);
  for(const [i,s] of situations.entries())for(const joined of [true,false])for(const pass of [true,false]){
    const p=placement(s,joined,pass);
    assert.equal(p.form,joined&&s!=="alerts"?"none":forms[i],s);
    assert.equal(p.corner,["problem","internal"].includes(s)?null:pass?"passes":joined||s==="alerts"?null:"alerts",s);
    assert.equal(p.confirmation,joined&&["sold_out","closed","empty"].includes(s));
    assert.equal(p.home,["sold_out","closed","stopped","gone","empty_tab"].includes(s));
  }
  const h=new Headers({"x-vercel-ip-country":"US","x-vercel-ip-country-region":"TX"});
  assert.equal(distantCity(h,["prosper"],false),undefined);
  h.set("x-vercel-ip-city","Houston");
  assert.equal(distantCity(h,["prosper"],false),"Houston");
  assert.equal(distantCity(h,["prosper","houston"],false),undefined);
  assert.equal(distantCity(h,["prosper"],true),undefined);
  h.set("x-vercel-ip-latitude","33");h.set("x-vercel-ip-longitude","-96");
  assert.equal(distantCity(h,["prosper"],false),undefined);
});

test("[#504 RD-02] DL-10 DL-11 M-7 M-12 T-74 Explicit current consent and staging numbers only",()=>{
  const ok={phone:"+1 (214) 555-0123",zip:"75078",localZip:true,version,consent:true};
  assert.equal(validateEntry(ok).phone,"+12145550123");
  for(const patch of [{consent:false},{version:"old"},{zip:"00000"},{zip:""},{phone:"5555555555"},{phone:"2145550200"}])
    assert.ok(validateEntry({...ok,...patch}).error);
  assert.equal(validateEntry({...ok,phone:"2145"}).error,"6 more digits needed");
});

test("[#504 RD-02] DL-10 DL-11 M-7 M-12 T-74 Isolated receipts, blocked cookies, retries, STOP, rejoin and undo",async()=>{
  const db=new PGlite();
  const sql=(direction:string)=>readFileSync("db/slice1/014_alerts."+direction+".sql","utf8");
  try{
    await db.exec("CREATE SCHEMA hd_studio; CREATE ROLE hd_run_app; CREATE ROLE hd_studio_app; CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; GRANT USAGE ON SCHEMA hd_studio TO hd_run_app; BEGIN;"+sql("up")+"COMMIT;SET ROLE hd_run_app;");
    const send=async(id:string,tick:boolean,browser="a",phone="+12145550123")=>
      (await db.query<{ok:boolean}>("SELECT hd_studio.alert_join($1,$2,'75078','prosper','homepage','/prosper','maya',$3,$4,$5,$6) AS ok",
        ["00000000-0000-4000-a000-00000000000"+id,phone,version,nextDropCopy,browser.repeat(64),tick])).rows[0].ok;
    const joined=async()=>(await db.query<{ok:boolean}>("SELECT hd_studio.alert_check($1) as ok",["a".repeat(64)])).rows[0].ok;
    assert.equal(await send("1",false),false);assert.equal(await joined(),false);
    assert.equal(await send("1",true),true);assert.equal(await joined(),true);
    assert.equal(await send("1",true,"b"),true);
    await assert.rejects(send("1",true,"b","+12145550124"));
    await assert.rejects(db.query("select * from hd_studio.alert_member"));
    await db.exec("RESET ROLE; UPDATE hd_studio.alert_member SET stopped_at=now(); SET ROLE hd_run_app;");
    assert.equal(await send("1",true),true);assert.equal(await joined(),false);
    assert.equal(await send("2",true),true);assert.equal(await joined(),true);
    for(let i=1;i<=31;i++){
      const r=await db.query<{ok:boolean}>("SELECT hd_studio.alert_limit($1,'ip') as ok",[i<=9?"same":"dev"+i]);
      assert.equal(r.rows[0].ok,i!==9&&i<=30);
    }
    await db.exec("RESET ROLE");
    assert.equal((await db.query("SELECT * FROM hd_studio.alert_member")).rows.length,1);
    const rows=await db.query("SELECT wording,creator,zip FROM hd_studio.alert_receipt");
    assert.deepEqual(rows.rows,Array(2).fill({wording:nextDropCopy,creator:"maya",zip:"75078"}));
    await db.exec("BEGIN;"+sql("down")+"COMMIT;");
    await assert.rejects(db.query("select * from hd_studio.alert_member"));
  }finally{await db.close();}
});

test("[#504 RD-03] X-24 C-2 T-5 T-74 Fulfillment follows the actual Drop and redemption",()=>{
  assert.deepEqual(fulfillment(),{window:"Pickup",instructions:"Show this code at pickup",used:"Picked up",ended:"Pickup ended"});
  assert.deepEqual(fulfillment("dine_in"),{window:"Dine in",instructions:"Show this code when you arrive",used:"Dined in",ended:"Dine-in ended"});
  assert.deepEqual(fulfillment("both","pickup"),{window:"Pickup or dine in",instructions:"Show this code at the restaurant",used:"Picked up",ended:"This Drop ended"});
  assert.equal(fulfillment("both","dine_in").used,"Dined in");
});
