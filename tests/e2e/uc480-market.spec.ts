import {type Page,test,expect} from "@playwright/test";
import {build} from "esbuild";

import {PNG} from "pngjs";
import {brandRGB} from "../../lib/brand";

function luminance([r,g,b]:number[]){
  const linear=[r,g,b].map(channel=>{
    const s=channel/255;
    return s<=0.04045?s/12.92:((s+0.055)/1.055)**2.4;
  });
  return 0.2126*linear[0]+0.7152*linear[1]+0.0722*linear[2];
}

async function checkEmptyContrast(page:Page){
  const title=page.getByTestId("hero-title").locator("span");
  const support=page.getByTestId("hero-support");
  await expect(title).toHaveText("Gone fast.");
  await expect(support).toBeVisible();
  // Brand red is the darkest stop in the title gradient. Measure the painted
  // background across each text box with the text hidden but layout intact.
  const gray=await support.evaluate(el=>getComputedStyle(el).color.match(/\d+/g)!.map(Number));
  for(const width of [320,390,1100]){
    await page.setViewportSize({width,height:844});
    for(const [label,target,rgb,minimum] of [["title",title,brandRGB,3],["subtitle",support,gray,4.5]] as const){
      const clip=await target.boundingBox();
      if(!clip)throw new Error("Missing "+label);
      const shot=await page.screenshot({clip,style:".market-intro h1 span,.market-intro p{visibility:hidden!important}"});
      const {data}=PNG.sync.read(shot);
      let brightest=0;
      for(let i=0;i<data.length;i+=4){
        brightest=Math.max(brightest,luminance([data[i],data[i+1],data[i+2]]));
      }
      expect((luminance(rgb)+0.05)/(brightest+0.05),label+" at "+width).toBeGreaterThanOrEqual(minimum);
    }
  }
}

// Mount the shipping component with two independent offers. No fixture endpoint,
// deployment flag or extra published Drop is required by the application.
test("[#490 RD-01] [#482 RD-01] [#482 RD-02] [#480 RD-01] [#480 RD-02] D-1 D-7 D-30 T-5 T-8 T-73 Studio homepage swipe, scroll and fallback",async({browser})=>{
  test.setTimeout(90000);
  const bundle=await build({stdin:{loader:"tsx",resolveDir:process.cwd(),contents:`
    import {createRoot} from "react-dom/client";
    import {brandStyle} from "./lib/brand";
    import {renderDemoCard} from "./app/rehearsal/demand/card";
    window.sampleCard=renderDemoCard;
    Object.entries(brandStyle).forEach(([key,value])=>document.documentElement.style.setProperty(key,value));
    import {Market} from "./app/p1a-preview/market";
    const cards=["Biryani Test Tray","Garden Taco Box"].map((name,i)=>{
      const slug=i?"taco":"biryani";
      return {restaurant:{name:i?"Cedar Test Kitchen":"Saffron Table"},area:{slug:"prosper",name:"Prosper",time_zone:"America/Chicago"},
        cuisine:{label:i?"":"Indian"},drops:[{drop:{restaurant_id:"studio-"+i,slug},run:{id:"studio-"+i+"-1",name,
          price_cents:i?2700:3200,occasion:i?"Game Day · Feeds 4":"Sankranti Weekend · Feeds 4",allergens:[],includes:[],
          poster_url:"/"+slug+".webp",video_url:"/"+slug+"-motion.webm"}}]};
    });
    const direct=location.pathname.includes("/studio/");
    const visible=direct?cards.filter(s=>location.pathname.endsWith(s.drops[0].drop.slug)):location.search?[]:cards;
    createRoot(document.getElementById("app")).render(<Market direct={direct} cards={visible} settings={{customerRehearsal:true}}/>);
    `},write:false,outdir:"out",jsx:"automatic",bundle:true,define:{"process.env.NODE_ENV":'"production"'}});
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:1});
  const origin="http://127.0.0.1:41981";
  const code=(suffix:string)=>bundle.outputFiles.find(f=>f.path.endsWith(suffix))!.text;
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url()),path=url.pathname;
    if(url.origin!==origin)return route.abort();
    if(path==="/api/simulation"){
      const i=await page.evaluate(()=>Number(document.querySelector("h1")?.textContent==="Garden Taco Box"));
      const now=Date.now(),cents=i?2700:3200;
      return route.fulfill({json:{version:i+":1",name:i?"Garden Taco Box":"Biryani Test Tray",seller:i?"Cedar Test Kitchen":"Saffron Table",
        free:12,quantity:20,cents,limit:1,prices:[{tax:0,total:cents}],taxMode:"included",zone:"America/Chicago",
        pickupStart:"2027-01-17T00:00:00Z",pickupEnd:"2027-01-17T02:00:00Z",claimWindow:{asOf:now,closesAt:now+39721000}}});
    }
    if(path.endsWith(".png"))return route.fulfill({path:"public/feed-preview/hellodrop.png"});
    if(/^\/(biryani|taco)(-motion\.webm|\.webp)$/.test(path))return route.fulfill({path:"public/p1a-fixtures"+path});
    if(path==="/app.js")return route.fulfill({body:code(".js"),contentType:"text/javascript"});
    return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}'+code(".css")+'</style><div id="app"></div><script src="/app.js"></script>'});
  });
  try{
    await page.goto(origin);
    await expect(page.getByText("Swipe for more Drops")).toBeVisible();
    await expect(page.getByRole("button",{name:"Next Drop"})).toBeHidden();
    const timer=page.getByRole("timer");await expect(timer).toBeVisible();
    const reading=await timer.textContent();await expect(timer).not.toHaveText(reading!);
    const film=page.locator("video");
    await expect(film).toHaveCount(1);await expect(film).toHaveJSProperty("paused",false);
    await page.getByRole("button",{name:"Play with sound"}).click();
    await expect(film).toHaveJSProperty("muted",false);
    for(const width of [320,375,390]){
      await page.setViewportSize({width,height:844});
      expect(await page.locator(".market-toolbar").evaluate(bar=>{
        const link=bar.querySelector("a")!;
        return bar.scrollWidth<=bar.clientWidth&&link.clientHeight<=49;
      })).toBe(true);
    }
    const client=await page.context().newCDPSession(page);
    async function swipe(dx:number,dy:number){
      for(let i=0;i<=10;i++){
        await client.send("Input.dispatchTouchEvent",{type:i?"touchMove":"touchStart",touchPoints:[{x:310+dx*i/10,y:530+dy*i/10}]});
      }
      await client.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    }
    const rail=page.locator(".market-track");
    const offset=()=>rail.evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m41);
    await client.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:250,y:400}]});
    await client.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:219,y:399}]});
    await expect.poll(offset).toBeCloseTo(-31,0);
    await client.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    await expect.poll(offset).toBeCloseTo(0,0);
    await expect(page.locator("h1")).toHaveText("Biryani Test Tray");
    const share=await page.evaluate(async()=>{
      const make=(window as unknown as {sampleCard:(data:object)=>Promise<Blob>}).sampleCard;
      const bitmap=await createImageBitmap(await make({area:"Prosper",restaurant:"Local Kitchen",dish:"Tray",
        shareable:true,held:0,quantity:12,units:12,seconds:300}));
      const ctx=document.createElement("canvas").getContext("2d")!;
      ctx.drawImage(bitmap,0,0);
      return Array.from(ctx.getImageData(10,10,1,1).data);
    });
    expect(share).toEqual([225,6,0,255]);
    await swipe(-240,10);
    await expect(page.getByRole("heading",{name:"Garden Taco Box"})).toBeVisible();
    await expect(page.getByText("Swipe for more Drops")).toHaveCount(0);
    await expect(film).toHaveCount(1);await expect(film).toHaveJSProperty("muted",true);
    await page.getByText("View details").click();await expect(page).toHaveURL(origin+"/prosper/studio/taco");
    await expect(page.locator("video")).toHaveCSS("object-fit","contain");
    await page.getByText("Back to Drops").click();
    await page.getByRole("button",{name:"Claim for $27"}).click();
    await expect(page.getByRole("dialog")).toBeVisible();await page.getByText("Close",{exact:true}).click();
    await swipe(0,-380);
    await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(60);
    await expect(page).toHaveURL(origin+"/prosper");
    await page.locator("#how-drops-work").evaluate(el=>el.scrollIntoView());
    await expect(film).toHaveJSProperty("paused",true);
    await expect(page.getByText("Pick up or dine in")).toBeVisible();
    await expect(page.getByText("Coming soon",{exact:true})).toBeVisible();
    await page.emulateMedia({reducedMotion:"reduce"});
    // A fast vertical flick can keep scrolling after touchend. Make sure
    // the next touch starts on the video, away from the index or guide.
    await expect.poll(()=>page.evaluate(async()=>{
      scrollTo({top:0,behavior:"instant"});
      await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
      return scrollY===0&&!!document.elementFromPoint(310,530)?.closest(".market-frame");
    })).toBe(true);
    await swipe(75,0);
    await expect(page.locator("h1")).toHaveText("Biryani Test Tray");
    await expect(rail).toHaveCSS("transition-duration","0s");
    await swipe(-200,0);
    await expect(page.locator("h1")).toHaveText("Garden Taco Box");
    await page.setViewportSize({width:1100,height:840});
    await page.getByRole("button",{name:"Previous Drop"}).click();
    await expect(page.getByRole("heading",{name:"Biryani Test Tray"})).toBeVisible();
    await page.getByRole("button",{name:"Indian"}).click();
    await expect(page.locator(".market-index,.market-edge,.market-next,.market-prev")).toHaveCount(0);
    await film.evaluate(el=>el.dispatchEvent(new Event("error")));
    await expect(page.locator("img.market-art")).toBeVisible();
    await page.goto(origin+"/?empty");await expect(page.getByTestId("hero")).toBeVisible();
    await expect(page.getByText("First Drops coming soon")).toBeVisible();
    await expect(page.getByText("How Drops work")).toBeVisible();
    await checkEmptyContrast(page);
  }finally{await page.close();}
});
