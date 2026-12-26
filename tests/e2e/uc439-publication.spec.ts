import {test,expect,type Page} from "@playwright/test";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {once} from "node:events";
import {createHash,randomBytes,randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import {empty} from "../../lib/drops/setup";

for(const enabled of [false,true])test("[#439 RD-01] [#439 RD-02] [#439 RD-03] R-1 R-20 O-9 S-3 D-1 T-73 T-33 T-5 local two-gate publication "+(enabled?"on":"off"),async({browser,page})=>{
  test.setTimeout(120000);
  const probe=createServer().listen(0,"127.0.0.1");
  await once(probe,"listening");
  const addr=probe.address();
  if(!addr||typeof addr==="string")throw Error();
  await new Promise<void>(resolve=>probe.close(()=>resolve()));
  const origin="http://127.0.0.1:"+addr.port;
  const codes=Array.from({length:4},()=>randomBytes(20).toString("base64url"));
  const digest=(code:string)=>createHash("sha256").update(code).digest("hex");
  const restaurant="Saffron Table";
  const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(addr.port)],{
    stdio:"inherit",env:{PATH:process.env.PATH,NODE_ENV:"production",NEXT_TELEMETRY_DISABLED:"1",
      HELLODROP_STAGING:"1",HELLODROP_ENV:"staging",LIVE_PAYMENTS:"off",HELLODROP_ALLOW_SMS:"false",HD_LOOPBACK_TEST:"1",
      HD_STUDIO_SETUP:"1",HD_LOCAL_PUBLISH:enabled?"1":"0",HD_LOCAL_RESTAURANT:restaurant,HD_LOCAL_FOUNDER_DIGEST:digest(codes[3]),
      HD_ACCESS_DIGESTS:codes.slice(0,3).map(digest).join("."),HD_REHEARSAL_KEY:randomBytes(32).toString("hex"),
      NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1",HELLODROP_PRODUCTION_SUPABASE_REF:"productionref"}
  });
  const chef=await browser.newPage({viewport:{width:390,height:844}});
  const buyer=await browser.newPage({viewport:{width:390,height:844}});
  const login=async(p:Page,path:string,index:number)=>{
    await p.goto(origin+path);
    await p.getByLabel("Staging password").fill(codes[index]);
    await p.getByRole("button",{name:"Sign in"}).click();
    await expect(p.getByLabel("Staging password")).toHaveCount(0);
  };
  const api=origin+"/api/local-drops?role=", drafts=origin+"/api/studio-drafts";
  const id=randomUUID();
  const submit=(p:Page,role:string,action:string,revision=1,code?:string)=>
    p.request.post(api+role,{headers:{origin},data:{id,revision,action,code}});
  try{
    await expect.poll(()=>fetch(origin+"/local-feed").then(r=>r.status).catch(()=>0),{timeout:30000}).toBe(200);
    await login(page,"/studio/drops/setup",2);
    await login(chef,"/pickup/review",1);
    await login(buyer,"/local-feed",0);
    if(!enabled){
      await expect(page.getByText("Send to restaurant")).toBeDisabled();
      await expect(chef.getByText(/This page could not be found/)).toBeVisible();
      await expect(buyer.getByText(/This page could not be found/)).toBeVisible();
      expect((await submit(page,"studio","submit")).status()).toBe(403);
      expect((await buyer.request.get(api+"customer")).status()).toBe(403);
      return;
    }
    const poster=(await (await page.request.put(drafts,{headers:{origin,"Content-Type":"image/webp"},data:readFileSync("public/feed-preview/biryani.webp")})).json()).id;
    const draft={...empty,restaurant,poster,name:"Biryani Family Tray",contents:"Biryani with raita",contains:["Milk"],feeds:"4",
      price:"32",stock:"20",unit:"tray",plural:"trays",limit:"2",tax:"8.25",commission:"15",
      address:"123 Sample Way",city:"Prosper",phone:"2145550100",date:"2099-07-04",start:"18:00",end:"20:00",
      prep:"60",opens:"2020-01-01T09:00"};
    const save=async(revision:number,price:string)=>expect((await page.request.post(drafts,{headers:{origin},data:{id,revision,draft:{...draft,price}}})).ok()).toBe(true);
    await save(0,"32");
    const open=()=>page.goto(origin+"/studio/drops/setup?draft="+id);
    await open();
    const image=api+"customer&media="+poster;
    await expect(buyer.getByText("No live Drops")).toBeVisible();
    expect((await buyer.request.get(image)).status()).toBe(404);
    expect((await chef.request.get(drafts,{maxRedirects:0})).ok()).toBe(false);
    expect((await submit(buyer,"restaurant","confirm")).status()).toBe(403);
    expect((await submit(chef,"restaurant","confirm")).status()).toBe(409);
    expect((await submit(page,"studio","confirm")).status()).toBe(403);
    expect((await submit(page,"studio","publish",1,codes[3])).status()).toBe(409);
    await page.getByText("Send to restaurant").click();
    await expect(page.getByText(/Waiting for restaurant/)).toBeVisible();
    await chef.getByText("Refresh",{exact:true}).click();
    await expect(chef.getByText("Confirm version 1")).toBeVisible();
    expect((await submit(page,"studio","publish",1,codes[3])).status()).toBe(409);
    await save(1,"33");
    await chef.getByText("Confirm version 1").click();
    await expect(chef.getByRole("alert").filter({hasText:"This version cannot be confirmed"})).toBeVisible();
    await expect(chef.getByText("Confirm version 1")).toBeDisabled();
    await open();
    await page.getByText("Send to restaurant").click();
    await expect(page.getByText(/Waiting for restaurant/)).toBeVisible();
    await chef.getByText("Refresh",{exact:true}).click();
    await expect(chef.getByText(/20 trays at .33/)).toBeVisible();
    const confirm=chef.getByRole("button",{name:"Confirm version 2"});
    await chef.route(api+"restaurant",route=>route.request().method()==="POST"
      ? route.fulfill({status:503,json:null}) : route.continue(),{times:1});
    await confirm.click();
    await expect(chef.getByRole("alert").filter({hasText:"Confirmation failed"})).toBeVisible();
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(chef.getByText(/Waiting for founder/)).toBeVisible();
    expect(await (await buyer.request.get(api+"customer")).json()).toEqual([]);
    expect((await submit(page,"studio","publish",2,codes[2])).status()).toBe(403);
    expect((await submit(chef,"restaurant","publish",2,codes[3])).status()).toBe(403);
    await page.getByText("Refresh approvals").click();
    await page.getByLabel("Founder code").fill(codes[3]);
    await page.getByText("Approve and publish v2").click();
    await expect(page.getByText(/Published locally/)).toBeVisible();
    await buyer.reload();
    await expect(buyer.getByTestId("p1a-price")).toHaveText("$33");
    await expect(buyer.getByTestId("p1a-action")).toBeDisabled();
    const data=await (await buyer.request.get(api+"customer")).text();
    expect(data).not.toMatch(/commission|refundStripe|2145550100|newRate|feeMode|remitter|draft"/);
    expect((await buyer.request.get(image)).ok()).toBe(true);
    await buyer.getByTestId("p1a-quiet").click();
    await buyer.getByRole("dialog").locator("summary").filter({hasText:"What you get"}).click();
    await expect(buyer.getByTestId("p1b-includes").getByText("Biryani with raita",{exact:true})).toBeVisible();
    await save(2,"34");
    expect((await submit(page,"studio","publish",2,codes[3])).status()).toBe(409);
    expect((await submit(page,"studio","publish",3,codes[3])).status()).toBe(409);
    expect((await buyer.request.get(image)).status()).toBe(404);
    await buyer.reload();
    await expect(buyer.getByText("No live Drops")).toBeVisible();
  }finally{server.kill();await chef.close();await buyer.close();}
});
