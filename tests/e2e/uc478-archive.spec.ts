import {test,expect,type Page} from "@playwright/test";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {once} from "node:events";
import {createHash,createHmac,randomBytes} from "node:crypto";

import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {basename,join} from "node:path";
import {tmpdir} from "node:os";
import {PGlite} from "@electric-sql/pglite";

import {differentOffer} from "../approved-offer-fixture";
test("[#482 RD-02] [#478 RD-02] R-1 S-3 T-73 T-74 Archive confirmation, conflict and empty list",async({browser})=>{
  test.setTimeout(120000);
  const dir=mkdtempSync(join(tmpdir(),"hd-test-"));
  const db=new PGlite(dir);
  const day=new Date(Date.now()+86400000).toISOString().slice(0,10);
  
  const signingKey=randomBytes(32).toString("hex"),oldCookie=randomBytes(32).toString("hex");
  const {id,open,prior}=await differentOffer(db,day);
  const older=createHmac("sha256",signingKey).update("studio-buyer:"+oldCookie).digest("hex");
  await db.query("update hd_studio.test_run set state=$1::jsonb where drop_id=$2",
    [JSON.stringify({orders:prior.orders.map(o=>({...o,buyer:older}))}),prior.old]);
  await open();
  await db.close();
  const probe=createServer().listen(0,"127.0.0.1");await once(probe,"listening");
  const address=probe.address();if(!address||typeof address==="string")throw Error();
  await new Promise<void>(resolve=>probe.close(()=>resolve()));
  const origin="http://127.0.0.1:"+address.port;
  const codes=Array.from({length:3},()=>randomBytes(20).toString("base64url"));
  const start=(v=3)=>spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(address.port)],{
    stdio:"inherit",env:{PATH:process.env.PATH,NODE_ENV:"production",NEXT_TELEMETRY_DISABLED:"1",
      HELLODROP_STAGING:"1",HELLODROP_ENV:"staging",LIVE_PAYMENTS:"off",HELLODROP_ALLOW_SMS:"false",HD_PILOT:"1",HD_LOOPBACK_TEST:"1",HD_MARKET_TEST:"1",HD_CUSTOMER_REHEARSAL_V2:"1",
      HD_SMS_PREVIEW:"1",HD_STUDIO_RUN:id+":"+v,HD_STUDIO_SETUP:"1",HD_TEST_DIRECTORY:basename(dir),
      HD_ACCESS_DIGESTS:codes.map(code=>createHash("sha256").update(code).digest("hex")).join("."),
      HD_REHEARSAL_KEY:signingKey,NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1",HELLODROP_PRODUCTION_SUPABASE_REF:"productionref"}
  });
  let server=start();
  const buyer=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:"reduce"});
  const staff=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  buyer.setDefaultTimeout(15000);staff.setDefaultTimeout(15000);
  const sign=async(p:Page,i:number)=>{await p.getByLabel("Staging password").fill(codes[i]);await p.getByRole("button",{name:"Sign in"}).click();};
  const click=(p:Page,name:string)=>p.getByRole("button",{name,exact:true}).click();
  const link=origin+"/frisco/studio/drop-"+id+"-3";
  const ready=()=>expect.poll(()=>fetch(link).then(r=>r.status).catch(()=>0),{timeout:30000}).toBe(200);
  try{
    await ready();
    let attempts=0;
    await staff.route(origin+"/api/studio-drafts**",async route=>{
      if(route.request().method()==="GET")return route.fulfill({json:[{id,revision:3,name:"Garden Taco Box",restaurant:"Cedar Test Kitchen"}]});
      expect(route.request().url()).toBe(origin+"/api/studio-drafts?archive=1");
      expect(route.request().postDataJSON()).toEqual({id,revision:3});
      return ++attempts===1?route.fulfill({status:409}):route.fulfill({json:{archived:true}});
    });
    await staff.goto(origin+"/studio/drops");await sign(staff,2);
    await click(staff,"Archive");
    await expect(staff.getByRole("dialog")).toContainText("Archive Garden Taco Box?");
    await click(staff,"Keep Drop");expect(attempts).toBe(0);
    await click(staff,"Archive");await click(staff,"Confirm archive");
    await expect(staff.getByRole("status")).toContainText("open pickup");
    await expect(staff.getByRole("link",{name:/Garden Taco Box/})).toBeVisible();
    await click(staff,"Archive");await click(staff,"Confirm archive");
    await expect(staff.getByText("No Drops yet.")).toBeVisible();
    await expect(staff.getByRole("status")).toContainText("Orders and passes are saved.");
    expect(attempts).toBe(2);
    await staff.getByRole("link",{name:"Set up a Drop"}).click();
    await expect(staff.getByLabel("Cuisine")).toHaveValue("Indian");
  }finally{
    await buyer.close();await staff.close();
    if(server.exitCode===null&&server.signalCode===null){const done=once(server,"exit");server.kill();await done;}
    rmSync(dir,{recursive:true,force:true});
  }
});
