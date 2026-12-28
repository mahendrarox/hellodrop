import {checkPhoneLayouts,expectClockBesidePickup} from "./feed-clock-position";
import {test,expect,type Page} from "@playwright/test";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {once} from "node:events";
import {createHash,randomBytes} from "node:crypto";

import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {basename,join} from "node:path";
import {tmpdir} from "node:os";
import {PGlite} from "@electric-sql/pglite";
import {instant} from "../../lib/drops/setup";
import {earlierTray} from "../next-test-fixture";
import {seed,scope} from "../connected-fixture";

test("[#460 RD-01] [#460 RD-02] [#453 RD-02] [#451 RD-02] D-54 T-104 [#449 RD-01] [#447 RD-01] [#447 RD-02] [#447 RD-03] R-1 R-20 S-3 T-73 D-1 C-6 C-11 T-5 X-1 X-8 T-33 approved Studio Drop through separate pickup",async({browser})=>{
  const dir=mkdtempSync(join(tmpdir(),"hd-test-"));
  const db=new PGlite(dir);
  // Tomorrow at 4 PM Central always falls inside the 48-hour timer window.
  const day=new Date(Date.now()+86400000).toISOString().slice(0,10);
  const occasion="Game Day · Feeds 4";
  const id=await seed(db,day,"32","current",occasion,true);
  const prior=await earlierTray(db,id);
  await prior.upgrade("up");
  await prior.next();
  await db.close();
  test.setTimeout(150000);
  const probe=createServer().listen(0,"127.0.0.1");await once(probe,"listening");
  const address=probe.address();if(!address||typeof address==="string")throw Error();
  await new Promise<void>(resolve=>probe.close(()=>resolve()));
  const origin="http://127.0.0.1:"+address.port;
  const codes=Array.from({length:3},()=>randomBytes(20).toString("base64url"));
  const signingKey=randomBytes(32).toString("hex");
  // Advance only the restarted test process to 30 minutes before pickup,
  // after the claim cutoff. No clock override exists in the application.
  const clock=join(dir,"after-cutoff.cjs");
  const offset=instant(day,"17:30")!-Date.now();
  writeFileSync(clock,"const wall=Date.now;Date.now=()=>wall()+"+offset+";");
  const start=(afterCutoff=false)=>spawn(process.execPath,[...(afterCutoff?["--require",clock]:[]),"node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(address.port)],{
    stdio:"inherit",env:{PATH:process.env.PATH,NODE_ENV:"production",NEXT_TELEMETRY_DISABLED:"1",
      HELLODROP_STAGING:"1",HELLODROP_ENV:"staging",LIVE_PAYMENTS:"off",HELLODROP_ALLOW_SMS:"false",HD_PILOT:"1",HD_LOOPBACK_TEST:"1",HD_CUSTOMER_REHEARSAL_V2:"1",
      HD_SMS_PREVIEW:"1",HD_STUDIO_RUN:id+":2",HD_STUDIO_SETUP:"1",HD_TEST_DIRECTORY:basename(dir),
      HD_ACCESS_DIGESTS:codes.map(code=>createHash("sha256").update(code).digest("hex")).join("."),
      HD_REHEARSAL_KEY:signingKey,NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1",HELLODROP_PRODUCTION_SUPABASE_REF:"productionref"}
  });
  let server=start();
  const buyer=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:"reduce"});
  const staff=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  buyer.setDefaultTimeout(15000);staff.setDefaultTimeout(15000);
  const sign=async(p:Page,i:number)=>{await p.getByLabel("Staging password").fill(codes[i]);await p.getByRole("button",{name:"Sign in"}).click();};
  const click=(p:Page,name:string)=>p.getByRole("button",{name,exact:true}).click();
  const link=origin+"/prosper/saffron-table/biryani-test-tray";
  const api=origin+"/api/simulation?run=studio";
  const post=(p:Page,data:object)=>p.request.post(api,{headers:{origin},data});
  const ready=()=>expect.poll(()=>fetch(link).then(r=>r.status).catch(()=>0),{timeout:30000}).toBe(200);
  try{
    await ready();
    expect((await post(buyer,{action:"offer"})).ok()).toBe(false);
    // The staging proxy serves a login page at the original URL. Even
    // social crawlers must not receive the dish, occasion or image metadata.
    const anonymous=await buyer.request.get(link,{headers:{"User-Agent":"Twitterbot/1.0"},maxRedirects:0});
    expect(anonymous.status()).toBe(200);
    const html=await anonymous.text();
    expect(html).toContain("Staging password");
    expect(html).not.toContain(occasion);
    expect(html).not.toMatch(/Biryani Test Tray|og:title|og:image|twitter:image/i);
    expect((await buyer.request.get(api+"&media=poster")).ok()).toBe(false);
    await buyer.goto(link);
    await expect(buyer).toHaveTitle("HelloDrop · Private staging");
    await expect(buyer.locator('meta[property^="og:"]')).toHaveCount(0);
    await sign(buyer,0);
    const slide=buyer.locator('[data-active="true"]');
    const claim=slide.getByRole("button",{name:"Claim for $32"});
    await expect(claim).toBeEnabled({timeout:25000});
    await expect(slide.getByTestId("p1a-name")).toHaveText("Biryani Test Tray");
    await expect(slide.getByTestId("p1a-fact")).toHaveText("20 left");
    const clip=await buyer.request.get(api+"&media=video");
    expect(clip.status()).toBe(200);
    expect(clip.headers()["content-type"]).toContain("video/mp4");
    await checkPhoneLayouts(buyer);
    await expect(slide.getByTestId("drop-occasion")).toHaveText(occasion);
    await expect(buyer.locator('meta[property="og:title"]')).toHaveAttribute("content",occasion+" · Biryani Test Tray at Saffron Table");
    await slide.getByTestId("p1a-quiet").click();
    const sheet=buyer.getByRole("dialog");
    await expect(sheet.locator(".drop-occasion")).toHaveText(occasion);
    await expect(sheet.getByTestId("p1b-name")).toHaveText("Biryani Test Tray");
    await buyer.getByTestId("p1b-handle").click();
    const media=api+"&media=poster";
    expect((await buyer.request.get(media)).ok()).toBe(true);
    expect((await post(buyer,{action:"staff"})).status()).toBe(403);
    const offer=await (await post(buyer,{action:"offer"})).json();
    expect(offer.limit).toBe(2);
    expect(JSON.stringify(offer)).not.toMatch(/commission|newPay|remitter|hd_studio/);
    expect((await post(buyer,{action:"hold",phone:"2025550100",version:offer.version,units:3})).status()).toBe(409);
    await buyer.goto(origin+"/prosper");
    await expect(buyer.getByRole("button",{name:"Test Tray",exact:true})).toBeVisible();
    await buyer.goto(link);
    await claim.click();
    await click(buyer,"Add one");
    await expect(buyer.getByRole("button",{name:"Add one"})).toBeDisabled();
    await click(buyer,"Pay $64.00");
    await click(buyer,"Confirm test payment · $64.00");
    await buyer.getByText("Text preview · Nothing sent",{exact:true}).click();
    await expect(buyer.getByTestId("buyer-text-preview")).toContainText("Paid for 2 x Biryani Test Tray at Saffron Table");
    await expect(buyer.getByTestId("kitchen-text-preview")).toHaveCount(0);
    const code=await buyer.getByTestId("pickup-code").textContent();
    expect(code).toMatch(/^\d{4}$/);
    await buyer.getByAltText("Pickup QR code").evaluate((el:HTMLImageElement)=>el.decode());
    const reference=await buyer.getByText(/^Order [a-f0-9]{8}$/).textContent();
    const pass=(await (await post(buyer,{action:"offer"})).json()).receipt;
    // A second signed-in browser represents the same pass before logout.
    // Signing out there must leave the original browser and paid order intact.
    const second=await browser.newPage({storageState:await buyer.context().storageState()});
    try{
      await second.goto(link);
      await expect(second.getByRole("button",{name:"View my pass"})).toBeVisible();
      const logout=await second.request.post(origin+"/access",{headers:{origin},form:{action:"logout"},maxRedirects:0});
      expect(logout.status()).toBe(303);
      expect((await second.context().cookies()).some(c=>c.name==="hd-studio-buyer")).toBe(false);
      expect((await post(second,{action:"offer"})).status()).toBe(401);
      await second.goto(link);await sign(second,0);
      await expect(second.getByRole("button",{name:"Claim for $32"})).toBeEnabled();
      await expect(second.getByRole("button",{name:"View my pass"})).toHaveCount(0);
      const fresh=await (await post(second,{action:"offer"})).json();
      expect(fresh.receipt).toBeNull();
      expect(fresh.passSms).toBeUndefined();
      expect(JSON.stringify(fresh)).not.toContain(pass.reference);
    }finally{await second.close();}
    await buyer.getByLabel("Close checkout").click();
    const viewPass=slide.getByRole("button",{name:"View my pass"});
    await expect(viewPass).toBeVisible();
    await checkPhoneLayouts(buyer);
    await buyer.reload();
    await expect(viewPass).toBeVisible();
    await expectClockBesidePickup(buyer);
    await buyer.goto("about:blank");
    async function stop(){
      const done=once(server,"exit");server.kill();await done;
    }
    const reopen=async()=>{
      await buyer.goto(origin+"/prosper");
      // These restarts deliberately close claims by time or by revision.
      await expect(viewPass).toBeVisible();
      await expect(slide.locator(".drop-clock")).toHaveCount(0);
      await click(buyer,"View my pass");
      await expect(buyer.getByTestId("pickup-code")).toHaveText(code!);
      await buyer.goto("about:blank");
    };
    await stop();
    server=start(true);await ready();
    const kitchen=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    try{
      await kitchen.goto(origin+"/pickup");await sign(kitchen,1);
      await kitchen.getByText("Kitchen text preview · Nothing sent",{exact:true}).click({timeout:25000});
      await expect(kitchen.getByTestId("kitchen-text-preview")).toContainText("Final count: 2 x Biryani Test Tray");
      await expect(kitchen.getByTestId("buyer-text-preview")).toHaveCount(0);
    }finally{await kitchen.close();}
    await reopen();
    await stop();
    const edit=new PGlite(dir);
    try{
      await edit.query("SELECT hd_studio.save_draft($1,$2,2,$3)",[scope,id,JSON.stringify({price:"34"})]);
    }finally{await edit.close();}
    server=start();await ready();
    await reopen();
    await staff.goto(origin+"/pickup");await sign(staff,1);
    await expect(staff.getByText(/2 × Biryani Test Tray/)).toContainText(reference!,{timeout:20000});
    expect((await staff.request.get(media)).ok()).toBe(false);
    expect((await post(staff,{action:"offer"})).status()).toBe(403);
    const scan={action:"check",method:"scan",code:pass.code,simulatePickup:true};
    expect((await (await post(staff,{...scan,simulatePickup:false})).json()).error).toBe("window");
    const result=await (await post(staff,scan)).json();
    const switched=await post(staff,{action:"redeem",id:result.id,selection:result.selection,method:"scan",simulatePickup:false});
    expect((await switched.json()).error).toBe("selection");
    expect(result.id.slice(-8)).toBe(pass.reference);
    expect(result.pickupCode).toBe(code);
    expect((await post(staff,{action:"redeem",id:result.id,simulatePickup:true})).status()).toBe(409);
    await staff.getByLabel(/Simulate pickup/).check();
    const lookup=async()=>{for(const digit of code!)await click(staff,digit);};
    await lookup();await click(staff,"Hand over");
    await expect(staff.getByText(/Pickup confirmed/)).toBeVisible();
    await lookup();
    await expect(staff.getByText(/Already picked up/)).toBeVisible();
    expect((await (await post(staff,scan)).json()).error).toBe("used");
    await buyer.goto(link);
    await click(buyer,"View my pass");
    await expect(buyer.getByText("Picked up",{exact:true})).toBeVisible();
    await expect(buyer.getByTestId("buyer-text-preview")).toHaveCount(0);
    await buyer.goto(origin+"/prosper/saffron-table/biryani");
    await expect(slide.getByTestId("p1a-name")).toHaveText("Biryani Family Tray");
    await expect(claim).toBeEnabled();
  }finally{
    await buyer.close();await staff.close();
    if(server.exitCode===null&&server.signalCode===null){const done=once(server,"exit");server.kill();await done;}
    rmSync(dir,{recursive:true,force:true});
  }
});
