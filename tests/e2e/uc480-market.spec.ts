import {test,expect} from "@playwright/test";
import {build} from "esbuild";

// Mount the shipping component with two independent offers. No fixture endpoint,
// deployment flag or extra published Drop is required by the application.
test("[#480 RD-01] [#480 RD-02] D-1 D-7 D-30 T-5 T-8 T-73 Studio homepage swipe, scroll and fallback",async({browser})=>{
  test.setTimeout(90000);
  const bundle=await build({stdin:{loader:"tsx",resolveDir:process.cwd(),contents:`
    import {createRoot} from "react-dom/client";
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
    if(path.endsWith(".jpg"))return route.fulfill({path:"public/feed-preview/hellodrop.jpg"});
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
    await swipe(-240,10);
    await expect(page.getByRole("heading",{name:"Garden Taco Box"})).toBeVisible();
    await expect(page.getByText("Swipe for more Drops")).toHaveCount(0);
    await expect(film).toHaveCount(1);await expect(film).toHaveJSProperty("muted",true);
    await page.getByText("View details").click();await expect(page).toHaveURL(origin+"/prosper/studio/taco");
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
    await page.evaluate(()=>scrollTo(0,0));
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
  }finally{await page.close();}
});
