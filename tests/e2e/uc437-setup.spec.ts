import {test,expect,chromium} from "@playwright/test";
import {readFileSync} from "node:fs";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {once} from "node:events";
import {createHash,randomBytes} from "node:crypto";

for(const enabled of [false,true]) test("[#560 RD-01] [#528 RD-01] [#528 RD-02] [#533 RD-02] [#533 RD-03] [#513 RD-01] D-1 S-3 T-5 [#458 RD-02] K-7 K-9 T-62 [#437 RD-01] [#437 RD-02] [#437 RD-03] S-3 X-7 T-33 R-1 T-5 Studio draft "+(enabled?"on":"off"),async({page},info)=>{
  test.setTimeout(120000);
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
    expect((await page.request.get(origin+"/api/studio-drafts",{maxRedirects:0})).ok()).toBe(false);
    await page.goto(target);
    await expect(page.getByRole("heading",{name:"Studio"})).toBeVisible();
    await field("Staging password").fill(codes[0]);
    await button("Sign in").click();
    await expect(page.getByRole("alert")).toBeVisible();
    await field("Staging password").fill(codes[2]);
    await button("Sign in").click();
    const title=page.getByRole("heading",{name:"Set up a Drop"});
    const service=origin+"/api/studio-drafts";
    const refused=async(headers:Record<string,string>)=>{
      expect((await page.request.post(service,{headers,data:{}})).status()).toBe(403);
      expect((await page.request.put(service,{headers,data:"test"})).status()).toBe(403);
    };
    if(!enabled){
      await expect(page.getByText("This page could not be found.",{exact:false})).toBeVisible();
      await expect(title).toHaveCount(0);
      expect((await page.request.get(service)).status()).toBe(403);
      await refused({origin});
      await page.goto(origin+"/studio/drops");
      await expect(page.getByRole("link",{name:"Set up a Drop"})).toHaveCount(0);
      return;
    }
    await expect(title).toBeVisible();
    await refused({});
    await refused({origin:"https://example.invalid"});
    await page.goto(origin+"/studio/drops");
    await page.getByRole("link",{name:"Set up a Drop"}).click();
    await expect(title).toBeVisible();
    await expect(page.locator("section")).toHaveCount(4);
    const fits=async()=>expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    await fits();
    await button("Next: How it is sold").click();
    await expect(page.locator("main").getByRole("alert")).toContainText("restaurant");
    const day=(offset:number)=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Chicago"}).format(Date.now()+offset*86400000);
    const date=day(1),opens=day(-1)+"T09:00",cutoff=date+"T16:00";
    const contents="Chicken biryani with saffron rice\nCucumber raita and garlic naan";
    await field("Restaurant").fill("Saffron Table");
    await field("Drop name").fill("Biryani Family Tray");
    await field("What’s included").fill(contents);
    await field("Feeds (people)").fill("4");
    await button("Milk").click();
    await button("None declared").click();
    await expect(button("Milk")).toHaveAttribute("aria-pressed","false");
    await button("Milk").click();
    await button("Wheat").click();
    const picker=field("Photo or video");
    await expect(page.getByText("Photos resize automatically · Upright MP4, best at 10–15 seconds and under 4 MB. Up to 20 seconds and 8 MB.")).toBeVisible();
    const oversized=Buffer.alloc(8_000_001);
    await picker.setInputFiles({name:"large.mp4",mimeType:"video/mp4",buffer:oversized});
    await expect(page.getByText("Video is too big. Use a file up to 8 MB.",{exact:true})).toBeVisible();
    const large=Buffer.alloc(6*1024*1024);
    readFileSync("public/feed-preview/biryani.webp").copy(large);
    const sent=page.waitForRequest(r=>r.method()==="PUT"&&r.url().endsWith("/api/studio-drafts"));
    await picker.setInputFiles({name:"large.webp",mimeType:"image/webp",buffer:large});
    const request=await sent;
    expect(request.headers()["content-type"]).toBe("image/jpeg");
    await expect(page.getByText("Photo attached")).toBeVisible({timeout:20000});
    await button("Next: How it is sold").click();
    await field("Price ($)").fill("32");
    await expect(page.getByText("Whole dollars from $5 to $750. Offer 5 to 300 units.")).toBeVisible();
    await field("How many to sell").fill("20");
    await field("One unit").fill("tray");
    await field("More than one").fill("trays");
    await button("2").click();
    await button("Next: How they get it").click();
    await field("Pickup address").fill("123 Sample Way");
    await field("City").fill("Prosper");
    await field("Pickup date").fill(date);
    await field("Claims open").fill(opens);
    await field("Claim cutoff (optional)").fill(cutoff);
    await field("From").fill("18:00");
    await field("Until").fill("20:00");
    await field("Prep time (minutes)").fill("60");
    await field("Pickup phone").fill("2145550100");
    await button("Dine in").click();
    await expect(page.getByText("Walk in. Seating is first come, first served.",{exact:false})).toBeVisible();
    await expect(field("Dine-in date")).toHaveValue(date);
    await expect(field("Restaurant address")).toHaveValue("123 Sample Way");
    await fits();
    if(process.env.HD_EVIDENCE)await page.screenshot({path:process.env.HD_EVIDENCE+"/dine-01-setup.png",fullPage:true});
    await button("Pickup").click();
    await expect(field("Pickup date")).toHaveValue(date);
    await expect(page.getByRole("complementary")).toContainText("4:45 PM");
    await fits();
    await button("Next: Money").click();
    await field("Tax rate (%)").fill("8.25");
    await button("Included").click();
    await expect(button("Send to restaurant")).toBeDisabled();
    await button("Preview as live").click();
    await page.getByTestId("p1a-action").click();
    const dialog=page.getByRole("dialog");
    await expect(dialog).toContainText("$32.00");
    await dialog.getByRole("button",{name:"Add one",exact:true}).click();
    await expect(dialog).toContainText("$64.00");
    await expect(dialog).toContainText("2 trays");
    await expect(dialog).toContainText("Full simulated refund including tax until claims close. No refunds after cutoff or for no-shows. Limit 2 cancellations per phone per Drop. After 2, this number cannot claim again on this Drop.");
    const viewport=page.viewportSize()!;
    for(const width of [320,390,430]){
      await page.setViewportSize({width,height:844});
      await fits();
      const minus=await dialog.getByRole("button",{name:"Remove one"}).boundingBox(),plus=await dialog.getByRole("button",{name:"Add one"}).boundingBox();
      expect(minus).not.toBeNull();expect(plus).not.toBeNull();
      expect(Math.abs(minus!.y-plus!.y)).toBeLessThan(2);
      for(const control of await dialog.getByRole("button").all()){
        const bounds=await control.boundingBox();
        expect(bounds?.height).toBeGreaterThanOrEqual(44);
        expect(bounds?.width).toBeGreaterThanOrEqual(44);
      }
    }
    await page.setViewportSize(viewport);
    await expect(dialog.getByRole("button",{name:/Pay/})).toBeDisabled();
    await dialog.getByRole("button",{name:/Back to Drop/}).click();
    await expect(page.getByTestId("p1a-action")).toBeEnabled();
    await page.getByRole("button",{name:/← Studio/}).click();
    await page.getByRole("button",{name:/^How it is sold/}).click();
    await button("1").click();
    await button("Preview as live").click();
    await page.getByTestId("p1a-action").click();
    await expect(dialog).toContainText("$32.00");
    await expect(dialog.getByText("Quantity")).toHaveCount(0);
    await expect(dialog.getByRole("button",{name:"Add one",exact:true})).toHaveCount(0);
    await expect(dialog.getByRole("button",{name:"Remove one",exact:true})).toHaveCount(0);
    await expect(dialog.getByRole("button",{name:/Pay/})).toBeDisabled();
    await dialog.getByRole("button",{name:"Close"}).click();
    await button("2").click();
    await page.getByRole("button",{name:/^Money/}).click();
    await button("Add at checkout").click();
    await field("HelloDrop commission (%)").fill("15");
    await button("Per Drop").click();
    await field("Fee ($)").fill("5.00");
    await page.getByRole("group",{name:/new customer/}).getByText("Fixed").click();
    await field("New pay ($ per order)").fill("12");
    await page.getByRole("group",{name:/returning customer/}).getByText("Percent").click();
    await field("Returning pay (% of food)").fill("2.50");
    await page.getByRole("group",{name:/Who pays Stripe/}).getByText("Restaurant",{exact:true}).click();
    const money=page.getByTestId("money-preview");
    await expect(money.getByText(/HelloDrop loses money on a small batch/)).toBeVisible();
    await expect(money).toContainText("Not reached within this batch");
    await field("New pay ($ per order)").fill("1.50");
    await expect(money).toContainText("$45.00");
    await expect(money.getByRole("alert")).toHaveCount(0);
    await button("Returning").click();
    await expect(money).toContainText("$16.00");
    await button("New customers").click();
    await fits();
    const url=page.url(),id=new URL(url).searchParams.get("draft");
    expect(id).toBeTruthy();
    const read=origin+"/api/studio-drafts?id="+id;
    const original=await (await page.request.get(read)).json();
    expect(original.draft).toEqual({
      restaurant:"Saffron Table",name:"Biryani Family Tray",contents,poster:expect.stringMatching(/^[a-f0-9-]{36}$/),
      video:"",feeds:"4",contains:["Milk","Wheat"],price:"32",stock:"20",unit:"tray",plural:"trays",limit:"2",
      format:"pickup",address:"123 Sample Way",city:"Prosper",date,start:"18:00",end:"20:00",prep:"60",opens,cutoff,phone:"2145550100",
      commission:"15",feeMode:"drop",fee:"5.00",newPay:"fixed",newRate:"1.50",returningPay:"percent",returningRate:"2.50",
      tax:"8.25",mode:"added",remitter:"restaurant",refundStripe:"restaurant"
    });
    const api=origin+"/api/studio-drafts";
    // Blob upload bodies are not exposed by all Playwright engines. Check the stored bytes.
    const photo=await page.request.get(api+"?media="+original.draft.poster);
    expect(photo.status()).toBe(200);
    expect(photo.headers()["content-type"]).toBe("image/jpeg");
    expect((await photo.body()).length).toBeLessThanOrEqual(4*1024*1024);
    const clip=readFileSync("public/feed-preview/biryani.mp4");
    const headers={origin,"Content-Type":"video/mp4"};
    expect((await page.request.put(api,{headers,data:Buffer.from("invalid MP4")})).status()).toBe(415);
    expect((await page.request.put(api,{headers,data:oversized})).status()).toBe(413);
    const upload=await page.request.put(api,{headers,data:clip});
    expect(upload.ok()).toBe(true);
    const media=api+"?media="+(await upload.json()).id;
    const part=await page.request.get(media,{headers:{range:"bytes=0-15"}});
    expect(part.status()).toBe(206);
    expect(await part.body()).toEqual(clip.subarray(0,16));
    expect((await page.request.get(media,{headers:{range:"bytes=50-10"}})).status()).toBe(416);
    expect((await page.request.post(api,{headers:{origin},data:{...original,draft:{...original.draft,approved:true}}})).status()).toBe(400);
    await page.close();

    const browser=await chromium.launch();
    try{
      const mobile=info.project.name==="mobile-chromium";
      const p=await browser.newPage(mobile?{viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true}:{});
      await p.goto(origin+"/studio/drops");
      await p.getByLabel("Staging password").fill(codes[2]);
      await p.getByRole("button",{name:"Sign in"}).click();
      const opened=p.waitForResponse(r=>r.url()===read);
      await p.getByRole("link",{name:/Biryani Family Tray/}).click();
      expect(await (await opened).json()).toEqual(original);
      await expect(p.getByText("Saved locally · v"+original.revision)).toBeVisible();
      await expect(p.getByLabel("Drop name")).toHaveValue(original.draft.name);
      await expect(p.getByLabel("What’s included")).toHaveValue(contents);
      await expect(p.getByText("Photo attached")).toBeVisible();
      await p.getByAltText(original.draft.name).evaluate(el=>(el as HTMLImageElement).decode());
      const evidence=mobile&&process.env.HD_EVIDENCE;
      const shot=async(name:string,fullPage=true)=>{
        await p.evaluate(()=>window.scrollTo(0,0));
        expect(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
        if(evidence)await p.screenshot({path:evidence+"/HelloDrop-"+name+".png",fullPage,animations:"disabled"});
      };
      await shot("01-Offer");
      await p.getByRole("button",{name:/^How it is sold/}).click();
      await expect(p.getByLabel("Price ($)",{exact:true})).toHaveValue("32");
      await shot("02-Sale");
      await p.getByRole("button",{name:/^How they get it/}).click();
      await expect(p.getByLabel("Claim cutoff (optional)")).toHaveValue(cutoff);
      await shot("03-Pickup");
      await p.getByRole("button",{name:/^Money/}).click();
      const split=p.getByTestId("money-preview");
      for(const amount of ["$34.64","$2.64","$26.95","$1.50","$1.30","$2.25","$692.80","$52.80","$539.00","$30.00","$26.00","$45.00"])
        await expect(split).toContainText(amount);
      await expect(split).toContainText("Average per order");
      await expect(split).toContainText("Break-even · 1 order");
      await expect(split).not.toContainText("$7.00");
      await expect(p.getByText("Send to restaurant")).toBeDisabled();
      await shot("04-Money");
      if(evidence)await split.screenshot({path:evidence+"/HelloDrop-05-Split.png"});
      await p.getByText("Preview as live").click();
      await expect(p.getByTestId("p1a-name")).toHaveText(original.draft.name);
      // One shared screen: the price is on the Claim button, exactly as customers see it.
      await expect(p.locator(".market-preview .market-offer")).toHaveCount(1);
      await expect(p.getByTestId("p1a-price")).toHaveCount(0);
      await expect(p.getByTestId("p1a-action")).toHaveText("Claim for $32");
      await expect(p.getByTestId("p1a-action")).toBeEnabled();
      await expect(p.getByText(/Live preview/)).toBeVisible();
      // The real closing time, never a rehearsed countdown.
      await expect(p.locator(".market-facts .drop-clock")).toContainText(/LIVE.*Closes/);
      await p.emulateMedia({reducedMotion:"no-preference"});
      await expect.poll(()=>p.locator(".drop-live").evaluate(el=>getComputedStyle(el,"::before").animationDuration)).toBe("2.6s");
      await p.locator("img.market-art").evaluate(el=>(el as HTMLImageElement).decode());
      await shot("06-Card",false);
      await p.getByTestId("p1a-quiet").click();
      const details=p.getByTestId("p1b-details-content");
      await expect(details).toContainText("PREVIEW · Not for sale");
      await expect(details.locator(".more-info-clock")).toContainText("LIVE");
      await expect(details.locator(".more-info-clock")).not.toHaveAttribute("data-rehearsal","true");
      await expect.poll(()=>details.locator(".drop-live").evaluate(el=>getComputedStyle(el,"::before").animationDuration)).toBe("2.6s");
      await expect(details.getByRole("link",{name:"123 Sample Way"})).toBeVisible();
      await expect(p.getByTestId("p1b-action")).toBeEnabled();
      await shot("07-Details",false);
      await expect(p.getByTestId("p1b-allergens")).toBeVisible();
      await details.locator("summary").filter({hasText:"Preview price and claim limit"}).click();
      await expect(p.getByTestId("p1b-facts")).toBeVisible();
      await expect(p.getByTestId("p1b-facts")).toContainText("$34.64");
      await expect(p.getByTestId("p1b-facts")).toContainText("4:00 PM");
      await expect(p.getByText("Share")).toHaveCount(0);
      await p.getByLabel("Close details").click();
      await p.getByRole("button",{name:/← Studio/}).click();

      const stale=await browser.newPage();
      expect((await stale.request.get(media,{maxRedirects:0})).ok()).toBe(false);
      await stale.goto(target);
      await stale.getByLabel("Staging password").fill(codes[2]);
      await stale.getByRole("button",{name:"Sign in"}).click();
      await expect(stale.getByRole("heading",{name:"Set up a Drop"})).toBeVisible();
      await stale.goto(url);
      await expect(stale.getByLabel("Drop name")).toHaveValue(original.draft.name);
      await p.getByRole("button",{name:/What you are selling/}).click();
      await p.getByLabel("Drop name").fill("Saffron Family Tray");
      await expect(p.getByText("Saved locally · v"+(original.revision+1))).toBeVisible();
      await stale.getByLabel("Drop name").fill("Stale Tray");
      await expect(stale.getByText(/This Drop changed/)).toBeVisible();
      expect((await (await stale.request.get(read)).json()).draft.name).toBe("Saffron Family Tray");
      await stale.getByText("Discard my edits and reload").click();
      await expect(stale.getByLabel("Drop name")).toHaveValue("Saffron Family Tray");
      // Exercise video through the picker, poster generation and a fresh signed-in browser.
      const videoFile=await stale.evaluate(async()=>{
        if(document.createElement("video").canPlayType('video/mp4; codecs="avc1.42E01E"'))return null;
        // Unbranded Chromium can decode VP9 without an H.264 license.
        const canvas=document.createElement("canvas");
        canvas.width=72;canvas.height=128;
        const stream=canvas.captureStream(12);
        const recorder=new MediaRecorder(stream,{mimeType:"video/mp4;codecs=vp9"});
        const result=new Promise<number[]>(resolve=>recorder.ondataavailable=async e=>
          resolve(Array.from(new Uint8Array(await e.data.arrayBuffer()))));
        recorder.start();
        for(let i=0;i<66;i++){
          canvas.getContext("2d")!.fillRect(i,0,1,128);
          await new Promise(resolve=>setTimeout(resolve,100));
        }
        recorder.stop();
        stream.getTracks().forEach(track=>track.stop());
        return result;
      });
      // Always send genuine H.264 bytes. On Chromium without H.264 support
      // substitute VP9 only at the two decoding surfaces, never at the API.
      if(videoFile)await stale.evaluate(data=>{
        const create=URL.createObjectURL.bind(URL);
        URL.createObjectURL=value=>create(value instanceof File&&value.type==="video/mp4"?
          new Blob([new Uint8Array(data)],{type:"video/mp4"}):value);
      },videoFile);
      const full=Buffer.alloc(8_000_000);
      clip.copy(full);
      full.writeUInt32BE(full.length-clip.length,clip.length);
      full.write("free",clip.length+4);
      const input=stale.getByLabel("Replace photo or video");
      const largeClip={name:"large.mp4",mimeType:"video/mp4",buffer:full};
      await stale.route(api+"?videoPart=first",route=>route.fulfill({status:503,body:"Unavailable"}),{times:1});
      await input.setInputFiles(largeClip);
      await expect(stale.getByText("Video upload failed. Try again or choose a smaller MP4.")).toBeVisible();
      expect((await (await stale.request.get(read)).json()).draft.poster).toBe(original.draft.poster);
      await input.setInputFiles(largeClip);
      await expect(stale.getByText("Video attached")).toBeVisible({timeout:20000});
      await expect(stale.getByText("Saved locally · v"+(original.revision+2))).toBeVisible();
      const stored=(await (await stale.request.get(read,{maxRetries:2})).json()).draft;
      expect(stored.poster).not.toBe(original.draft.poster);
      expect(stored.video).toBeTruthy();
      const videoURL=api+"?media="+stored.video;
      const uploaded=await stale.request.get(videoURL,{maxRetries:2});
      expect(uploaded.status()).toBe(200);
      expect((await uploaded.body()).equals(full)).toBe(true);
      if(videoFile)await p.route(videoURL,route=>route.fulfill({status:200,contentType:"video/mp4",body:Buffer.from(videoFile)}));
      await stale.close();
      await p.reload();
      await expect(p.getByText("Video attached")).toBeVisible();
      await p.getByText("Preview as live").click();
      await expect(p.locator("img.market-art")).toHaveAttribute("src", "/api/studio-drafts?media="+stored.poster);
      const clipElement=p.locator(".market-picture video");
      await expect(clipElement).toHaveCSS("opacity","1",{timeout:15000});
      await expect(clipElement).toHaveJSProperty("loop",true);
      await expect(clipElement).toHaveJSProperty("muted",true);
      await expect(clipElement).toHaveJSProperty("paused",false);
      const sound=p.getByRole("button",{name:"Play with sound"});
      if(mobile)await sound.tap();else await sound.click();
      await expect(clipElement).toHaveJSProperty("muted",false);
      await expect(p.getByTestId("p1a-action")).toBeEnabled();
    }finally{await browser.close();}
  } finally {server.kill();}
});
