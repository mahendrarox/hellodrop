import {test,expect,type Page,type TestInfo} from "@playwright/test";
import {readFileSync} from "node:fs";
const active=(page:Page)=>page.locator('[data-testid="p1a-slide"][data-active="true"]');
async function open(page:Page,key:string,width=390,height=762){
  await page.setViewportSize({width,height});
  const response=await page.goto("/?p1a="+key);expect(response?.status()).toBe(200);
  await expect(page.getByTestId("p1a-viewport")).toBeVisible();
  await expect(active(page)).toBeVisible();
  await expect(active(page).locator("img")).toHaveJSProperty("complete",true);
  await page.evaluate(()=>document.fonts.ready);
}
async function comparison(page:Page,info:TestInfo,key:string,width:number,height:number){
  const rendered=await page.getByTestId("p1a-viewport").screenshot({animations:"disabled",scale:"css"});
  const reference=readFileSync("tests/fixtures/p1a-references/"+key+"-face.webp");
  const comparison=await page.context().newPage();
  try {
    await comparison.setViewportSize({width:width*2+24,height:height+40});
    await comparison.setContent(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;display:flex;gap:24px;background:#080808;color:white;font:14px system-ui}figcaption{height:34px;display:grid;place-items:center}figure{margin:0}img{display:block;width:${width}px;height:${height}px;object-fit:fill}</style><figure><figcaption>Approved mockup</figcaption><img src="data:image/webp;base64,${reference.toString("base64")}"></figure><figure><figcaption>P1a rendered</figcaption><img src="data:image/png;base64,${rendered.toString("base64")}"></figure>`);
    await comparison.locator("img").evaluateAll(async imgs=>{await Promise.all(imgs.map(i=>(i as HTMLImageElement).decode()))});
    await info.attach(key+"-face-comparison-"+width,{body:await comparison.screenshot({scale:"css"}),contentType:"image/png"});
  }finally{await comparison.close();}
}
test("[#302 RD-01] D-10–D-16 exact face stack and 390px thali, taco, biryani screenshots",async({page},info)=>{
  const cases=[["thali","Saffron Table","Thali for Two","$24","6 left","Jan 4–14 · Prosper"],["taco","Casa Lumbre","Taco Family Box","$25","18 left","Thu, 5–8 PM · Frisco"],["biryani","Saffron Table","Biryani Family Tray","$32","9 left","Fri, 5–8 PM · Prosper"]];
  for(const [key,restaurant,title,price,fact,quiet] of cases){
    await open(page,key);
    const face=active(page);
    await expect(face.getByTestId("p1a-restaurant")).toHaveText(restaurant);
    await expect(face.getByTestId("p1a-name")).toHaveText(title);
    await expect(face.getByTestId("p1a-price")).toHaveText(price);
    await expect(face.getByTestId("p1a-fact")).toHaveText(fact);
    await expect(face.getByTestId("p1a-quiet")).toHaveText(quiet);
    await expect(face.getByTestId("p1a-restaurant")).toHaveCSS("font-size","15px");
    await expect(face.getByTestId("p1a-restaurant")).toHaveCSS("color","rgba(255, 255, 255, 0.72)");
    await expect(face.getByTestId("p1a-name")).toHaveCSS("font-size","36px");
    await expect(face.getByTestId("p1a-name")).toHaveCSS("font-weight","800");
    await expect(face.getByTestId("p1a-facts")).toHaveCSS("font-size","20px");
    await expect(face.getByTestId("p1a-action")).toHaveCSS("height","56px");
    await expect(face.getByTestId("p1a-action")).toHaveCSS("background-color","rgb(255, 255, 255)");
    await expect(face.getByRole("button",{name:"Back soon",exact:true})).toBeDisabled();
    const expected=["p1a-restaurant",...(key!=="taco"?["p1a-pills"]:[]),"p1a-name","p1a-facts","p1a-action","still-pickup"];
    await expect(face.getByTestId("still-pickup").getByTestId("p1a-quiet")).toHaveText(quiet);
    expect(await face.getByTestId("p1a-content").locator(":scope > *").evaluateAll(els=>els.map(e=>e.getAttribute("data-testid")))).toEqual(expected);
    if(key==="taco")await expect(face.getByTestId("p1a-pills")).toHaveCount(0);
    else {
      await expect(face.getByTestId("p1a-pills").locator("span")).toHaveText(["Thali","Biryani"]);
      await expect(face.getByTestId("p1a-pills").locator('[data-selected="true"]')).toHaveText(key==="thali"?"Thali":"Biryani");
    }
    // P1b adds the existing quiet-line opener; still exactly one payment-position button.
    await expect(face.getByRole("button")).toHaveCount(key==="taco"?2:4);
    if(key!=="taco")for(const pill of await face.getByTestId("p1a-pills").getByRole("button").all())await expect(pill).toHaveCSS("min-height","44px");
    await expect(face.getByRole("button",{name:/^View details:/})).toHaveCount(1);
    await expect(face.locator("a,input,progress")).toHaveCount(0);
    await expect(face.getByTestId("p1a-content")).not.toContainText(/DropList|early access|creator|batch of|per person|only|hurry/i);
    await info.attach(key+"-face-390",{body:await page.getByTestId("p1a-viewport").screenshot({animations:"disabled",scale:"css"}),contentType:"image/png"});
    await comparison(page,info,key,390,762);
  }
});
test("[#302 RD-02] D-4 D-6 D-7 D-9 exact menu highlight and single restaurant",async({page})=>{
  await open(page,"thali");
  const menu=page.getByTestId("p1a-menu");
  await expect(menu.locator("button")).toHaveText(["Tacos","Indian","Pizza","Dim sum"]);
  const current=menu.locator('[data-current="true"]');
  await expect(current).toHaveText("Indian");await expect(current).toHaveCSS("color","rgb(255, 255, 255)");await expect(current).toHaveCSS("font-weight","700");
  for(const word of await menu.locator('[data-current="false"]').all()) {await expect(word).toHaveCSS("color","rgba(255, 255, 255, 0.72)");await expect(word).toHaveCSS("font-weight","400");}
  for(const word of await menu.locator("button").all()){await expect(word).toHaveCSS("text-decoration-line","none");await expect(word).toHaveCSS("min-height","44px");}
  await expect(page.getByTestId("p1a-header").getByTestId("logo-icon")).toHaveCount(1);
  await expect(page.getByTestId("p1a-header").getByTestId("logo-icon")).toHaveAttribute("width","34");
  await open(page,"single");await expect(page.getByTestId("p1a-menu")).toHaveCount(0);
});
test("[#302 RD-03] exact real-server payments-off state variants without links or checkout",async({page})=>{
  for(const [key,fact,state] of [["taco","18 left","live"],["scheduled","Opens Fri 10 AM","scheduled"],["held","All being claimed","live"],["sold-out","Sold out in 3 hours","sold_out"],["closed","Closed","closed"],["paused","18 left","live"]]){
    await open(page,key);
    const face=active(page);
    await expect(face).toHaveAttribute("data-state",state);
    await expect(face.getByTestId("p1a-fact")).toHaveText(fact);
    await expect(face.getByRole("button",{name:"Back soon",exact:true})).toBeDisabled();
    await expect(page.locator('a[href*="payment"],a[href*="checkout"],a[href*="pay.example"]')).toHaveCount(0);
    expect(await page.content()).not.toContain("pay.example.invalid");
  }
});
test("[#302 RD-04] D-13 D-46 exact whole-dollar facts, no progress on face",async({page})=>{
  await open(page,"taco");const face=active(page);
  await expect(face.getByTestId("p1a-price")).toHaveText("$25");await expect(face.getByTestId("p1a-fact")).toHaveText("18 left");
  await expect(face.getByTestId("p1a-facts").locator(":scope > *")).toHaveCount(2);
  await expect(face.getByTestId("p1a-content")).not.toContainText(/25 meals|25 units|\d+%|\$25\.00|only|hurry|per person/i);
  await expect(face.locator("progress,[role=progressbar]")).toHaveCount(0);
});
test("[#302 RD-05] poster-only and grey dimmed still sold out/closed/paused",async({page},info)=>{
  await page.emulateMedia({reducedMotion:"reduce"});await open(page,"thali");
  await expect(active(page).getByTestId("p1a-media")).toHaveCSS("filter","none");
  expect(await active(page).locator("img").evaluate((e:HTMLImageElement)=>e.naturalWidth)).toBe(691);
  await expect(page.locator("video")).toHaveCount(0);
  for(const key of ["sold-out","closed","paused"]){
    await open(page,key);await expect(active(page).getByTestId("p1a-media")).toHaveCSS("filter","grayscale(1) brightness(0.64)");
    await expect(active(page).locator("video")).toHaveCount(0);expect(await active(page).locator("img").evaluate((e:HTMLImageElement)=>e.naturalWidth)).toBe(691);
    await info.attach(key+"-fixture-still",{body:await page.getByTestId("p1a-viewport").screenshot({animations:"disabled",scale:"css"}),contentType:"image/png"});
  }
});
test("[#302 RD-06] D-1 centered 430px desktop column black no vertical or horizontal page scroll",async({page},info)=>{
  for(const key of ["thali","taco","biryani"]){
    await open(page,key,1440,840);
    const box=await page.getByTestId("p1a-viewport").boundingBox();expect(box).not.toBeNull();
    expect(box!.width).toBe(430);expect(box!.height).toBe(840);expect(box!.x).toBe(505);
    await expect(page.getByTestId("p1a-shell")).toHaveCSS("background-color","rgb(0, 0, 0)");
    expect(await page.evaluate(()=>({h:document.documentElement.scrollHeight,w:document.documentElement.scrollWidth,vh:innerHeight,vw:innerWidth}))).toEqual({h:840,w:1440,vh:840,vw:1440});
    await info.attach(key+"-face-wide-430",{body:await page.screenshot({animations:"disabled",scale:"css"}),contentType:"image/png"});
    await comparison(page,info,key,430,840);
  }
});
test("[#302 RD-01] L-15 poster preview data first response and original root preserved",async({page})=>{
  const res=await page.request.get("/?p1a=thali",{headers:{"User-Agent":"facebookexternalhit/1.1"}});expect(res.status()).toBe(200);
  const text=await res.text(); const head=text.split("</head>")[0];
  expect(head).toContain("Thali for Two at Saffron Table");expect(head).toContain("$24. Limited batch.");
  expect(head).toContain("thali-og.jpg");expect(head).toContain('content="1200"');expect(head).toContain('content="630"');expect(head).toContain("noindex, nofollow");
  await page.goto("/");await expect(page.getByTestId("hero-title")).toBeVisible();await expect(page.getByTestId("p1a-shell")).toHaveCount(0);
  for(const path of ["/r/fuzzys-taco-shop","/d/fuzzys-taco-shop-drop-1"]){const r=await page.request.get(path);expect(r.status()).toBe(200);}
});
