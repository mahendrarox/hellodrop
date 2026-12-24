import {confirmLinkPath} from "../../lib/drops/gates";
import {test,expect,type Page} from "@playwright/test";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {once} from "node:events";
import {createHash,randomBytes} from "node:crypto";

test("[#397 RD-01] [#397 RD-02] [#397 RD-03] X-7 X-13 S-3 T-33 T-42 T-117 private staging from mobile login to tablet pickup",async({page,browser})=>{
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
      HELLODROP_STAGING:"1",HELLODROP_ENV:"staging",LIVE_PAYMENTS:"off",HELLODROP_ALLOW_SMS:"false",HD_LOOPBACK_TEST:"1",
      HD_ACCESS_DIGESTS:codes.map(code=>createHash("sha256").update(code).digest("hex")).join("."),
      HD_REHEARSAL_KEY:randomBytes(32).toString("hex"),NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1",HELLODROP_PRODUCTION_SUPABASE_REF:"productionref"}
  });
  const ipad=await browser.newPage({viewport:{width:820,height:1180},hasTouch:true});
  const login=async(p:Page,i:number)=>{
    await p.getByLabel("Staging password").fill(codes[i]);
    await p.getByRole("button",{name:"Sign in"}).click();
  };
  const action=async(p:Page,action:string)=>p.request.post(origin+"/api/simulation",{headers:{Origin:origin},data:{action}});
  try{
    await expect.poll(()=>fetch(origin+"/prosper").then(r=>r.status).catch(()=>0),{timeout:40000}).toBe(200);
    await page.goto(origin+"/prosper");
    await expect(page.getByRole("heading",{name:"Customer"})).toBeVisible();
    await expect(page.getByText("Biryani Family Tray")).toHaveCount(0);
    expect((await action(page,"offer")).status()).toBe(401);
    expect((await page.request.post(origin+"/access",{form:{next:"/pickup",password:codes[1]}})).status()).toBe(403);
    await login(page,1);
    await expect(page.getByRole("alert")).toBeVisible();
    await login(page,0);
    const claim=page.getByRole("button",{name:"Claim for $32"});
    await expect(claim).toBeVisible();
    const session=(await page.context().cookies()).find(c=>c.name.endsWith("stage-customer"));
    expect(session?.httpOnly).toBe(true);
    expect(session!.expires-Date.now()/1000).toBeCloseTo(2592000,-2);
    await page.reload();
    await expect(claim).toBeVisible();
    expect((await action(page,"redeem")).status()).toBe(403);
    await claim.click();
    await page.getByRole("button",{name:"Pay $32.00"}).click();
    await page.getByRole("button",{name:/Confirm test payment/}).click();
    const pass=(await page.getByText(/^Pass code /).innerText()).split(" ").at(-1)!;
    await ipad.goto(origin+"/pickup");
    await expect(ipad.getByRole("heading",{name:"Restaurant pickup"})).toBeVisible();
    await login(ipad,1);
    await expect(ipad.getByRole("button",{name:"Scan QR code"})).toBeVisible();
    expect((await action(ipad,"hold")).status()).toBe(403);
    await ipad.getByLabel("Pass code").fill(pass);
    await ipad.getByRole("button",{name:"Check pass"}).click();
    await ipad.getByRole("button",{name:"Confirm pickup"}).click();
    await expect(page.getByRole("button",{name:"Claim again"})).toBeVisible({timeout:12000});
    await ipad.goto(origin+"/studio");
    await expect(ipad.getByLabel("Staging password")).toBeVisible();
    await login(ipad,2);
    await expect(ipad.getByRole("heading",{name:"Discover",exact:true})).toBeVisible();
    const video=origin+"/approved-video/haleem.webm";
    expect((await page.request.get(video)).status()).toBe(401);
    expect((await ipad.request.get(video)).status()).toBe(200);
    await ipad.goto(origin+"/studio/drops");
    await ipad.getByTestId("llm-instruction").fill("Make Haleem for Friday");
    await ipad.getByTestId("llm-create").click();
    await expect(ipad.getByTestId("drop-card")).toHaveCount(1);
    const preview=confirmLinkPath(await ipad.evaluate(()=>JSON.parse(localStorage.getItem("hellodrop.drops.v1")!)[0]));
    await ipad.getByTestId("open-customer").click();
    await expect(ipad.getByTestId("customer-page")).toContainText("Haleem");
    await ipad.goto(origin+preview);
    await expect(ipad.getByTestId("confirm-page")).toContainText("Haleem");
    await ipad.goto(origin+"/access");
    await ipad.getByRole("button",{name:"Sign out"}).click();
    for(const path of ["/studio","/pickup","/d/test",preview]){
      await ipad.goto(origin+path);
      await expect(ipad.getByLabel("Staging password")).toBeVisible();
    }
    expect((await action(ipad,"check")).status()).toBe(401);
    await login(ipad,2);
    await expect(ipad).toHaveURL(origin+preview);
    await expect(ipad.getByTestId("confirm-page")).toContainText("Haleem");
  }finally{
    server.kill();
    await ipad.close();
  }
});
