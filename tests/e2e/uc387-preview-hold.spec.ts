import {test,expect} from "@playwright/test";
import {spawn} from "node:child_process";
import {randomBytes} from "node:crypto";
import {createServer} from "node:net";
import {once} from "node:events";
import {previewCluster} from "../unit/preview-cluster";

test("[#387 RD-03] [#387 RD-02] D-19 C-1 T-12 T-21 T-26 T-42 Prosper feed to shared hold on two browsers",async({page,browser})=>{
  test.setTimeout(90000);
  const db=await previewCluster();
  try {
    await db.approve();
    const probe=createServer().listen(0,"127.0.0.1");
    await once(probe,"listening");
    const address=probe.address();
    if(!address || typeof address==="string") throw new Error("Port unavailable");
    await new Promise<void>(resolve=>probe.close(()=>resolve()));
    const port=String(address.port);
    const origin="http://127.0.0.1:"+port;
    // Reuse the production build, with a fresh process and a private cluster.
    const app=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",port],{
      stdio:"inherit",env:{NODE_ENV:"production",PATH:process.env.PATH,PORT:port,NEXT_TELEMETRY_DISABLED:"1",
        HELLODROP_ENV:"staging",HELLODROP_ALLOW_SMS:"false",LIVE_PAYMENTS:"off",CLAIMS_PAUSED:"off",
        HELLODROP_SHARED_HOLDS:"on",HELLODROP_PREVIEW_SOCKET:db.root,
        NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1",HELLODROP_PRODUCTION_SUPABASE_REF:"syntheticprod",
        HELLODROP_PREVIEW_SIGNING_KEY:randomBytes(32).toString("hex")}
    });
    try {
      await expect.poll(async()=>fetch(origin+"/api/version").then(r=>r.status).catch(()=>0),{timeout:20000}).toBe(200);
      await page.goto(origin+"/prosper");
      const card=page.locator('[data-stock="card"]');
      await expect(card).toHaveText("5 left");
      await expect(page.locator("main")).not.toContainText(/@marco|5 MB|Earnings|cashier|test order/i);
      await page.getByRole("button",{name:"Reserve for $25.00"}).click();
      const sheet=page.getByRole("dialog");
      await expect(sheet).toContainText(/20\d\d.*[AP]M.*C[DS]T.*Restaurant pickup/);
      await expect(sheet.getByRole("img")).toHaveAttribute("src","/feed-preview/hellodrop.jpg");
      await expect(sheet.locator("[data-stock]")).toHaveText("5 left");
      for(let i=0;i<3;i++)await sheet.getByRole("button",{name:"More"}).click();
      await expect(sheet.getByRole("button",{name:"More"})).toBeDisabled();
      await sheet.getByLabel("Mobile number").fill("202-555-0100");
      await sheet.getByRole("button",{name:"Hold for 5 minutes"}).click();
      await expect(sheet).toContainText("4 held for $100.00");
      await sheet.getByRole("button",{name:"Close"}).click();
      await expect(card).toHaveText("1 left");
      await page.getByRole("button",{name:/1 restaurant/}).click();
      await expect(sheet.locator("[data-stock]")).toHaveText("1 left");
      await sheet.getByRole("button",{name:"Close"}).click();
      await page.reload();
      await expect(page.getByRole("button",{name:"View hold"})).toBeVisible();
      const other=await browser.newPage({viewport:{width:390,height:780}});
      try {
        await other.goto(origin+"/prosper");
        await expect(other.locator('[data-stock="card"]')).toHaveText("1 left");
        await other.getByRole("button",{name:"Reserve for $25.00"}).click();
        await expect(other.getByRole("dialog")).toContainText("Quantity: 1");
        await other.getByLabel("Mobile number").fill("2025550100");
        await other.getByRole("button",{name:"Hold for 5 minutes"}).click();
        await expect(other.getByRole("dialog").getByRole("alert")).toContainText("already open");
        await other.getByLabel("Mobile number").fill("2025550101");
        await other.getByRole("button",{name:"Hold for 5 minutes"}).click();
        await expect(other.getByRole("dialog")).toContainText("1 held for $25.00");
        await page.reload();
        await expect(card).toHaveText("All being claimed");
        await db.query("update hd_inventory.checkout_control set paused=true");
        await page.reload();
        await expect(page.locator("main")).toContainText("couldn’t confirm availability");
        await expect(page.getByRole("button",{name:/Reserve|View hold/})).toHaveCount(0);
      } finally {await other.close();}
    } finally {
      if(app.exitCode===null && !app.signalCode) { const exited=once(app,"exit");app.kill();await exited; }
    }
  } finally {db.close();}
});
