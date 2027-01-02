import {test,expect} from "@playwright/test";
import {build} from "esbuild";

// Mount the shipping component with two independent offers. No fixture endpoint,
// deployment flag or extra published Drop is required by the application.
test("[#579 RD-01] [#579 RD-02] [#579 RD-03] [#579 RD-04] D-16 D-45 [#504 RD-01] DL-8 M-5 [#491 RD-01] [#491 RD-02] T-74 [#482 RD-01] [#482 RD-02] [#480 RD-01] [#480 RD-02] D-1 D-7 D-30 T-5 T-8 T-73 Studio homepage swipe, scroll and fallback",async({browser})=>{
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
    if(location.hash==="#long")cards[0].drops[0].run.name="Saffron Chicken Dum Biryani With Raita and Mirchi Ka Salan Family Feast";
    const visible=direct?cards.filter(s=>location.pathname.endsWith(s.drops[0].drop.slug)):location.search?[]:cards;
    createRoot(document.getElementById("app")).render(<Market city={location.hash==="#far"?"Houston":undefined} hasPass={location.hash==="#past"} direct={direct} cards={visible} settings={{customerRehearsal:true}}/>);
    `},write:false,outdir:"out",jsx:"automatic",bundle:true,define:{"process.env.NODE_ENV":'"production"'}});
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:1});
  const origin="http://127.0.0.1:41981";
  const code=(suffix:string)=>bundle.outputFiles.find(f=>f.path.endsWith(suffix))!.text;
  let soldOut=false;
  async function expectStrip(selector:string,width:number){
    const strip=page.locator(selector);
    await expect(strip).toBeVisible();
    // Overflow can widen innerWidth on phones. Use the requested viewport instead.
    expect(await strip.evaluate(el=>{
      const {left,right}=el.getBoundingClientRect();
      return [left,right,document.documentElement.scrollWidth];
    })).toEqual([0,width,width]);
  }
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url()),path=url.pathname;
    if(url.origin!==origin)return route.abort();
    if(path==="/api/simulation"){
      const i=await page.evaluate(()=>Number(document.querySelector("h1")?.textContent==="Garden Taco Box"));
      const now=Date.now(),cents=i?2700:3200;
      return route.fulfill({json:{version:i+":1",name:i?"Garden Taco Box":"Biryani Test Tray",seller:i?"Cedar Test Kitchen":"Saffron Table",
        free:soldOut?0:12,soldOut,quantity:20,cents,limit:1,prices:[{tax:0,total:cents}],taxMode:"included",zone:"America/Chicago",
        pickupStart:"2027-01-17T00:00:00Z",pickupEnd:"2027-01-17T02:00:00Z",claimWindow:{asOf:now,closesAt:now+39721000}}});
    }
    if(path==="/hellodrop.svg"||path==="/icon.svg")return route.fulfill({path:path==="/icon.svg"?"app/icon.svg":"public/hellodrop.svg",contentType:"image/svg+xml"});
    if(path.endsWith(".png"))return route.fulfill({path:"public/feed-preview/hellodrop.png"});
    if(/^\/(biryani|taco)(-motion\.webm|\.webp)$/.test(path))return route.fulfill({path:"public/p1a-fixtures"+path});
    if(path==="/app.js")return route.fulfill({body:code(".js"),contentType:"text/javascript"});
    return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}'+code(".css")+'</style><div id="app"></div><script src="/app.js"></script>'});
  });
  try{
    await page.goto(origin);
    await expect(page.getByText("Swipe for more Drops")).toHaveCount(0);
    await expect(page.getByText("My passes")).toHaveCount(0);
    await expect(page.getByRole("button",{name:"Next Drop",exact:true})).toBeHidden();
    const timer=page.getByRole("timer");await expect(timer).toBeVisible({timeout:15000});
    const reading=await timer.textContent();await expect(timer).not.toHaveText(reading!);
    // [#579 RD-01] [#579 RD-02] [#579 RD-03] D-16 D-45 T-5.
    const badge=timer.locator(".drop-live");
    await expect(badge).toHaveCSS("background-color","rgb(229, 9, 20)");
    await expect(badge).toHaveCSS("color","rgb(255, 255, 255)");
    await expect(badge).toHaveCSS("font-size","13px");
    for(const width of [320,390,430]){
      await page.setViewportSize({width,height:844});
      expect(await badge.evaluate(el=>{
        const box=el.getBoundingClientRect(),clock=el.closest(".drop-clock")!.getBoundingClientRect();
        const digits=el.closest(".drop-clock")!.querySelector(".drop-clock-digits")!.getBoundingClientRect();
        const dot=getComputedStyle(el,"::before");
        return box.left>=clock.left-1&&box.right<=clock.right+1&&box.bottom<=digits.top+1&&
          dot.width==="7px"&&dot.backgroundColor==="rgb(255, 255, 255)"&&dot.animationDuration==="1.4s";
      })).toBe(true);
    }
    await page.emulateMedia({reducedMotion:"reduce"});
    expect(await badge.evaluate(el=>getComputedStyle(el,"::before").animationName)).toBe("none");
    await page.emulateMedia({reducedMotion:"no-preference"});
    const film=page.locator("video");
    await expect(film).toHaveCount(1);await expect(film).toHaveJSProperty("paused",false);
    await page.getByRole("button",{name:"Play with sound"}).click();
    await expect(film).toHaveJSProperty("muted",false);
    for(const width of [320,375,390]){
      await page.setViewportSize({width,height:844});
      expect(await page.locator(".market-toolbar").evaluate(bar=>{
        const link=bar.querySelector("nav")!;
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
    expect(share).toEqual([229,9,20,255]);
    await swipe(-240,10);
    await expect(page.getByRole("heading",{name:"Garden Taco Box"})).toBeVisible();
    await expect(page.getByText("Swipe for more Drops")).toHaveCount(0);
    await expect(film).toHaveCount(1);await expect(film).toHaveJSProperty("muted",true);
    await page.getByText("More info").click();await expect(page).toHaveURL(origin+"/prosper/studio/taco?info=1");
    await expect(page.locator(".more-info-photo img")).toBeVisible();
    await expect(page.locator(".more-info-clock .drop-live")).toHaveCSS("color","rgb(255, 255, 255)");
    await page.getByText("Back to Drops").click();
    await page.getByRole("button",{name:"Claim for $27"}).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("dialog").locator(".drop-live")).toHaveCSS("background-color","rgb(229, 9, 20)");
    await page.getByRole("dialog").getByRole("button",{name:"Close",exact:true}).click();
    await swipe(0,-380);
    await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(60);
    await expect(page).toHaveURL(origin+"/prosper");
    await page.locator("#how-drops-work").evaluate(el=>el.scrollIntoView());
    await expect(film).toHaveJSProperty("paused",true);
    await expect(page.getByText("Pick up or dine in",{exact:true})).toBeVisible();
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
    await expect(page.getByText("The next Drop is cooking.")).toBeVisible();
    for(const width of [320,390,430]){
      await page.setViewportSize({width,height:760});
      await expectStrip("main>.alert-section",width);
    }
    const logo=page.getByTestId("footer-wordmark");
    await expect(logo).toHaveAttribute("href","/");
    expect((await logo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.setViewportSize({width:1100,height:840});
    await expect(page.getByText("How Drops work")).toBeVisible();
    await page.goto(origin+"/?history#past");
    await expect(page.getByRole("link",{name:"My passes"})).toBeVisible();
    await page.goto(origin+"/prosper#long");
    await page.getByRole("button",{name:"All",exact:true}).click();
    await expect(page.getByRole("button",{name:"Claim for $32"})).toBeVisible();
    await expect(page.getByRole("button",{name:"Claim for $32"})).toHaveCSS("background-color","rgb(229, 9, 20)");
    await expect(page.getByRole("button",{name:"Claim for $32"})).toHaveCSS("color","rgb(255, 255, 255)");
    await expect(page.locator(".market-price")).toHaveCount(0);
    await expect(page.getByText("Free cancellation",{exact:false})).toHaveCount(0);
    await expect(page.locator(".market-left")).toHaveText("12 left");
    await expect(page.locator(".market-left")).toHaveCSS("color","rgb(255, 218, 117)");
    await expect(page.locator(".market-left")).toHaveCSS("font-weight","800");
    await expect(page.locator(".market-edge")).toHaveCount(0);
    await expect(page.locator(".market-index button")).toHaveCount(2);
    await expect(page.locator(".drop-clock-unit small")).toHaveText(["HR","MIN","SEC"]);
    for(const width of [320,390,430]){
      await page.setViewportSize({width,height:760});
      await expectStrip("#after-drops",width);
      expect(await page.evaluate(()=>{
        const box=(s:string)=>document.querySelector(s)!.getBoundingClientRect();
        const link=box(".market-more-row a"),clock=box(".drop-clock"),cta=box(".trial-cta");
        return link.height>=44&&link.top>=cta.bottom-1&&Math.abs((link.left+link.right)/2-(cta.left+cta.right)/2)<1&&
          Math.abs(clock.right-cta.right)<1&&box("h1").top>=box(".market-toolbar").bottom&&
          link.bottom<=innerHeight&&cta.height===60;
      })).toBe(true);
    }
    soldOut=true;
    await page.reload();
    await expect(page.getByRole("button",{name:"Sold out"})).toBeDisabled();
    // [#579 RD-04] D-16 D-45 T-5: sold out never renders LIVE.
    await expect(page.locator(".drop-live")).toHaveCount(0);
    await expect(page.locator(".market-title .market-price")).toHaveText("$32");
    await expect(page.locator(".market-left")).toHaveCount(0);
    await page.goto(origin+"/prosper/studio/biryani");
    const directPage=page.locator(".market-detail");
    await expect(directPage.getByTestId("logo-lockup").locator("image")).toHaveAttribute("href","/hellodrop.svg");
    await expect(directPage.locator(".more-info-photo img")).toBeVisible();
    await expect(directPage.getByTestId("p1b-allergens")).toBeVisible();
    const phone=page.getByRole("textbox",{name:"Mobile number"});
    await expect(page.getByRole("heading",{name:"Sold out"})).toBeVisible();
    await expect(directPage.getByText("$32.00 total with tax",{exact:true})).toBeVisible();
    await expect(page.getByRole("button",{name:/Claim/})).toHaveCount(0);
    await phone.fill("2145");soldOut=false;
    await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    await expect(page.getByText("A tray just opened")).toBeVisible();
    await expect(phone).toHaveValue("214-5");
    await expect(page.getByRole("button",{name:"Claim for $32"})).toBeEnabled();
    await page.goto(origin+"/prosper#far");
    await expect(page.getByRole("button",{name:"Claim for $32"})).toBeEnabled();
    await expect(page.getByRole("link",{name:"Next section"})).toHaveCount(0);
    await page.getByRole("link",{name:/In Houston/}).click();
    const sheet=page.getByRole("dialog",{name:"Get HelloDrop Alerts"});
    await expect(sheet.getByLabel("ZIP code")).toBeVisible();
    await page.keyboard.press("Escape");await expect(sheet).toHaveCount(0);
    const bell=page.getByRole("link",{name:"Alerts",exact:true});
    await expect(bell).toHaveAttribute("href","/alerts");
    await bell.click();await sheet.getByLabel("Mobile number").fill("2145");
    await page.goBack();await expect(bell).toBeFocused();
    await bell.click();await expect(sheet.getByLabel("Mobile number")).toHaveValue("214-5");
    await page.keyboard.press("Escape");await expect(bell).toBeFocused();
    // The full-width Alerts and checkout sheets must stay inside every supported phone viewport.
    for(const width of [320,390,430]){
      await page.setViewportSize({width,height:760});
      await bell.click();await expect(sheet).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      await page.keyboard.press("Escape");
      await page.getByRole("button",{name:"Claim for $32"}).click();
      const checkout=page.getByRole("dialog");await expect(checkout).toBeVisible();
      await expect(checkout.locator(".checkout-clock .drop-live")).toHaveCSS("color","rgb(255, 255, 255)");
      await expect(checkout.locator(".checkout-clock .drop-live")).toHaveCSS("background-color","rgb(229, 9, 20)");
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      await checkout.getByRole("button",{name:"Close",exact:true}).click();
    }
    await page.locator("#after-drops").scrollIntoViewIfNeeded();await expect(page.locator("#after-drops")).toBeInViewport();
  }finally{await page.close();}
});
