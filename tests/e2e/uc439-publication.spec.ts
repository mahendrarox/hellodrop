import {test,expect,type Page} from "@playwright/test";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {once} from "node:events";
import {createHash,randomBytes,randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import {empty} from "../../lib/drops/setup";

for(const enabled of [false,true])test("[#451 RD-01] [#451 RD-02] D-54 R-25 T-104 T-48 [#439 RD-01] [#439 RD-02] [#439 RD-03] R-1 R-20 O-9 S-3 D-1 T-73 T-33 T-5 local two-gate publication "+(enabled?"on":"off"),async({browser,page})=>{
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
    for(const occasion of ["a".repeat(33),"Feeds 8","Dinner!"]){
      const bad=await page.request.post(drafts,{headers:{origin},data:{id,revision:0,draft:{...draft,occasion}}});
      expect(bad.status()).toBe(400);
    }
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
    await expect(buyer.getByRole("dialog").getByRole("heading",{name:"What you get"})).toBeVisible();
    await expect(buyer.getByTestId("p1b-includes").getByText("Biryani with raita",{exact:true})).toBeVisible();
    await save(2,"34");
    expect((await submit(page,"studio","publish",2,codes[3])).status()).toBe(409);
    expect((await submit(page,"studio","publish",3,codes[3])).status()).toBe(409);
    expect((await buyer.request.get(image)).status()).toBe(404);
    await buyer.reload();
    await expect(buyer.getByText("No live Drops")).toBeVisible();
    // Load an older saved version without adding a key or autosaving it.
    await open();
    const field=page.getByLabel("Occasion",{exact:true});
    await expect(field).toHaveValue("");
    await expect(field).toHaveAttribute("maxlength","32");
    await expect(page.getByText("Saved locally · v3")).toBeVisible();
    // Long unbroken text tests the widest glyphs at the character limit.
    const occasion="W".repeat(31)+"w";
    const sizes=[[320,568],[390,844]];
    const fits=async(locator:ReturnType<Page["locator"]>,width:number)=>{
      await locator.scrollIntoViewIfNeeded();
      await expect(locator).toBeInViewport();
      const box=(await locator.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(-1);
      expect(box.x+box.width).toBeLessThanOrEqual(width+1);
      expect(await locator.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    };
    const outbox=async(revision:number)=>await page.request.get(api+"studio&id="+id+"&revision="+revision);
    const expected=(line:string)=>"HelloDrop: "+(line?line+" · ":"")+draft.name+" is live. [Drop link] Reply STOP to opt out";
    const stamp=page.getByTestId("drop-occasion");
    const name=page.getByTestId("p1a-name");
    const positions=new Map<number,number>();
    for(const populated of [false,true]){
      if(populated){
        await field.fill("Game Day · Feeds 8");
        await expect(page.locator("#occasion-error")).toContainText("number of people");
        await field.fill("Game Day 10% off");
        const error=page.locator("#occasion-error");
        await expect(error).toContainText("discounts");
        for(const [width,height] of sizes){
          await page.setViewportSize({width,height});
          await fits(error,width);
          await fits(field,width);
          const next=page.getByRole("button",{name:"Next: How it is sold",exact:true});
          await fits(next,width);
          await next.click();
          await expect(field).toBeFocused();
          await expect(error).toBeInViewport({ratio:0.99});
          await expect(field).toBeInViewport({ratio:0.99});
          expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        }
        await field.fill(occasion);
        await expect(page.getByText("Saved locally · v4")).toBeVisible();
        await open();
        await expect(field).toHaveValue(occasion);
      }
      await page.getByRole("button",{name:"Preview as live"}).click();
      await expect(name).toHaveText(draft.name);
      for(const [width,height] of [[320,568],[390,844]]){
        await page.setViewportSize({width,height});
        await expect(page.getByTestId("p1a-action")).toBeInViewport();
        const y=(await name.boundingBox())!.y;
        if(!populated){
          await expect(stamp).toHaveCount(0);
          positions.set(width,y);
        }else{
          await expect(stamp).toHaveText(occasion);
          await expect(stamp).toHaveCSS("color","rgb(255, 218, 117)");
          await expect(stamp).toHaveCSS("font-size","16px");
          const line=(await stamp.boundingBox())!;
          expect(line.height).toBeGreaterThan(30);
          expect(line.y+line.height).toBeLessThanOrEqual(y+1);
          expect(y-line.y-line.height).toBeLessThanOrEqual(16);
          expect(await stamp.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
          await expect(page.getByTestId("p1a-action")).toBeInViewport({ratio:0.99});
          expect(line.x+line.width).toBeLessThanOrEqual(width);
          expect(Math.abs(positions.get(width)!-y)).toBeLessThan(1);
        }
      }
      await page.getByTestId("p1a-quiet").click();
      const details=page.getByRole("dialog");
      await expect(details.getByTestId("p1b-name")).toHaveText(draft.name);
      await expect(details.locator(".drop-occasion")).toHaveCount(populated?1:0);
      if(populated){
        await expect(details.locator(".drop-occasion")).toHaveCSS("color","rgb(129, 85, 0)");
        for(const [width,height] of sizes){
          await page.setViewportSize({width,height});
          const text=details.locator(".drop-occasion");
          await fits(text,width);
          const line=(await text.boundingBox())!;
          expect(line.height).toBeGreaterThan(30);
          expect((await details.getByTestId("p1b-name").boundingBox())!.y).toBeGreaterThanOrEqual(line.y+line.height-1);
          await expect(details.getByTestId("p1b-action")).toBeInViewport();
          expect(await details.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
        }
        await details.getByText("Sharing preview").click();
        await expect(details.getByText(occasion+" · "+draft.name+" at "+restaurant)).toBeVisible();
        await expect(details.getByText("HelloDrop: "+occasion+" · "+draft.name+" is live.",{exact:false})).toBeVisible();
      }
      await page.getByTestId("p1b-handle").click();
      await page.getByRole("button",{name:/← Studio/}).click();
    }
    await page.getByText("Send to restaurant").click();
    await expect(page.getByText(/Waiting for restaurant/)).toBeVisible();
    await chef.getByText("Refresh",{exact:true}).click();
    await fits(chef.getByText(occasion,{exact:true}),390);
    await chef.getByText("Confirm version 4").click();
    await expect(chef.getByText(/Waiting for founder/)).toBeVisible();
    await page.getByText("Refresh approvals").click();
    await page.getByLabel("Founder code").fill(codes[3]);
    expect((await (await outbox(4)).json()).outbox).toEqual([]);
    await expect(page.getByText(occasion,{exact:true})).toBeVisible();
    await page.getByText("Approve and publish v4").click();
    await expect(page.getByTestId("approved-text")).toHaveText(expected(occasion));
    expect((await (await outbox(4)).json()).outbox).toEqual([{revision:4,body:expected(occasion)}]);
    await expect(page.getByText(/Published locally/)).toBeVisible();
    await buyer.reload();
    await expect(buyer.getByTestId("drop-occasion")).toHaveText(occasion);
    await field.fill("");
    await expect(page.getByText("Saved locally · v5")).toBeVisible();
    expect((await submit(page,"studio","publish",5,codes[3])).status()).toBe(409);
    expect(await (await buyer.request.get(api+"customer")).json()).toEqual([]);
    expect((await outbox(4)).status()).toBe(409);
    expect((await (await outbox(5)).json()).outbox).toEqual([]);
    await expect(page.getByText("No occasion line",{exact:true})).toBeVisible();
    await page.getByText("Send to restaurant").click();
    await expect(page.getByText(/Waiting for restaurant/)).toBeVisible();
    await chef.getByText("Refresh",{exact:true}).click();
    await expect(chef.getByText("No occasion line",{exact:true})).toBeVisible();
    await chef.getByText("Confirm version 5").click();
    await expect(chef.getByText(/Waiting for founder/)).toBeVisible();
    await page.getByText("Refresh approvals").click();
    await page.getByLabel("Founder code").fill(codes[3]);
    await expect(page.getByText("No occasion line",{exact:true})).toBeVisible();
    expect((await (await outbox(5)).json()).outbox).toEqual([]);
    await page.getByText("Approve and publish v5").click();
    await expect(page.getByTestId("approved-text")).toHaveText(expected(""));
    await buyer.reload();
    await expect(buyer.getByTestId("p1a-name")).toHaveText(draft.name);
    await expect(buyer.getByTestId("drop-occasion")).toHaveCount(0);
    const future={...draft,price:"34",occasion:"Game Day · Feeds 4",opens:"2099-07-04T08:00"};
    expect((await page.request.post(drafts,{headers:{origin},data:{id,revision:5,draft:future}})).ok()).toBe(true);
    expect((await submit(page,"studio","submit",6)).ok()).toBe(true);
    expect((await submit(chef,"restaurant","confirm",6)).ok()).toBe(true);
    expect((await (await outbox(6)).json()).outbox).toEqual([]);
    expect((await submit(page,"studio","publish",6,codes[3])).ok()).toBe(true);
    await open();
    await chef.getByText("Refresh",{exact:true}).click();
    for(const reviewer of [page,chef])
      await expect(reviewer.getByTestId("approved-text")).toHaveText(expected(future.occasion));
    expect(await (await buyer.request.get(api+"customer")).json()).toEqual([]);
  }finally{server.kill();await chef.close();await buyer.close();}
});
