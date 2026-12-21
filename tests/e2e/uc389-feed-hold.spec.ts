import {test,expect} from "@playwright/test";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {createServer} from "node:net";

test("[#389 RD-01] [#389 RD-02] [#389 RD-03] D-19 D-53 C-7 C-8 T-8 T-95 T-104 T-12 T-20 T-21 T-26 T-42 original Prosper feed through a shared hold",async({page,browser})=>{
  test.setTimeout(120000);
  const probe=createServer().listen(0,"127.0.0.1");
  await once(probe,"listening");
  const address=probe.address();
  if(!address||typeof address==="string")throw Error("Port unavailable");
  await new Promise<void>(resolve=>probe.close(()=>resolve()));
  const origin="http://127.0.0.1:"+address.port;
  const app=spawn(process.execPath,["--import","tsx","scripts/direct-checkout/feed.ts"],{
    stdio:"inherit",env:{PATH:process.env.PATH,NODE_ENV:"production",NEXT_TELEMETRY_DISABLED:"1",
      HELLODROP_ENV:"staging",LIVE_PAYMENTS:"off",HELLODROP_ALLOW_SMS:"false",CLAIMS_PAUSED:"off",
      SITE:origin,HELLODROP_FEED_HOLD:"isolated",NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1",
      HELLODROP_PRODUCTION_SUPABASE_REF:"syntheticprod"}
  });
  try{
    await expect.poll(()=>fetch(origin+"/offer").then(r=>r.status).catch(()=>0),{timeout:50000}).toBe(200);
    const slide=page.locator('[data-testid=p1a-slide][data-active=true]');
    const fact=slide.getByTestId("p1a-fact");
    const dialog=page.getByRole("dialog");
    let holds=0;
    page.on("request",r=>{if(r.url()===origin+"/hold")holds++});
    await page.goto(origin+"/prosper");
    await expect(fact).toHaveText("9 left");
    await expect(page.getByTestId("logo-droplet")).toBeVisible();
    await expect(page.locator(".cuisine-all")).toHaveAttribute("aria-pressed","true");
    await expect(page.getByTestId("p1a-slide")).toHaveCount(5);
    await page.getByRole("button",{name:"Pizza",exact:true}).click();
    await expect(slide.getByTestId("p1a-action")).toBeDisabled();
    await page.getByRole("button",{name:"Indian",exact:true}).click();
    await expect(fact).toHaveText("9 left");
    await slide.getByTestId("p1a-action").click();
    await expect(dialog).toHaveAccessibleName("Checkout");
    await expect(dialog.getByText("Total $32 · No fees")).toBeVisible();
    await dialog.getByRole("button",{name:"Back to videos"}).click();
    await expect(page.getByRole("button",{name:"Indian",exact:true})).toHaveAttribute("aria-pressed","true");
    await slide.getByTestId("p1a-quiet").click();
    await expect(dialog).toContainText("9 left");
    await dialog.getByTestId("p1b-action").click();
    await expect(dialog).toHaveAccessibleName("Checkout");
    await expect(dialog.locator('img[src="/feed-preview/hellodrop.jpg"]')).toBeVisible();
    await expect(dialog).not.toContainText(/@marco|cashier|earnings|5 MB|simulat/i);
    expect(holds).toBe(0);
    for(let i=0;i<3;i++)await dialog.getByRole("button",{name:"Add one"}).click();
    await expect(dialog).toContainText("Total $128");
    await dialog.getByLabel("Mobile number").fill("202-555-0100");
    await dialog.getByRole("button",{name:"Hold for 5 minutes"}).click();
    await expect(dialog).toContainText("4 held for $128");
    await dialog.getByRole("button",{name:"Close checkout"}).click();
    await expect(fact).toHaveText("5 left");
    await page.locator(".restaurant-picker").click();
    await expect(dialog.locator('[aria-current="true"]')).toContainText("5 left");
    await dialog.getByRole("button",{name:"Close restaurants"}).click();
    await page.reload();
    await expect(slide.getByTestId("p1a-action")).toHaveText("View hold");
    const other=await browser.newPage({viewport:{width:390,height:844}});
    try{
      await other.goto(origin+"/prosper");
      await expect(other.locator('[data-active=true] [data-testid=p1a-fact]')).toHaveText("5 left");
      await other.getByRole("button",{name:"Reserve for $32"}).click();
      const phone=other.getByLabel("Mobile number");
      await phone.fill("2025550100");
      await other.getByRole("button",{name:"Hold for 5 minutes"}).click();
      await expect(other.getByRole("dialog").getByRole("alert")).toContainText("already open");
      await expect(other.getByRole("dialog")).not.toContainText("4 held");
      await phone.fill("2025550101");
      await other.getByRole("button",{name:"Hold for 5 minutes"}).click();
      await expect(other.getByRole("dialog")).toContainText("1 held for $32");
      await page.reload();
      await expect(fact).toHaveText("4 left");
      await page.route("**/offer",r=>r.fulfill({status:503,json:{error:"unavailable"}}));
      await page.reload();
      await expect(fact).toHaveText("Unavailable");
      await expect(slide.getByTestId("p1a-action")).toHaveText("Check again");
    }finally{await other.close();}
  }finally{
    if(app.exitCode===null&&!app.signalCode){const exit=once(app,"exit");app.kill();await exit;}
  }
});
