import {test,expect,type Page} from "@playwright/test";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {once} from "node:events";
import {createHash,randomBytes} from "node:crypto";

import {mkdtempSync,rmSync} from "node:fs";
import {basename,join} from "node:path";
import {tmpdir} from "node:os";
import {PGlite} from "@electric-sql/pglite";

import {differentOffer} from "../approved-offer-fixture";
test("[#515 RD-02] [#515 RD-03] F-11 DI-3 DI-4 C-2 X-1 X-8 T-5 T-33 a dine-in Drop from page to seat",async({browser})=>{
  test.setTimeout(120000);
  const dir=mkdtempSync(join(tmpdir(),"hd-test-")),db=new PGlite(dir);
  const day=new Date(Date.now()+86400000).toISOString().slice(0,10);
  const {id,open}=await differentOffer(db,day,false,{format:"dine_in",occasion:"Date Night · Feeds 2",feeds:"2",name:"Thali for Two",unit:"thali",plural:"thalis",contents:"Two thalis\nTwo mango lassis"});
  await open();await db.close();
  const probe=createServer().listen(0,"127.0.0.1");await once(probe,"listening");
  const address=probe.address();if(!address||typeof address==="string")throw Error();
  await new Promise<void>(resolve=>probe.close(()=>resolve()));
  const origin="http://127.0.0.1:"+address.port;
  const codes=Array.from({length:3},()=>randomBytes(20).toString("base64url"));
  const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(address.port)],{
    stdio:"inherit",env:{PATH:process.env.PATH,NODE_ENV:"production",NEXT_TELEMETRY_DISABLED:"1",
      HELLODROP_STAGING:"1",HELLODROP_ENV:"staging",LIVE_PAYMENTS:"off",HELLODROP_ALLOW_SMS:"false",HD_PILOT:"1",HD_LOOPBACK_TEST:"1",HD_MARKET_TEST:"1",HD_CUSTOMER_REHEARSAL_V2:"1",
      HD_SMS_PREVIEW:"1",HD_STUDIO_RUN:id+":3",HD_STUDIO_SETUP:"1",HD_TEST_DIRECTORY:basename(dir),
      HD_ACCESS_DIGESTS:codes.map(code=>createHash("sha256").update(code).digest("hex")).join("."),
      HD_REHEARSAL_KEY:randomBytes(32).toString("hex"),NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1",HELLODROP_PRODUCTION_SUPABASE_REF:"productionref"}});
  const buyer=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:"reduce"});
  const staff=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  buyer.setDefaultTimeout(15000);staff.setDefaultTimeout(15000);
  const sign=async(p:Page,i:number)=>{await p.getByLabel("Staging password").fill(codes[i]);await p.getByRole("button",{name:"Sign in"}).click();};
  const click=(p:Page,name:string)=>p.getByRole("button",{name,exact:true}).click();
  const link=origin+"/frisco/studio/drop-"+id+"-3",line="Walk in. Seating is first come, first served.";
  const shot=async(p:Page,name:string)=>{
    for(const width of [320,430,390]){
      await p.setViewportSize({width,height:844});
      expect(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    }
    if(process.env.HD_EVIDENCE)await p.screenshot({path:process.env.HD_EVIDENCE+"/dine-"+name+".png"});
  };
  try{
    await expect.poll(()=>fetch(link).then(r=>r.status).catch(()=>0),{timeout:30000}).toBe(200);
    await buyer.goto(link);await sign(buyer,0);
    await buyer.goto(link+"?info=1");
    const slide=buyer.locator(".market-offer"),claim=slide.getByRole("button",{name:"Claim for $27"});
    await expect(claim).toBeEnabled({timeout:25000});
    await expect(slide.locator(".more-info-card").getByRole("heading",{name:"Dine in",exact:true})).toBeVisible();
    await expect(slide.getByText(line,{exact:true})).toBeVisible();
    await shot(buyer,"02-page");
    await claim.click();
    const sheet=buyer.getByRole("dialog",{name:"Checkout"});
    await expect(sheet).toContainText("Covers 2 people. "+line);
    await click(buyer,"Add one");
    await expect(sheet).toContainText("Covers 4 people. "+line);
    await expect(sheet).not.toContainText(/Pickup|Pick up/);
    await shot(buyer,"03-checkout");
    await click(buyer,"Pay $58.46");
    await expect(sheet.getByRole("button",{name:"Confirm test payment · $58.46"})).toBeVisible();
    await expect(sheet).toContainText("Covers 4 people. "+line);
    await click(buyer,"Confirm test payment · $58.46");
    const pass=buyer.getByTestId("customer-pass");
    await expect(pass).toContainText("Show this code when you arrive");
    await expect(pass).toContainText("Covers 4 people. "+line);
    await expect(pass).not.toContainText(/pickup|picked up/i);
    await expect(buyer.getByTestId("buyer-text-preview")).toContainText("Dine in");
    await expect(buyer.getByTestId("buyer-text-preview")).toContainText("Covers 4 people. "+line);
    await shot(buyer,"04-pass");
    const code=await buyer.getByTestId("pickup-code").textContent();
    expect(code).toMatch(/^\d{4}$/);
    await staff.goto(origin+"/pickup");await sign(staff,1);
    await expect(staff.getByText("1 to arrive")).toBeVisible({timeout:20000});
    const lookup=async()=>{for(const digit of code!)await click(staff,digit);};
    // Before the dine-in hours the pass is refused.
    await lookup();
    await expect(staff.getByText("Outside the dine-in hours for this pass.")).toBeVisible();
    await staff.getByLabel(/Simulate arrival/).check();
    await lookup();
    await expect(staff.getByText("Dine in · Covers 4 people")).toBeVisible();
    await expect(staff.getByText(line,{exact:true})).toBeVisible();
    await shot(staff,"05-staff");
    await click(staff,"Seat guests");
    await expect(staff.getByText(/Dine-in confirmed/)).toBeVisible();
    await lookup();
    await expect(staff.getByText(/Already seated.*Do not seat this pass again/)).toBeVisible();
    await buyer.reload();
    await slide.getByRole("button",{name:"View my pass"}).click();
    await expect(pass).toContainText("Dined in");
  }finally{
    await buyer.close();await staff.close();
    if(server.exitCode===null&&server.signalCode===null){const done=once(server,"exit");server.kill();await done;}
    rmSync(dir,{recursive:true,force:true});
  }
});
