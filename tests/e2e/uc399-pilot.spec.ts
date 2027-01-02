import {THROTTLED_4G,UC568_CLAIM_INTERACTIVE_BUDGET_MS} from "../../lib/env/budget";
import {test,expect,type Page} from "@playwright/test";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {once} from "node:events";
import {createHash,randomBytes} from "node:crypto";

test("[#419 RD-01] [#419 RD-02] [#419 RD-03] D-17 D-45 D-38 T-3 T-5 T-8 [#409 RD-02] N-4 C-6 D-17 T-5 [#411 RD-02] D-17 [#407 RD-01] [#407 RD-02] [#407 RD-03] K-18 A-8 X-7 C-30 [#399 RD-01] [#399 RD-02] [#399 RD-03] [#405 RD-02] K-14 K-16 T-33 R-1 A-8 E-1 T-26 T-42 T-63 T-65 private Studio through creator and pickup",async({page,browser})=>{
  test.setTimeout(90000);
  const probe=createServer().listen(0,"127.0.0.1");
  await once(probe,"listening");
  const address=probe.address();
  if(!address||typeof address==="string")throw Error();
  await new Promise<void>(resolve=>probe.close(()=>resolve()));
  const origin="http://127.0.0.1:"+address.port;
  const codes=Array.from({length:3},()=>randomBytes(20).toString("base64url"));
  const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(address.port)],{
    stdio:"inherit",env:{PATH:process.env.PATH,NODE_ENV:"production",NEXT_TELEMETRY_DISABLED:"1",
      HELLODROP_STAGING:"1",HELLODROP_ENV:"staging",LIVE_PAYMENTS:"off",HELLODROP_ALLOW_SMS:"false",HD_PILOT:"1",HD_LOOPBACK_TEST:"1",
      HD_ACCESS_DIGESTS:codes.map(code=>createHash("sha256").update(code).digest("hex")).join("."),
      HD_REHEARSAL_KEY:randomBytes(32).toString("hex"),NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1",HELLODROP_PRODUCTION_SUPABASE_REF:"productionref"}
  });
  const ipad=await browser.newPage({viewport:{width:820,height:1180},hasTouch:true});
  const login=async(p:Page,i:number)=>{
    await p.getByLabel("Staging password").fill(codes[i]);
    await p.getByRole("button",{name:"Sign in"}).click();
  };
  const action=async(p:Page,action:string)=>p.request.post(origin+"/api/simulation",{headers:{Origin:origin},data:{action}});
  const studio=await browser.newPage();
  const creator=await browser.newPage();
  try{
    await expect.poll(()=>fetch(origin+"/prosper").then(r=>r.status).catch(()=>0),{timeout:40000}).toBe(200);
    const click=(p:Page,name:string)=>p.getByRole("button",{name,exact:true}).click();
    await studio.goto(origin+"/studio/pilot");await login(studio,2);
    await click(studio,"Save test batch");
    await expect(studio.getByText("Awaiting restaurant")).toBeVisible();
    await ipad.goto(origin+"/pickup/offer");await login(ipad,1);
    await click(ipad,"Confirm this offer");
    await expect(ipad.getByText("Restaurant confirmed")).toBeVisible();
    await click(studio,"Refresh status");
    await click(studio,"Publish to private staging");
    await expect(studio.getByText("Open for testing")).toBeVisible();
    await click(studio,"Approve @maya");
    await click(studio,"Show creator test logins");
    await expect(studio.locator("code")).toHaveCount(2);
    codes.push(await studio.locator("code").first().innerText());
    await creator.goto(origin+"/creator/maya");await login(creator,3);
    await expect(creator.getByText("No attributed purchases yet.")).toBeVisible();
    await creator.getByText("Practice sharing").click();
    await expect(creator.getByText(/Ad · Test partnership/)).toBeVisible();
    await expect(creator.getByRole("link",{name:"@maya · Test referral"})).toHaveAttribute("href","https://staging-site.hellodrop.ai/from/maya");
    let visits=0,documents=0;
    page.on("request",r=>{
      if(r.url()===origin+"/api/simulation"&&r.method()==="POST"&&r.postDataJSON().action==="visit")visits++;
      if(r.resourceType()==="document"&&r.url()===origin+"/prosper/saffron-table/biryani")documents++;
    });
    await page.goto(origin+"/from/maya");await login(page,0);
    const client=await page.context().newCDPSession(page);
    await client.send("Network.enable");
    await client.send("Network.setCacheDisabled",{cacheDisabled:true});
    await client.send("Network.emulateNetworkConditions",{offline:false,
      downloadThroughput:THROTTLED_4G.downloadKbps*1024/8,uploadThroughput:THROTTLED_4G.uploadKbps*1024/8,latency:THROTTLED_4G.latencyMs});
    const enter=page.getByRole("button",{name:"View this Drop",exact:true});
    await expect(enter).toBeEnabled();
    expect(visits).toBe(0);
    const start=Date.now();
    await page.route("**/api/simulation",async route=>{
      if(route.request().postDataJSON()?.action!=="offer")return route.continue();
      const response=await route.fetch();
      const offer=await response.json();
      await route.fulfill({response,json:{...offer,pickupStart:"2026-12-25T00:00:00Z",pickupEnd:"2026-12-25T02:00:00Z"}});
    });
    await enter.click();
    const claim=page.getByRole("button",{name:"Claim for $32"});
    await claim.waitFor({state:"visible",timeout:10000});
    await expect(claim).toBeEnabled();
    const elapsed=Date.now()-start;
    console.log("4G private referral tap to enabled Claim in ms",elapsed);
    expect(visits).toBe(1);expect(documents).toBe(0);
    expect(elapsed).toBeLessThanOrEqual(UC568_CLAIM_INTERACTIVE_BUDGET_MS);
    await client.send("Network.emulateNetworkConditions",{offline:false,downloadThroughput:-1,uploadThroughput:-1,latency:0});
    await expect(page.locator('[data-active="true"]').getByTestId("p1a-facts").getByRole("timer")).toHaveAccessibleName(/^Live\. Closes in (18 hours 0 minutes|17 hours 59 minutes) /);
    const pickupRow=page.locator('[data-active="true"]').getByTestId("p1a-facts");
    for(const width of [390,820]){
      await page.setViewportSize({width,height:900});
      await expect(pickupRow.locator(".pickup-time")).toHaveText("Thu, Dec 24, 6–8 PM CT");
      const left=await pickupRow.locator(".pickup-time").boundingBox();
      const right=await pickupRow.getByRole("timer").boundingBox();
      expect(left!.x+left!.width).toBeLessThanOrEqual(right!.x+1);
    }
    await click(page,"Claim for $32");await click(page,"Pay $32.00");
    // Preserve the pre-rehearsal behavior while the new staging-only timer
    // explicitly stays visible for a paid buyer.
    await expect(pickupRow.locator(".drop-clock")).toHaveCount(0);
    await page.getByRole("button",{name:/Confirm test payment/}).click();
    await expect(pickupRow.locator(".drop-clock")).toHaveCount(0);
    const code=(await page.getByText(/^Pass code /).innerText()).split(" ").at(-1)!;
    expect((await action(page,"report")).status()).toBe(403);
    expect((await action(creator,"redeem")).status()).toBe(403);
    await ipad.goto(origin+"/pickup");
    const png=await page.getByAltText("Pickup QR code").getAttribute("src");
    expect(png?.startsWith("data:image/png")).toBeTruthy();
    await ipad.evaluate(async url=>{
      const img=new Image();img.src=url;await img.decode();
      const canvas=document.createElement("canvas");canvas.width=640;canvas.height=480;
      const ctx=canvas.getContext("2d")!;
      const redraw=setInterval(()=>ctx.drawImage(img,165,90,310,310),80);setTimeout(()=>clearInterval(redraw),15000);
      ctx.fillStyle="#eeeeee";ctx.fillRect(0,0,640,480);
      ctx.drawImage(img,165,90,310,310);
      Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value:async()=>canvas.captureStream(20)});
    },png!);
    await click(ipad,"Scan QR code");
    await expect(ipad.getByRole("button",{name:"Confirm pickup"})).toBeVisible({timeout:10000});
    await expect(ipad.getByText("Pass "+code+" · $32.00")).toBeVisible();
    await click(ipad,"Confirm pickup");
    await expect(ipad.getByText(/Pickup confirmed/)).toBeVisible();
    await click(creator,"Refresh status");
    await expect(creator.getByText("$1.50 · held")).toBeVisible();
    await click(studio,"Refresh status");await click(studio,"Confirm test identity and referral");
    await click(studio,"Record simulated payout");
    await expect(studio.getByText(/@maya · \$1.50 · recorded/)).toBeVisible();
    await creator.reload();await expect(creator.getByText("$1.50 · recorded")).toBeVisible();
    await expect(page.getByRole("button",{name:"Claim again"})).toBeVisible({timeout:12000});
    await ipad.getByLabel("Pass code").fill(code);
    await click(ipad,"Check pass");
    await expect(ipad.getByText(/Already picked up/)).toBeVisible();
    await click(page,"Claim again");
    await click(page,"Pay $32.00");await page.getByRole("button",{name:/Confirm test payment/}).click();
    const code2=(await page.getByText(/^Pass code /).innerText()).split(" ").at(-1)!;
    expect(code2).not.toEqual(code);
    await click(studio,"Refresh status");
    await expect(studio.getByText("Gross $64.00 · Refunds $0.00")).toBeVisible();
    studio.once("dialog",d=>d.accept());
    await click(studio,"Refund test order");
    await expect(studio.getByText("Gross $64.00 · Refunds $32.00")).toBeVisible();
    await ipad.getByLabel("Pass code").fill(code2);await click(ipad,"Check pass");
    await expect(ipad.getByText(/Refunded pass/)).toBeVisible();
    await click(creator,"Refresh status");
    await expect(creator.getByText(/1 qualifying visits · 1 accepted orders · 1 pickups/)).toBeVisible();
    await expect(creator.getByText("$1.50 · recorded")).toBeVisible();
  }finally{
    server.kill();await Promise.all([ipad.close(),creator.close(),studio.close()]);
  }
});
