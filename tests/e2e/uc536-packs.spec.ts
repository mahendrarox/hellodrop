import {test,expect} from "@playwright/test";
import {build} from "esbuild";

test("[#517 RD-01] [#517 RD-02] [#536 RD-01] [#536 RD-02] D-23 D-50 C-13 T-33 mobile catalog pack switching preserves selected checkout and source",async({browser})=>{
  test.setTimeout(90000);
  const bundle=await build({stdin:{loader:"tsx",resolveDir:process.cwd(),contents:`
    import {createRoot} from "react-dom/client";
    import {brandStyle} from "./lib/brand";
    import {Market} from "./app/p1a-preview/market";
    import {groupMarketPacks} from "./lib/feed/market-packs";
    Object.entries(brandStyle).forEach(([k,v])=>document.documentElement.style.setProperty(k,v));
    const names=["Thali","Silver","Gold","Family"];
    const now=Date.now(),params=new URLSearchParams(location.search);
    const cards=names.slice(0,Number(params.get("n")||4)).map((name,i)=>({
      restaurant:{name:"Test Kitchen",address:"1 Test Way",lat:params.has("noCoords")?null:33.24,lng:params.has("noCoords")?null:-96.8},area:{slug:"prosper",name:"Prosper",time_zone:"America/Chicago"},cuisine:{label:"Indian"},
      drops:[{drop:{restaurant_id:"studio-"+i,slug:"drop-pack-"+i+"-1"},run:{id:"studio-pack-"+i+"-1",name:"Sankranti Party Pack "+name,short_name:null,
        price_cents:2000+i*1000,allergens:[],includes:["Contents "+name],description:name,poster_url:"/biryani.webp",video_url:"/biryani-motion.webm",
        opens_at:new Date(now-1000).toISOString(),closes_at:new Date(now+3600000).toISOString(),use_starts_at:new Date(now+7200000).toISOString(),
        initialAvailability:i===3?"sold_out":"open"}}]
    }));
    const direct=location.pathname.includes("/studio/");
    createRoot(document.getElementById("app")).render(<Market cards={groupMarketPacks(cards,now,direct?location.pathname.split("/").pop():undefined)}
      direct={direct} catalog sourceTag={params.get("hdsrc")||undefined} settings={{customerRehearsal:true}}/>);
  `},write:false,outdir:"out",jsx:"automatic",bundle:true,define:{"process.env.NODE_ENV":'"production"'}});
  const code=(ext:string)=>bundle.outputFiles.find(f=>f.path.endsWith(ext))!.text;
  const origin="http://127.0.0.1:41536",source="a".repeat(64);
  const requests:Record<string,unknown>[]=[];
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:1,reducedMotion:"reduce"});
  try{
    await page.route("**/*",async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin)return route.abort();
      if(url.pathname==="/api/simulation"){
        const input=route.request().postDataJSON();requests.push(input);
        const i=Number(String(input.version).match(/pack-(\d):1/)?.[1]),cents=2000+i*1000,soldOut=i===3;
        if(input.action!=="offer")return route.fulfill({status:409,json:{error:"unavailable"}});
        return route.fulfill({json:{version:input.version,name:"Sankranti Party Pack "+["Thali","Silver","Gold","Family"][i],seller:"Test Kitchen",
          free:soldOut?0:12,soldOut,quantity:20,cents,limit:2,prices:[{tax:0,total:cents},{tax:0,total:cents*2}],taxMode:"included",zone:"America/Chicago",
          pickupStart:"2027-01-17T00:00:00Z",pickupEnd:"2027-01-17T02:00:00Z",claimWindow:{asOf:Date.now(),closesAt:Date.now()+3600000}}});
      }
      if(url.pathname==="/app.js")return route.fulfill({body:code(".js"),contentType:"text/javascript"});
      if(url.pathname==="/hellodrop.svg")return route.fulfill({path:"public/hellodrop.svg",contentType:"image/svg+xml"});
      if(url.pathname==="/biryani.webp"||url.pathname==="/biryani-motion.webm")return route.fulfill({path:"public/p1a-fixtures"+url.pathname});
      if(url.pathname.endsWith(".png"))return route.fulfill({path:"public/feed-preview/hellodrop.png"});
      return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}'+code(".css")+'</style><div id="app"></div><script src="/app.js"></script>'});
    });
    for(const width of [320,390,430]){
      await page.setViewportSize({width,height:844});
      for(const n of [2,4]){
        await page.goto(origin+"/?n="+n);
        const tabs=page.getByTestId("pack-tabs").getByRole("button");
        await expect(tabs).toHaveCount(n);
        await expect(tabs).toHaveText(["Thali","Silver","Gold","Family"].slice(0,n));
        await expect(page.getByRole("button",{name:"Play with sound"})).toBeVisible();
        expect(await page.evaluate(()=>{
          const box=(s:string)=>document.querySelector(s)!.getBoundingClientRect();
          const t=box(".market-packs");
          const buttons=Array.from(document.querySelectorAll(".market-packs button"));
          const gap=buttons[1].getBoundingClientRect().left-buttons[0].getBoundingClientRect().right;
          return Math.abs(gap-8)<1&&document.documentElement.scrollWidth===innerWidth&&t.top>=box(".p1a-content > p").bottom-1&&
            t.bottom<=box(".market-title").top&&
            [...document.querySelectorAll(".market-packs button")].every(b=>b.getBoundingClientRect().height>=44&&b.getBoundingClientRect().width>=44);
        })).toBe(true);
        for(let i=0;i<n;i++){
          await tabs.nth(i).focus();await page.keyboard.press("Enter");
          await expect(tabs.nth(i)).toHaveAttribute("aria-pressed","true");
          await expect(tabs.nth(i)).toBeFocused();
          await expect(tabs.nth(i)).toHaveCSS("background-color","rgb(255, 255, 255)");
          if(i===3)await expect(page.getByRole("button",{name:"Sold out"})).toBeDisabled();
          else await expect(page.getByRole("button",{name:"Claim for $"+(20+i*10)})).toBeEnabled();
        }
        expect(requests.every(x=>x.action==="offer")).toBe(true);
      }
    }
    await page.goto(origin+"/?n=1");await expect(page.getByTestId("pack-tabs")).toHaveCount(0);
    await page.goto(origin+"/prosper/studio/drop-pack-1-1?hdsrc="+source);
    const tabs=page.getByTestId("pack-tabs").getByRole("button");
    await expect(tabs.nth(1)).toHaveAttribute("aria-pressed","true");
    await expect(page.getByTestId("pack-tabs")).toHaveCSS("padding-left","16px");
    await expect(page.getByTestId("pack-tabs")).toHaveCSS("padding-right","16px");
    await expect(page.locator(".more-info-title")).toHaveCSS("padding-top","4px");
    await page.evaluate(()=>{
      let calls=0;
      Object.defineProperty(navigator.geolocation,"getCurrentPosition",{configurable:true,value:(ok:PositionCallback)=>{
        calls++;document.body.dataset.distanceCalls=String(calls);
        ok({coords:{latitude:33.25,longitude:-96.81}} as GeolocationPosition);
      }});
    });
    await expect(page.locator("body")).not.toHaveAttribute("data-distance-calls","1");
    await page.getByRole("button",{name:"Check distance"}).click();
    await expect(page.getByText(/~\d+\.\d mi away/)).toBeVisible();
    await expect(page.locator("body")).toHaveAttribute("data-distance-calls","1");
    await expect(page.getByRole("button",{name:"Claim for $30"})).toBeEnabled();
    await tabs.nth(2).click();await expect(page.getByRole("button",{name:"Claim for $40"})).toBeEnabled();
    await expect(page).toHaveURL(origin+"/prosper/studio/drop-pack-2-1?hdsrc="+source);
    expect(requests.some(x=>x.version==="pack-2:1"&&x.sourceToken===source)).toBe(true);
    for(const code of [1,3]){
      await page.goto(origin+"/prosper/studio/drop-pack-1-1");
      await page.evaluate(code=>Object.defineProperty(navigator.geolocation,"getCurrentPosition",{configurable:true,value:(_:PositionCallback,fail:PositionErrorCallback)=>{
        document.body.dataset.distanceCalls="1";fail({code,message:"fixture"} as GeolocationPositionError);
      }}),code);
      await expect(page.locator("body")).not.toHaveAttribute("data-distance-calls","1");
      await page.getByRole("button",{name:"Check distance"}).click();
      await expect(page.getByText("Couldn’t check distance. Open Maps instead.")).toBeVisible();
      await expect(page.getByRole("link",{name:"1 Test Way"})).toBeVisible();
      await expect(page.getByRole("button",{name:"Claim for $30"})).toBeEnabled();
    }
    await page.goto(origin+"/prosper/studio/drop-pack-1-1?noCoords=1");
    await expect(page.getByRole("button",{name:"Check distance"})).toHaveCount(0);
    await expect(page.getByRole("link",{name:"1 Test Way"})).toBeVisible();
    expect(requests.every(x=>x.action==="offer")).toBe(true);
  }finally{await page.close();}
});
