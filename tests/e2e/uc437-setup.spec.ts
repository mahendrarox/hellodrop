import {test,expect} from "@playwright/test";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {once} from "node:events";
import {createHash,randomBytes} from "node:crypto";

for(const enabled of [false,true]) test("[#437 RD-01] [#437 RD-02] [#437 RD-03] S-3 X-7 T-33 R-1 T-5 Studio draft "+(enabled?"on":"off"),async({page},info)=>{
  test.setTimeout(60000);
  const probe=createServer().listen(0,"127.0.0.1");
  await once(probe,"listening");
  const address=probe.address();
  if(!address||typeof address==="string")throw Error();
  await new Promise<void>(resolve=>probe.close(()=>resolve()));
  const origin="http://127.0.0.1:"+address.port;
  const codes=Array.from({length:3},()=>randomBytes(20).toString("base64url"));
  const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(address.port)],{
    stdio:"inherit",env:{PATH:process.env.PATH,NODE_ENV:"production",NEXT_TELEMETRY_DISABLED:"1",
      HELLODROP_STAGING:"1",HELLODROP_ENV:"staging",LIVE_PAYMENTS:"off",HELLODROP_ALLOW_SMS:"false",HD_LOOPBACK_TEST:"1",
      HD_STUDIO_SETUP:enabled?"1":"0",
      HD_ACCESS_DIGESTS:codes.map(code=>createHash("sha256").update(code).digest("hex")).join("."),
      HD_REHEARSAL_KEY:randomBytes(32).toString("hex"),NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1",HELLODROP_PRODUCTION_SUPABASE_REF:"productionref"}
  });
  const target=origin+"/studio/drops/setup";
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  const field=(name:string)=>page.getByLabel(name,{exact:true});
  try{
    if(info.project.name==="mobile-chromium")await page.setViewportSize({width:390,height:844});
    await expect.poll(()=>fetch(target).then(r=>r.status).catch(()=>0),{timeout:30000}).toBe(200);
    await page.goto(target);
    await expect(page.getByRole("heading",{name:"Studio"})).toBeVisible();
    await field("Staging password").fill(codes[0]);
    await button("Sign in").click();
    await expect(page.getByRole("alert")).toBeVisible();
    await field("Staging password").fill(codes[2]);
    await button("Sign in").click();
    const title=page.getByRole("heading",{name:"Set up a Drop"});
    if(!enabled){
      await expect(page.getByText("This page could not be found.",{exact:false})).toBeVisible();
      await expect(title).toHaveCount(0);
      await page.goto(origin+"/studio/drops");
      await expect(page.getByRole("link",{name:"Set up a Drop"})).toHaveCount(0);
      return;
    }
    await expect(title).toBeVisible();
    await page.goto(origin+"/studio/drops");
    await page.getByRole("link",{name:"Set up a Drop"}).click();
    await expect(title).toBeVisible();
    await expect(page.locator("section")).toHaveCount(4);
    const fits=async()=>expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    await fits();
    await button("Continue").click();
    await expect(page.locator("main").getByRole("alert")).toContainText("restaurant");
    await field("Restaurant").fill("Test Kitchen");
    await field("Drop name").fill("Taco Family Box");
    await field("What’s included").fill("12 tacos, 16 oz rice and two salsas");
    await field("Feeds (people)").fill("4");
    await button("Milk").click();
    await button("None declared").click();
    await expect(button("Milk")).toHaveAttribute("aria-pressed","false");
    await button("Wheat").click();
    await button("Continue").click();
    await field("Price ($)").fill("25");
    await field("Batch size").fill("20");
    await field("One unit").fill("box");
    await field("More than one").fill("boxes");
    await button("2").click();
    await button("Continue").click();
    await field("Pickup date").fill("2099-07-04");
    await field("From").fill("18:00");
    await field("Until").fill("20:00");
    await field("Prep time (minutes)").fill("30");
    await field("Pickup phone").fill("2145550100");
    await expect(page.getByRole("complementary")).toContainText("5:15 PM");
    await fits();
    await button("Continue").click();
    await field("Tax rate (%)").fill("8.25");
    await button("Included").click();
    await expect(button("Send to restaurant")).toBeDisabled();
    await button("Preview checkout").click();
    const dialog=page.getByRole("dialog");
    await expect(dialog).toContainText("$25.00");
    await dialog.getByRole("button",{name:"2"}).click();
    await expect(dialog).toContainText("$50.00");
    await expect(dialog).toContainText("2 boxes");
    await fits();
    await button("Close").click();
    await page.getByRole("button",{name:/How it is sold/}).click();
    await button("1").click();
    await button("Preview checkout").click();
    await expect(dialog).toContainText("$25.00");
    await expect(dialog.getByText("Quantity")).toHaveCount(0);
  } finally {server.kill();}
});
