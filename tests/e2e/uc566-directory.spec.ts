import {test,expect} from "@playwright/test";
import {build} from "esbuild";

test("[#566 RD-01] [#566 RD-02] [#566 RD-03] [#566 RD-04] D-1 D-7 T-5 T-73 restaurant directory and independent Drop links",async({browser},info)=>{
 test.setTimeout(90000);
 const bundle=await build({stdin:{loader:"tsx",resolveDir:process.cwd(),contents:`
 import {createRoot} from "react-dom/client";
 import {Market} from "./app/p1a-preview/market";
 import {brandStyle} from "./lib/brand";
 import {resolveRestaurant} from "./lib/feed/directory";
 Object.entries(brandStyle).forEach(([k,v])=>document.documentElement.style.setProperty(k,v));
 const now=Date.now(),sold=location.search.includes("sold");
 const cards=["Biryani Tray","Thali","Family Pizza","Taco Box","Paneer Pulav","Goat Biryani"].map((name,i)=>({
 restaurant:{name:["Saffron Table","Saffron Table","Oak Pizza","Casa Taco","Green Leaf","Spice Lane"][i],address:(i||1)+" Test Way"},
 area:{slug:"frisco",name:"Frisco",time_zone:"America/Chicago"},cuisine:{label:i===2?"Pizza":i===3?"Tacos":"Indian"},
 drops:[{drop:{restaurant_id:"studio-"+i,slug:"drop-sample-"+i+"-1"},run:{id:"studio-sample-"+i+"-1",name,short_name:i===0?"Biryani":null,
 price_cents:[35,24,24,22,28,39][i]*100,occasion:i===0?"Sankranti Weekend · Feeds 4":"",allergens:[],includes:["Meal"],description:name,
 poster_url:"/"+["biryani","thali","pizza","taco","paneer-pulav","goat-biryani"][i]+".webp",video_url:null,
 opens_at:new Date(now-1000).toISOString(),closes_at:new Date(now+[11,13,14,24,25,48][i]*3600000).toISOString(),
 use_starts_at:"2027-01-17T00:00:00Z",initialAvailability:sold&&i===1?"sold_out":"open"}}]}));cards.push(cards.shift());cards.push(cards.shift());
 const [,area,restaurant,drop]=location.pathname.split("/");
 const card=restaurant&&resolveRestaurant(cards,area,restaurant,drop);
 const mode=location.hash;
 createRoot(document.getElementById("app")).render(restaurant&&!card?<h1>Not found</h1>:<Market sample={mode==="#sample"} joined={mode==="#joined"} hasPass={mode==="#pass"} friendly={!!card} direct={!!card} catalog cards={card?[card]:cards} settings={{customerRehearsal:true}}/>);
 `},bundle:true,write:false,outdir:"out",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}});
 const code=(ext:string)=>bundle.outputFiles.find(f=>f.path.endsWith(ext))!.text;
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:"reduce"});
 const origin="http://127.0.0.1:41566";
 let reads=0;
 const shot=async(name:string)=>info.attach(name,{body:await page.screenshot(),contentType:"image/png"});
 try{
  await page.route("**/*",async route=>{
   const u=new URL(route.request().url());
   if(u.origin!==origin)return route.abort();
   if(u.pathname==="/api/simulation"){
    reads++;
    const data=route.request().postDataJSON();
    if(data.action!=="offer")return route.abort();
    const i=Number(data.version.split("-")[1].split(":")[0]),cents=[35,24,24,22,28,39][i]*100;
    const soldOut=i===1&&page.url().includes("sold");
    return route.fulfill({json:{version:data.version,name:["Biryani Tray","Thali","Family Pizza","Taco Box","Paneer Pulav","Goat Biryani"][i],seller:["Saffron Table","Saffron Table","Oak Pizza","Casa Taco","Green Leaf","Spice Lane"][i],free:soldOut?0:13-i,soldOut,quantity:20,cents,limit:1,prices:[{tax:0,total:cents}],taxMode:"included",zone:"America/Chicago",pickupStart:"2027-01-17T00:00:00Z",pickupEnd:"2027-01-17T02:00:00Z",claimWindow:{asOf:Date.now(),closesAt:Date.now()+[11,13,14,24,25,48][i]*3600000}}});
   }
   if(u.pathname.endsWith(".webp"))return route.fulfill({path:"public/feed-preview"+u.pathname});
   if(u.pathname==="/hellodrop.svg")return route.fulfill({path:"public/hellodrop.svg",contentType:"image/svg+xml"});
   if(u.pathname==="/app.js")return route.fulfill({body:code(".js"),contentType:"text/javascript"});
   return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}'+code(".css")+'</style><div id="app"></div><script src="/app.js"></script>'});
  });
  const open=async(path:string,label:string)=>{
   await page.goto(origin+"/frisco"+path);
   await expect(page.locator(".market-offer")).toContainText(label);
   await page.locator(".market-art").first().evaluate((im:HTMLImageElement)=>im.decode());
  };
  await open("","Claim for $35");
  const count=page.locator(".dir-count");
  await expect(count).toContainText("1/5 restaurants");
  for(const width of [320,430,390]){
   await page.setViewportSize({width,height:844});
   expect(await page.locator(".market-toolbar").evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  }
  await shot("01-city");
  await count.click();
  const rows=page.locator(".dir-sheet>button");
  await expect(rows).toHaveCount(5);
  await expect(rows.first()).toContainText("Biryani $35 · Thali $24");
  await page.locator(".dir-sheet img").evaluateAll(images=>Promise.all(images.map(i=>(i as HTMLImageElement).decode())));
  await shot("02-list");
  await page.locator(".dir-sheet .dir-heading button").click();
  await page.locator(".dir-city").click();
  await expect(page.getByRole("link",{name:"Prosper",exact:true})).toHaveAttribute("href","/prosper");
  await page.locator(".dir-sheet .dir-heading button").click();
  await count.click();
  await rows.nth(1).click();
  await expect(count).toContainText("2/5");
  await page.getByRole("button",{name:"Indian",exact:true}).click();
  await expect(count).toContainText("1/3");
  await open("/saffron-table","Claim for $35");
  await expect(count).toHaveCount(0);
  await shot("03-restaurant");
  await open("/saffron-table/thali","Claim for $24");
  await shot("04-thali");
  const length=await page.evaluate(()=>history.length);
  await page.getByRole("button",{name:/^Biryani Tray/}).click();
  await expect(page).toHaveURL(/\/biryani$/);
  expect(await page.evaluate(()=>history.length)).toBe(length);
  await open("/saffron-table/thali?sold","Sold out");
  await shot("06-sold-out");
  await page.getByRole("button",{name:/^Biryani Tray/}).click();
  await expect(page.locator(".market-offer")).toContainText("Claim for $35");
  await open("/oak-pizza","Claim for $24");
  await expect(page.getByTestId("pack-tabs")).toHaveCount(0);
  await shot("07-single");
  for(const path of ["/saffron-tabl","/saffron-table/thalii"]){
   await page.goto(origin+"/frisco"+path);
   await expect(page.locator(".market-offer")).toHaveCount(0);
   await expect(page.getByText("Not found")).toBeVisible();
  }
  for(const path of ["","/saffron-table","/saffron-table/thali"]){
   for(const mode of ["new","pass","joined"]){
    await page.goto(origin+"/frisco"+path+"?visitor="+mode+"#"+mode);
    await expect(page.getByTestId("p1a-name")).toBeVisible();
    const corner=page.locator(".market-toolbar .alert-link");
    if(mode==="joined")await expect(corner).toHaveCount(0);
    else await expect(corner).toContainText(mode==="pass"?"My passes":"Alerts");
   }
  }
  await page.goto(origin+"/frisco#sample");
  await expect(page.getByText("Sample · Claim unavailable")).toBeDisabled();
  const before=reads;
  await page.getByRole("button",{name:/^Thali/}).click();
  await expect(page.getByTestId("p1a-name")).toHaveText("Thali");
  await expect(page.locator("form")).toHaveCount(0);
  expect(reads).toBe(before);
 }finally{await page.close();}
});
