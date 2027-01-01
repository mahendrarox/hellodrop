import {test,expect} from "@playwright/test";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {once} from "node:events";
import {createHash,randomBytes,randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import {empty} from "../../lib/drops/setup";

for(const mode of ["missing","expired","valid","practice pickup","practice dine-in"])test((mode.startsWith("practice")?"[#562 RD-02] T-73 T-74 ":"")+"[#445 RD-01] [#445 RD-02] [#445 RD-03] R-20 S-3 D-1 C-6 C-11 X-1 X-8 T-5 T-33 private Studio test of one saved revision · "+mode,async({page})=>{
  const id=randomUUID();
  await page.setViewportSize({width:390,height:844});
  test.setTimeout(120000);
  const probe=createServer().listen(0,"127.0.0.1");
  await once(probe,"listening");
  const addr=probe.address();
  if(!addr||typeof addr==="string")throw Error();
  await new Promise<void>(resolve=>probe.close(()=>resolve()));
  const origin="http://127.0.0.1:"+addr.port;
  const codes=Array.from({length:3},()=>randomBytes(20).toString("base64url"));
  const digest=(code:string)=>createHash("sha256").update(code).digest("hex");
  const restaurant="Saffron Table";
  const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(addr.port)],{
    stdio:"inherit",env:{PATH:process.env.PATH,NODE_ENV:"production",NEXT_TELEMETRY_DISABLED:"1",
      HELLODROP_STAGING:"1",HELLODROP_ENV:"staging",LIVE_PAYMENTS:"off",HELLODROP_ALLOW_SMS:"false",HD_LOOPBACK_TEST:"1",
      HD_STUDIO_SETUP:"1",...(mode==="missing"?{}:{HD_STUDIO_TRIAL:id+":2"}),
      HD_ACCESS_DIGESTS:codes.slice(0,3).map(digest).join("."),HD_REHEARSAL_KEY:randomBytes(32).toString("hex"),
      NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1",HELLODROP_PRODUCTION_SUPABASE_REF:"productionref"}
  });
  const drafts=origin+"/api/studio-drafts";
  const trial=origin+"/studio/drops/setup?draft="+id+"&test=2";
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  try{
    await expect.poll(()=>fetch(trial).then(r=>r.status).catch(()=>0),{timeout:30000}).toBe(200);
    await page.goto(trial);
    await expect(page.getByRole("heading",{name:"Studio"})).toBeVisible();
    await expect(page.getByTestId("p1a-action")).toHaveCount(0);
    await page.getByLabel("Staging password").fill(codes[2]);
    await button("Sign in").click();
    await expect(page.getByRole("heading",{name:"Set up a Drop"})).toBeVisible();
    const poster=(await (await page.request.put(drafts,{headers:{origin,"Content-Type":"image/webp"},data:readFileSync("public/feed-preview/biryani.webp")})).json()).id;
    const dine=mode==="practice dine-in";
    const draft={...empty,restaurant,poster,name:"Private Test Tray",contents:"Biryani with raita",contains:["Milk"],feeds:"4",
      price:"32",stock:"20",unit:"tray",plural:"trays",limit:"2",tax:"8.25",mode:dine?"added":"included",...(dine?{format:"dine_in"}:{}),commission:"15",
      address:"123 Sample Way",city:"Prosper",phone:"2145550100",date:mode==="expired"?"2022-07-04":"2099-07-04",start:"18:00",end:"20:00",
      prep:"60",opens:"2020-01-01T09:00"};
    const save=async(revision:number,price:string)=>expect((await page.request.post(drafts,{headers:{origin},data:{id,revision,draft:{...draft,price}}})).ok()).toBe(true);
    await save(0,"32");
    const edit=trial.split("&")[0];
    const link=page.getByRole("link",{name:/Test Claim and pickup/});
    await page.goto(edit);
    await expect(page.getByText("Saved locally · v1")).toBeVisible();
    await expect(link).toHaveCount(0);
    if(mode!=="missing"){
      await page.goto(trial);
      await expect(page.locator('p[role="alert"]')).toContainText("changed");
    }
    await save(1,"31");
    await page.goto(edit);
    await expect(page.getByText("Saved locally · v2")).toBeVisible();
    if(mode==="missing"||mode==="expired")await expect(link).toHaveCount(0);
    if(mode==="expired"){
      await page.goto(trial);
      await expect(page.locator('p[role="alert"]')).toContainText("changed");
      await expect(page.getByTestId("p1a-action")).toHaveCount(0);
      return;
    }
    if(mode==="valid")await expect(link).toHaveAttribute("href","?draft="+id+"&test=2");
    await button("Preview as live").click();
    const previewWrites:string[]=[];
    page.on("request",r=>{if(r.method()!=="GET"||r.url().includes("/api/simulation"))previewWrites.push(r.method());});
    await expect(page.getByTestId("p1a-action")).toBeEnabled();
    for(const width of [320,390,430]){
      await page.setViewportSize({width,height:844});
      await expect(page.getByTestId("p1a-action")).toHaveCSS("background-color","rgb(229, 9, 20)");
      await expect(page.getByTestId("p1a-action")).toHaveCSS("color","rgb(255, 255, 255)");
      await expect(page.getByTestId("p1a-action")).toHaveCSS("height","60px");
    }
    await page.getByTestId("p1a-quiet").click();
    await expect(page.getByTestId("p1b-action")).toBeEnabled();
    await page.getByTestId("p1b-action").click();
    await expect(page.getByRole("dialog").getByRole("button",{name:/^Pay /})).toBeDisabled();
    await expect(page.getByRole("dialog")).toContainText("Read-only estimate");
    expect(previewWrites).toEqual([]);
    if(mode==="missing"){
      await page.goto(trial);
      await expect(page.getByText(/This page could not be found/)).toBeVisible();
      return;
    }
    for(const url of [trial+"&test=2",trial+"&draft="+id,trial.replace("test=2","test=two")]){
      await page.goto(url);
      await expect(page.getByText(/This page could not be found/)).toBeVisible();
    }
    await page.goto(trial.replace("test=2","test=1"));
    await expect(page.getByText(/This page could not be found/)).toBeVisible();
    const writes:string[]=[];
    page.on("request",r=>{if(r.method()!=="GET"||r.url().includes("/api/simulation"))writes.push(r.method());});
    if(mode.startsWith("practice")){
      const total=dine?"$67.12":"$62.00";
      const url=trial+"&layout=practice";
      await page.goto(url);
      await expect(page.getByTestId("p1a-name")).toHaveText("Private Test Tray");
      await page.getByTestId("p1a-quiet").click();
      await expect(page.getByRole("dialog")).toContainText("Practice. No real charge or food.");
      await page.getByTestId("p1b-action").click();
      await button("Add one").click();
      for(const width of [320,390,430]){
        await page.setViewportSize({width,height:844});
        await expect(button("Pay "+total)).toBeEnabled();
        await expect(page.getByTestId("checkout-total-pay")).toContainText(total);
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      }
      await button("Pay "+total).click();
      await button("Confirm test payment · "+total).click();
      const code=page.getByTestId("pickup-code");
      await expect(code).toBeVisible();
      const digits=(await code.innerText()).replace(/\s/g,"");
      expect(digits).toMatch(/^\d{4}$/);
      await page.route("**/api/studio-drafts?id=*",route=>route.abort(),{times:1});
      await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
      await expect(page.getByText(/Reconnecting to Studio/)).toBeVisible();
      await expect(button("Reset my test order")).toBeEnabled({timeout:8000});
      await expect(code).toHaveText(digits);
      await button(dine?"Simulate arrival":"Simulate pickup").click();
      const input=page.getByLabel("Enter your four-digit test code");
      await input.fill(digits);
      await button("Check code").click();
      const action=button(dine?"Seat guests":"Hand over");
      await action.click();
      await button(dine?"Try the pass again":"Try pickup again").click();
      await input.fill(digits);
      await button("Check code").click();
      await expect(page.locator('p[role="alert"]')).toContainText(dine?"Already seated":"Already picked up");
      await expect(action).toHaveCount(0);
      await button("Back to pass").click();
      await button("Reset my test order").click();
      await expect(button("Add one")).toBeVisible();
      await save(2,"33");
      await expect(page.locator('p[role="alert"]')).toContainText("changed",{timeout:8000});
      expect(writes).toEqual([]);
      return;
    }
    await page.goto(trial);
    await expect(page.getByTestId("p1a-name")).toHaveText("Private Test Tray");
    await page.getByTestId("p1a-quiet").click();
    await page.getByTestId("p1b-action").click();
    await button("2").click();
    await button("Pay $62.00").click();
    await button("Confirm test payment · $62.00").click();
    const code=await page.getByTestId("pickup-code").innerText();
    const digits=code.replace(/\s/g,"");
    expect(digits).toMatch(/^\d{4}$/);
    await page.getByAltText("Studio test QR code").evaluate((el:HTMLImageElement)=>el.decode());
    await expect(page.getByRole("dialog")).toContainText("2 × Private Test Tray");
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.reload();
    await button("View my pass").click();
    await expect(page.getByTestId("pickup-code")).toHaveText(digits);
    await button("Simulate pickup").click();
    const input=page.getByLabel("Enter your four-digit test code");
    await input.fill(digits==="0000"?"1234":"0000");
    await button("Check code").click();
    await expect(page.locator('p[role="alert"]')).toContainText("doesn’t match");
    await input.fill(digits);
    await button("Check code").click();
    await button("Hand over").click();
    await expect(page.getByText("Picked up",{exact:true})).toBeVisible();
    await button("Try pickup again").click();
    await input.fill(digits);
    await button("Check code").click();
    await expect(page.locator('p[role="alert"]')).toContainText("Already picked up");
    await expect(button("Hand over")).toHaveCount(0);
    await button("Back to pass").click();
    await button("Reset my test order").click();
    await button("Close checkout").click();
    await button("Claim for $31").click();
    await button("Pay $31.00").click();
    await save(2,"33");
    await button("Confirm test payment · $31.00").click();
    await expect(page.locator('p[role="alert"]')).toContainText("changed");
    expect(writes).toEqual([]);
  }finally{server.kill();}
});
