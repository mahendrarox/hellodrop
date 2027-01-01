import brand from "../../lib/brand.json";
import {test,expect,type Page} from "@playwright/test";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {once} from "node:events";
import {createHash,createHmac,randomBytes} from "node:crypto";

import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {basename,join} from "node:path";
import {tmpdir} from "node:os";
import {PGlite} from "@electric-sql/pglite";

import {migration} from "../connected-fixture";
import {nextDropWordingVersion} from "../../lib/pilot/next-drop";
import {differentOffer} from "../approved-offer-fixture";
test("[#527 RD-01] [#527 RD-03] A-2 T-59 T-122 [#525 RD-03] [#520 RD-02] [#518 RD-03] C-2 C-22 X-8 T-33 T-74 [#511 RD-01] P-7 D-1 D-30 D-40 X-11 T-5 T-34 T-104 [#498 RD-01] [#498 RD-02] [#498 RD-03] X-6 PX-1 X-12 T-34 T-109 [#504 RD-01] [#504 RD-02] [#504 RD-03] DL-8 M-5 M-12 X-24 [#491 RD-02] [#476 RD-01] [#476 RD-02] D-1 D-7 R-1 S-3 T-5 T-73 T-74 Studio-only catalog and private staff screen",async({browser})=>{
  test.setTimeout(180000);
  const dir=mkdtempSync(join(tmpdir(),"hd-test-"));
  const db=new PGlite(dir);
  const day=new Date(Date.now()+86400000).toISOString().slice(0,10);
  
  const signingKey=randomBytes(32).toString("hex"),oldCookie=randomBytes(32).toString("hex");
  const {id,open,prior}=await differentOffer(db,day);
  const older=createHmac("sha256",signingKey).update("studio-buyer:"+oldCookie).digest("hex");
  await db.query("update hd_studio.test_run set state=$1::jsonb where drop_id=$2",
    [JSON.stringify({orders:prior.orders.map(o=>({...o,buyer:older}))}),prior.old]);
  await open();
  await db.exec("BEGIN;"+migration("014_alerts.up")+"COMMIT;");
  await db.exec("BEGIN;"+migration("015_customer_cancel.up")+"COMMIT;");
  await db.query("UPDATE hd_studio.test_run SET state=state||$1::jsonb WHERE drop_id=$2 AND revision=3",
    [JSON.stringify({distribution:{maya:{approved:Date.now()-1,opens:0}}}),id]);
  await db.exec("BEGIN;"+migration("016_test_sources.up")+"COMMIT;");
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
  const api=origin+"/api/simulation?run=studio";
  const post=(p:Page,data:object)=>p.request.post(api,{headers:{origin},data});
  const ready=()=>expect.poll(()=>fetch(link).then(r=>r.status).catch(()=>0),{timeout:30000}).toBe(200);
  try{
    await ready();await buyer.goto(origin+"/prosper");await sign(buyer,0);
    await expect(buyer.getByRole("navigation",{name:"Cuisines"}).getByRole("button")).toHaveText(["All","Indian"]);
    await expect(buyer.getByRole("heading",{name:"Garden Taco Box"})).toBeVisible();
    await expect(buyer.locator("body")).not.toContainText(/Pizza|Saffron Table|Biryani/);
    await expect(buyer.getByRole("button",{name:"Claim for $27"})).toBeEnabled();
    const bold=async(name:string)=>{
      const action=buyer.getByRole("button",{name,exact:true});
      await expect(action).toHaveCSS("background-color","rgb(229, 9, 20)");
      await expect(action).toHaveCSS("-webkit-text-fill-color","rgb(255, 255, 255)");
      await expect(action).toHaveCSS("font-size","21px");
      await expect(action).toHaveCSS("font-weight","800");
      const lines=await action.evaluate(el=>{const r=document.createRange();r.selectNodeContents(el);return Math.round(r.getBoundingClientRect().height/parseFloat(getComputedStyle(el).fontSize))});
      expect(lines).toBe(1);
    };
    for(const width of [320,430,390]){
      await buyer.setViewportSize({width,height:844});
      await bold("Claim for $27");
      expect(await buyer.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    }
    if(process.env.HD_EVIDENCE)await buyer.screenshot({path:process.env.HD_EVIDENCE+"/red-home.png"});
    await expect(buyer.getByText("Say hello before it's gone.")).toBeVisible();
    await buyer.goto(origin+"/for-restaurants");
    await expect(buyer.getByRole("heading",{level:1})).toHaveText("Sold before it's cooked.");
    await expect(buyer.getByText("Sample dishes.")).toBeVisible();
    await expect(buyer.getByTestId("for-restaurants")).not.toContainText(/Fuzzy|See a live Drop|% off|discount/i);
    await expect(buyer.getByRole("link",{name:"Run a Drop with us"})).toHaveCount(2);
    await expect(buyer.locator(".hd-pitch-dishes li")).toHaveCount(6);
    for(const button of await buyer.getByRole("link",{name:"Run a Drop with us"}).all())
      await expect(button).toHaveAttribute("href",/^mailto:hello@hellodrop\.ai\?/);
    for(const width of [320,390,430,1100]){
      await buyer.setViewportSize({width,height:844});
      expect(await buyer.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    }
    await buyer.setViewportSize({width:390,height:844});
    await buyer.goto(origin+"/prosper");
    const passes=buyer.getByRole("link",{name:"My passes"});
    await expect(passes).toHaveCount(0);
    await buyer.context().addCookies([{url:origin,name:"hd-studio-buyer",value:oldCookie}]);
    await buyer.reload();
    await expect(passes).toBeVisible();
    await passes.click();
    await expect(buyer.getByTestId("customer-pass")).toHaveCount(2);
    await expect(buyer.locator(".passes-page")).toHaveCSS("background-color","rgb(11, 11, 11)");
    await expect(buyer.getByRole("link",{name:"Back to Drops"})).toHaveCSS("color","rgb(255, 255, 255)");
    await buyer.goto(origin+"/prosper");
    await click(buyer,"Indian");await expect(buyer.getByText("No Indian Drops right now.")).toBeVisible();
    await buyer.reload();
    await expect(buyer.getByRole("button",{name:"All",exact:true})).toHaveAttribute("aria-pressed","true");
    await expect(buyer.getByRole("heading",{name:"Garden Taco Box"})).toBeVisible();
    await buyer.getByText("More info").click();
    await expect(buyer.getByText("Eight garden tacos")).toBeVisible();
    await expect(buyer.locator(".more-info-total")).toContainText("$29.23");
    await expect(buyer.locator(".more-info-facts section:nth-child(2) strong")).toHaveCSS("color","rgb("+[1,3,5].map(i=>parseInt(brand.red.slice(i,i+2),16)).join(", ")+")");
    await expect(buyer.getByRole("button",{name:"Claim for $27"})).toBeEnabled();
    await click(buyer,"Claim for $27");
    const pay=buyer.getByRole("button",{name:/^Pay /});
    await expect(pay).toHaveCSS("background-color","rgb("+[1,3,5].map(i=>parseInt(brand.red.slice(i,i+2),16)).join(", ")+")");
    await expect(pay).toBeInViewport({ratio:1});
    for(const path of ["/from/maya","/local-feed","/prosper?fixture=pizza"])
      expect((await buyer.request.get(origin+path)).status()).toBe(404);
    // Deliberately over the inventory limit. A checked request still
    // commits before the hold response, without any browser save request.
    const interest={action:"hold",units:99,version:id+":3",phone:"2145550124",nextDropVersion:nextDropWordingVersion,alertRequest:crypto.randomUUID(),website:""};
    const hold=(nextDrop:boolean)=>buyer.request.post(api,{headers:{origin,referer:link},data:{...interest,nextDrop}});
    const no=await hold(false);
    expect(no.ok()).toBe(false);expect(no.headers()["x-hd-alert"]).toBeUndefined();
    const yes=await hold(true);
    expect(yes.ok()).toBe(false);expect(yes.headers()["x-hd-alert"]).toBe("saved");
    expect((await buyer.context().cookies()).some(c=>c.name==="hd-alerts"&&c.httpOnly)).toBe(true);
    await buyer.context().clearCookies({name:"hd-alerts"});
    await buyer.goto(origin+"/prosper/saffron-table/biryani");
    await expect(buyer.getByText("That Drop is gone.")).toBeVisible();
    await expect(buyer.getByRole("button",{name:/Claim/})).toHaveCount(0);
    const bell=buyer.getByRole("link",{name:"Alerts",exact:true});
    await expect(bell).toHaveCount(0);
    await buyer.goto(origin+"/alerts");
    const mobile=buyer.getByRole("textbox",{name:"Mobile number"});
    const box=buyer.getByRole("checkbox"),send=buyer.getByRole("button",{name:"Text me the next Drop"});
    await expect(box).not.toBeChecked();
    for(const width of [320,390,430]){
      await buyer.setViewportSize({width,height:844});
      await expect(send).toBeInViewport();
      expect(await buyer.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true);
    }
    await buyer.setViewportSize({width:390,height:844});
    await buyer.evaluate(()=>document.fonts.ready);
    await buyer.screenshot({path:test.info().outputPath("HelloDrop-Alerts-Empty.png")});
    await send.click();await expect(mobile).toBeFocused();
    await mobile.fill("2145");await send.click();await expect(buyer.getByText("6 more digits needed")).toBeVisible();
    await mobile.fill("+1 (214) 555-0123");await send.click();await expect(box).toBeFocused();
    const request={phone:"2145550123",zip:"",surface:"alerts",website:"",id:crypto.randomUUID(),version:nextDropWordingVersion,consent:false};
    const direct=(data:object)=>buyer.request.post(origin+"/api/alerts",{headers:{origin,referer:origin+"/alerts"},data});
    expect((await direct(request)).status()).toBe(400);
    expect((await direct({...request,website:"bot",consent:true})).status()).toBe(400);
    await box.check();await expect(buyer.getByText("HelloDrop will text you when a new Drop opens near you.")).toBeVisible();
    await buyer.screenshot({path:test.info().outputPath("HelloDrop-Alerts-Ticked.png")});
    const ids:string[]=[];
    await buyer.route("**/api/alerts",async route=>{
      ids.push(route.request().postDataJSON().id);
      const response=await route.fetch();
      expect(response.status()).toBe(200);
      if(ids.length===1)return route.abort();
      return route.fulfill({response});
    });
    await send.click();await expect(buyer.getByText(/Couldn't save/)).toBeVisible();
    await expect(mobile).toHaveValue("+1 (214) 555-0123");
    await send.click();await expect(buyer.getByText(/You're on the DropList!/)).toBeVisible();
    expect(ids.length).toBe(2);expect(ids[0]).toBe(ids[1]);
    expect(await buyer.evaluate(()=>JSON.stringify([localStorage,sessionStorage,location.href,document.cookie]))).not.toMatch(/555[- ]?0123/);
    await buyer.goto(origin+"/prosper");
    await expect(buyer.getByRole("button",{name:"Text me the next Drop"})).toHaveCount(0);
    await click(buyer,"Claim for $27");await expect(box).toHaveCount(0);
    await buyer.goto(origin+"/alerts");await expect(box).not.toBeChecked();await expect(mobile).toHaveValue("");
    await buyer.context().clearCookies({name:"hd-studio-buyer"});
    await buyer.goto(origin+"/passes");
    await expect(buyer.getByText("Bought in Instagram? Open your saved pass link, or give your phone number at the restaurant.",{exact:true})).toBeVisible();
    await buyer.goto(link);await click(buyer,"Claim for $27");
    for(const width of [320,430,390]){
      await buyer.setViewportSize({width,height:844});
      await bold("Pay $29.23");
      expect(await pay.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    }
    if(process.env.HD_EVIDENCE)await buyer.screenshot({path:process.env.HD_EVIDENCE+"/red-pay.png"});
    await buyer.evaluate(()=>{
      Object.defineProperty(navigator,"clipboard",{value:{writeText:async(url:string)=>{(window as any).saved=url}}});
      Object.defineProperty(navigator,"share",{value:undefined});
    });
    await click(buyer,"Pay $29.23");await click(buyer,"Confirm test payment · $29.23");
    const code=await buyer.getByTestId("pickup-code").textContent();
    if(process.env.HD_EVIDENCE)await buyer.screenshot({path:process.env.HD_EVIDENCE+"/red-pass.png"});
    await click(buyer,"Copy link");
    const url=await buyer.evaluate(()=>(window as any).saved as string);
    expect(url.startsWith(origin+"/saved-pass#")).toBe(true);
    await click(buyer,"Share private pass");await expect(buyer.getByText("Link copied.")).toBeVisible();
    expect(await buyer.evaluate(()=>(window as any).saved as string)).toBe(url);
    await click(buyer,"Share Drop");await expect(buyer.getByText("Drop link copied.")).toBeVisible();
    const publicLink=await buyer.evaluate(()=>(window as any).saved as string);
    expect(publicLink).toBe(link.split("?")[0]);
    expect(publicLink).not.toContain("saved-pass");
    expect(publicLink).not.toContain("#");
    const fresh=await browser.newPage({viewport:{width:320,height:640}});
    try{
      const shell=await fresh.goto(url);
      expect(shell!.headers()["cache-control"]).toContain("no-store");
      expect(shell!.headers()["referrer-policy"]).toBe("no-referrer");
      await expect(fresh.locator("strong")).toHaveText(code!);
      expect((await fresh.context().cookies()).length).toBe(0);
      expect(fresh.url()===url).toBe(true);
      await fresh.reload();
      await expect(fresh.locator("strong")).toHaveText(code!);
      expect(fresh.url()===url).toBe(true);
      const qr=await fresh.locator("img").getAttribute("src");
      for(const failure of ["offline","busy"]){
        await fresh.route("**/saved-pass",r=>failure==="offline"?r.abort():r.fulfill({status:503}));
        await click(fresh,"Refresh pass");
        await expect(fresh.getByText(/Couldn't refresh[.] Last checked [0-9]+:[0-9]{2} [AP]M[.]/)).toBeVisible();
        await expect(fresh.locator("strong")).toHaveText(code!);
        expect(await fresh.locator("img").getAttribute("src")===qr).toBe(true);
        await fresh.unroute("**/saved-pass");
        await click(fresh,"Refresh pass");
        await expect(fresh.locator("#notice")).toBeEmpty();
      }
      expect((await fresh.context().cookies()).length).toBe(0);
      await expect(fresh.locator("img")).toHaveCount(1);
      await expect(fresh.locator("body")).not.toContainText(/555-01|passes|phone/i);
      await fresh.goto(origin+"/saved-pass#invalid");
      await expect(fresh.getByText("Pass unavailable")).toBeVisible();
      await expect(fresh.locator("strong,img")).toHaveCount(0);
      await staff.goto(origin+"/pickup");await sign(staff,1);
      await staff.getByLabel(/Simulate pickup/).check();
      for(const digit of code!)await click(staff,digit);
      await click(staff,"Hand over");await expect(staff.getByText(/Pickup confirmed/)).toBeVisible();
      await fresh.goto(origin+"/saved-pass");
      await fresh.goto("about:blank");await fresh.goto(url);
      await expect(fresh.getByText("Picked up")).toBeVisible();
      await expect(fresh.locator("strong,img")).toHaveCount(0);
    }finally{await fresh.close();}
    await staff.goto(origin+"/pickup");
    await expect(staff.getByRole("heading",{name:"Cedar Test Kitchen"})).toBeVisible();
    await expect(staff.getByRole("link",{name:"Alerts"})).toHaveCount(0);
    await expect(staff.getByRole("combobox")).toHaveCount(0);
    const links={action:"source-links",version:id+":3"};
    expect((await post(buyer,links)).ok()).toBe(false);
    const tags=(await (await post(staff,links)).json()).links;
    const influencer=tags.find((t:{source:{creatorId?:string}})=>t.source.creatorId==="maya");
    expect(influencer.path).toBe("/@maya/drop-"+id+"-3");
    const story=tags.find((t:{source:{placement?:string}})=>t.source.placement==="instagram-story");
    expect(origin+story.path.split("?")[0]).toBe(link);
    const totals=async()=>(await (await post(staff,{action:"source-totals",version:id+":3"})).json()).report;
    expect((await totals()).bySource["direct-unknown"].redemptions).toBe(1);
    // Another private synthetic buyer cancels from My passes. A saved copy
    // is immediately invalidated; the earlier handed-over pass is unchanged.
    await buyer.context().clearCookies({name:"hd-studio-buyer"});
    const invalid=await buyer.request.get(origin+"/@leo/drop-"+id+"-3");
    expect(invalid.url()).toBe(link);
    await buyer.goto(origin+influencer.path);
    await expect(buyer).toHaveURL(link);
    await buyer.goto(origin+story.path);
    await expect(buyer).toHaveURL(link);
    await buyer.reload();
    await click(buyer,"Claim for $27");
    await expect(buyer.getByText("Full simulated refund including tax until claims close. No refunds after cutoff or for no-shows. Limit 2 cancellations per phone per Drop. After 2, this number cannot claim again on this Drop.",{exact:true})).toBeVisible();
    await buyer.getByRole("textbox",{name:"Mobile number"}).fill("2145550188");
    await click(buyer,"Pay $29.23");await click(buyer,"Confirm test payment · $29.23");
    await expect(buyer.getByRole("button",{name:"Cancel test order"})).toBeVisible();
    const paid=await (await post(buyer,{action:"offer",version:id+":3"})).json();
    expect(paid.receipt.customerCancel.total).toBe(2923);
    const target=paid.receipt.customerCancel;
    const other=await browser.newPage();
    try{
      await other.goto(origin+"/prosper");await sign(other,0);
      await post(other,{action:"offer",version:id+":3"});
      expect((await post(other,{action:"customer-cancel",id:target.id,version:target.version})).ok()).toBe(false);
    }finally{await other.close();}
    await buyer.evaluate(()=>{
      Object.defineProperty(navigator,"clipboard",{value:{writeText:async(url:string)=>{(window as any).cancelSaved=url}}});
    });
    await click(buyer,"Copy link");
    const cancelledUrl=await buyer.evaluate(()=>(window as any).cancelSaved as string);
    await buyer.goto(origin+"/passes");
    await click(buyer,"Cancel test order");
    await expect(buyer.getByText(/Simulated refund: \$29.23/)).toBeVisible();
    await click(buyer,"Keep order");
    await expect(buyer.getByTestId("pickup-code")).toBeVisible();
    await click(buyer,"Cancel test order");await click(buyer,"Confirm cancellation");
    await expect(buyer.getByTestId("customer-refund")).toContainText("Cancelled · simulated refund $29.23");
    await expect(buyer.getByTestId("pickup-code")).toHaveCount(0);
    await buyer.reload();
    await expect(buyer.getByTestId("customer-refund")).toContainText("Includes $2.23 tax");
    await buyer.goto(origin+"/prosper");
    await buyer.getByRole("link",{name:"My passes"}).click();
    await expect(buyer.getByTestId("customer-refund")).toContainText("Includes $2.23 tax");
    const replay=await post(buyer,{action:"customer-cancel",id:target.id,version:target.version});
    expect(replay.ok()).toBe(true);
    expect((await totals()).bySource["restaurant-social"]).toEqual({
      paidOrders:1,grossCents:2923,refundCents:2923,redemptions:0
    });
    const cancelledCopy=await browser.newPage();
    try{
      await cancelledCopy.goto(cancelledUrl);
      await expect(cancelledCopy.getByText("Refunded",{exact:true})).toBeVisible();
      await expect(cancelledCopy.locator("strong,img")).toHaveCount(0);
    }finally{await cancelledCopy.close();}
    await buyer.goto(link);
    await click(buyer,"Claim for $27");
    await mobile.fill("2145550188");
    await click(buyer,"Pay $29.23");
    await click(buyer,"Confirm test payment · $29.23");
    await click(buyer,"Cancel test order");
    await click(buyer,"Confirm cancellation");
    await expect(buyer.getByTestId("customer-refund")).toHaveCount(2);
    await buyer.goto(link);
    await click(buyer,"Claim for $27");
    await mobile.fill("2145550188");
    await click(buyer,"Pay $29.23");
    await expect(buyer.getByText(/has reached the 2-cancellation limit/)).toBeVisible();
    await expect(buyer.getByRole("button",{name:/Confirm test payment/})).toHaveCount(0);

  }finally{
    await buyer.close();await staff.close();
    if(server.exitCode===null&&server.signalCode===null){const done=once(server,"exit");server.kill();await done;}
    rmSync(dir,{recursive:true,force:true});
  }
});
