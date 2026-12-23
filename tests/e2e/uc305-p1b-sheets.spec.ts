import {test,expect,type Page,type TestInfo} from "@playwright/test";
import {readFileSync} from "node:fs";
const face=(page:Page)=>page.locator('[data-testid="p1a-slide"][data-active="true"]');
const details=(page:Page)=>page.getByRole("dialog",{name:"Drop details"});
const about=(page:Page)=>page.getByRole("dialog",{name:"About HelloDrop"});
async function open(page:Page,key="taco",width=390,height=762){
  await page.setViewportSize({width,height});
  expect((await page.goto("/?p1a="+key))?.status()).toBe(200);
  await expect(face(page)).toBeVisible();
  await expect(face(page).locator("img")).toHaveJSProperty("complete",true);
  await page.evaluate(()=>document.fonts.ready);
}
async function drag(page:Page,x:number,y:number,dx:number,dy:number){
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:8});await page.mouse.up();
}
async function compare(page:Page,info:TestInfo,name:string,width:number,height:number){
  const rendered=await page.getByTestId("p1a-viewport").screenshot({animations:"disabled",scale:"css"});
  const reference=readFileSync("tests/fixtures/p1b-references/"+name+".webp");
  await info.attach(name+"-rendered-"+width,{body:rendered,contentType:"image/png"});
  const compare=await page.context().newPage();
  try{
    await compare.setViewportSize({width:width*2+24,height:height+40});
    await compare.setContent(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;display:flex;gap:24px;background:#080808;color:white;font:14px system-ui}figure{margin:0}figcaption{height:34px;display:grid;place-items:center}img{display:block;width:${width}px;height:${height}px;object-fit:fill}</style><figure><figcaption>Approved mockup</figcaption><img src="data:image/webp;base64,${reference.toString("base64")}"></figure><figure><figcaption>P1b rendered</figcaption><img src="data:image/png;base64,${rendered.toString("base64")}"></figure>`);
    await compare.locator("img").evaluateAll(async imgs=>{await Promise.all(imgs.map(i=>(i as HTMLImageElement).decode()))});
    await info.attach(name+"-comparison-"+width,{body:await compare.screenshot({scale:"css"}),contentType:"image/png"});
  }finally{await compare.close();}
}
test("[#305 RD-01] exact v9 details for taco and thali, tap, key and vertical gesture",async({page})=>{
  for(const [key,name,description,includes,allergens,facts] of [
    ["taco","Taco Family Box","Twelve tacos, rice, beans, chips and salsa. Dinner for four to six.",["12 tacos","Rice, 16 oz","Beans, 16 oz","Chips and salsa"],["wheat","milk"],["Casa Lumbre · Frisco","Pickup","Thu, 5–8 PM","$25 total. No fees."]],
    ["thali","Thali for Two","A thali for two with curries, rice, bread and dessert.",["2 curries","Dal","Rice","Naan","Dessert"],["milk","wheat"],["Saffron Table · Prosper","Pickup","Jan 4–14","$24 total. No fees."]],
  ] as const){
    await open(page,key);
    await face(page).getByTestId("p1a-quiet").click();
    const sheet=details(page);
    await expect(sheet).toBeVisible();await expect(sheet.getByTestId("p1b-name")).toHaveText(name);
    await expect(sheet.getByTestId("p1b-description")).toHaveText(description);
    await expect(sheet.getByRole("heading",{name:"What you get"})).toBeVisible();
    await expect(sheet.getByTestId("p1b-includes").locator("li")).toHaveText([...includes]);
    await expect(sheet.getByRole("heading",{name:"Contains"})).toBeVisible();
    await expect(sheet.getByTestId("p1b-allergens").locator("li")).toHaveText([...allergens]);
    await expect(sheet.getByTestId("p1b-allergens")).toContainText("Ask the restaurant about other allergies");
    await expect(sheet.locator("dt")).toHaveText(["Where","How","When","Price"]);await expect(sheet.locator("dd")).toHaveText([...facts]);
    await expect(sheet.getByRole("timer")).toHaveAccessibleName(/^Closes in /);
    expect(await sheet.getByTestId("p1b-details-content").locator(":scope > *").evaluateAll(els=>els.map(e=>e.getAttribute("data-testid")??e.className))).toEqual(["p1b-name","drop-clock","p1b-description","p1b-includes","p1b-allergens","p1b-facts","p1b-share","p1b-action"]);
    await expect(sheet.getByRole("button",{name:"Back soon"})).toBeDisabled();
    await expect(sheet).not.toContainText(/DropList|Shared by|Your pass|early access/i);
    await expect(sheet.locator("a,input")).toHaveCount(0);
    await sheet.getByTestId("p1b-handle").click();
    await expect(sheet).toHaveCount(0);
  }
  await page.keyboard.press("ArrowUp");await expect(details(page)).toBeVisible();
  await page.keyboard.press("Escape");await expect(details(page)).toHaveCount(0);
  // Keep the exact original mouse-drag requirement; an image must not
  // start browser-native HTML drag-and-drop instead of the feed gesture.
  await expect(face(page).locator("img")).toHaveAttribute("draggable","false");
  await drag(page,180,300,80,-30);await expect(details(page)).toHaveCount(0);
  await drag(page,180,300,10,-80);await expect(details(page)).toBeVisible();
  await page.keyboard.press("Escape");await expect(details(page)).toHaveCount(0);
  // A real touch sequence exercises the same pointer path on the phone.
  if(await page.evaluate(()=>navigator.maxTouchPoints>0)){
    const cdp=await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:180,y:300}]});
    for(let i=1;i<=8;i++)await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:180+i*1.25,y:300-i*10}]});
    await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    await cdp.detach();await expect(details(page)).toBeVisible();
  }
});
test("[#305 RD-02] about sheet exact content, genuine links, hidden gated features",async({page})=>{
  await open(page);await page.getByTestId("p1b-mark").click();
  const sheet=about(page);await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId("logo-lockup")).toHaveCount(1);
  await expect(sheet.getByRole("heading",{name:"How drops work"})).toBeVisible();
  await expect(sheet.locator("ol li")).toHaveText(["Claim a drop before it runs out","Pay once. The price is the whole price","Show your pass at the restaurant"]);
  await expect(sheet.getByTestId("p1b-current-area")).toHaveText("Frisco");
  await expect(sheet.getByRole("button",{name:"Change",exact:true})).toBeEnabled();
  for(const [label,path] of [["For restaurants","/for-restaurants"],["Terms","/terms"],["Privacy","/privacy"]]){
    await expect(sheet.getByRole("link",{name:label,exact:true})).toHaveAttribute("href",path);
    expect((await page.request.get(path)).status()).toBe(200);
  }
  await expect(sheet).not.toContainText(/DropList|My passes|Text us|creator|early access/i);
});
test("[#305 RD-03] overlay, focus containment and return, isolated scroll, close directions",async({page})=>{
  await open(page,"taco",390,580);
  const control=face(page).getByTestId("p1a-quiet");
  await control.click();const sheet=details(page);
  await expect(sheet.getByTestId("p1b-handle")).toBeFocused();
  await page.keyboard.press("Shift+Tab");await expect(sheet.getByRole("button",{name:"Back to videos"})).toBeFocused();
  await page.keyboard.press("Shift+Tab");await expect(sheet.getByRole("button",{name:"Share"})).toBeFocused();
  await page.keyboard.press("Tab");await expect(sheet.getByRole("button",{name:"Back to videos"})).toBeFocused();
  await page.keyboard.press("Tab");await expect(sheet.getByTestId("p1b-handle")).toBeFocused();
  const scroll=sheet.getByTestId("p1b-scroll");
  expect(await scroll.evaluate(e=>e.scrollHeight>e.clientHeight)).toBe(true);
  await scroll.evaluate(e=>{e.scrollTop=e.scrollHeight;});expect(await scroll.evaluate(e=>e.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(()=>[document.documentElement.scrollHeight,innerHeight])).toEqual([580,580]);
  await scroll.evaluate(e=>{e.scrollTop=0;});
  await page.keyboard.press("Escape");await expect(control).toBeFocused();await expect(sheet).toHaveCount(0);
  await control.click();await page.getByTestId("p1b-backdrop").click({position:{x:15,y:8}});await expect(sheet).toHaveCount(0);
  await control.click();
  // Focus no longer scrolls the viewport to the entering sheet. Wait for
  // the actual slide-up to finish before deriving real pointer coordinates.
  await expect(sheet).toBeInViewport({ratio:0.99});
  await expect.poll(()=>sheet.evaluate(e=>e.getAnimations().every(a=>a.playState!=="running"))).toBe(true);
  await expect.poll(()=>scroll.evaluate(e=>e.scrollTop)).toBe(0);
  const box=await sheet.boundingBox();expect(box).not.toBeNull();
  const x=box!.x+150,y=box!.y+60;
  // Prove the swipe starts on visible sheet content, not below the screen.
  expect(await sheet.evaluate((e,p)=>e.contains(document.elementFromPoint(p.x,p.y)),{x,y})).toBe(true);
  await drag(page,x,y,4,80);await expect(sheet).toHaveCount(0);
  await page.getByTestId("p1b-mark").click();await about(page).getByTestId("p1b-handle").click();await expect(page.getByTestId("p1b-mark")).toBeFocused();
});
test("[#305 RD-04] exact current address in native share and clipboard fallback, no raw link",async({page})=>{
  await page.addInitScript(()=>{
    const calls:{native:unknown[];copy:string[]}={native:[],copy:[]};
    Object.defineProperty(window,"__shareCalls",{value:calls});
    Object.defineProperty(navigator,"share",{configurable:true,value:async(data:unknown)=>{calls.native.push(data);}});
    Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async(url:string)=>{calls.copy.push(url);}}});
  });
  const calls=()=>page.evaluate(()=>(window as unknown as {__shareCalls:{native:unknown[];copy:string[]}}).__shareCalls);
  await open(page);await face(page).getByTestId("p1a-quiet").click();
  const url=page.url(),button=details(page).getByRole("button",{name:"Share"});
  await button.click();expect(await calls()).toEqual({native:[{title:"Taco Family Box",url}],copy:[]});
  await page.evaluate(()=>Object.defineProperty(navigator,"share",{configurable:true,value:undefined}));
  await button.click();await expect(details(page).getByRole("status")).toHaveText("Drop link copied.");
  expect(await calls()).toEqual({native:[{title:"Taco Family Box",url}],copy:[url]});
  await expect(details(page)).not.toContainText(url);await expect(details(page).locator("input,a")).toHaveCount(0);
});
test("[#305 RD-05] change area filters fixture feed and remembers area without geolocation",async({page})=>{
  await open(page,"taco");await page.getByTestId("p1b-mark").click();await about(page).getByRole("button",{name:"Change",exact:true}).click();
  const chooser=page.getByRole("dialog",{name:"Change area"});
  await expect(chooser.locator(".p1b-area-option")).toHaveText(["Frisco✓","Prosper"]);
  await expect(chooser.getByRole("button",{name:"Frisco"})).toHaveAttribute("aria-current","true");
  await chooser.getByRole("button",{name:"Prosper"}).click();await expect(page).toHaveURL(/\/prosper\/saffron-table\/biryani$/);
  await expect(face(page).getByTestId("p1a-name")).toHaveText("Biryani Family Tray");await expect(page.getByTestId("p1a-menu").locator("button")).toHaveText(["All","Indian","Pizza"]);
  await page.getByTestId("p1b-mark").click();await expect(about(page).getByTestId("p1b-current-area")).toHaveText("Prosper");
  const saved=(await page.context().cookies()).find(c=>c.name==="p1a_last_area");
  expect(saved).toMatchObject({value:"prosper",httpOnly:true,secure:true,sameSite:"Lax"});
  await open(page,"area-last");await expect(page).toHaveURL(/\/prosper\/saffron-table\/biryani$/);await expect(face(page).getByTestId("p1a-name")).toHaveText("Biryani Family Tray");
  await page.getByTestId("p1b-mark").click();await about(page).getByRole("button",{name:"Change",exact:true}).click();
  await page.getByRole("dialog",{name:"Change area"}).getByRole("button",{name:"Frisco"}).click();
  await expect(face(page).getByTestId("p1a-name")).toHaveText("Taco Family Box");
  await expect(page.getByTestId("p1a-menu").locator("button")).toHaveText(["Tacos","Dim sum"]);
});
test("[#305 RD-06] both sheets at 390px mobile and 430px wide column, side-by-side screenshots",async({page},info)=>{
  for(const [width,height,column] of [[390,762,390],[1440,840,430]]){
    await open(page,"taco",width,height);
    await face(page).getByTestId("p1a-quiet").click();
    await expect(details(page)).toBeVisible();
    const box=await details(page).boundingBox();expect(box!.width).toBe(column);expect(box!.x).toBe((width-column)/2);
    await compare(page,info,"details-sheet",column,height);
    await details(page).getByTestId("p1b-handle").click();
    await page.getByTestId("p1b-mark").click();await expect(about(page)).toBeVisible();
    const ab=await about(page).boundingBox();expect(ab!.width).toBe(column);expect(ab!.x).toBe((width-column)/2);
    await compare(page,info,"about-sheet",column,height);
    await about(page).getByTestId("p1b-handle").click();
    expect(await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth,document.documentElement.scrollHeight,innerHeight])).toEqual([width,width,height,height]);
    await expect(face(page).getByTestId("p1a-name")).toHaveText("Taco Family Box");
    await expect(face(page).getByRole("button",{name:"Back soon"})).toBeDisabled();
  }
});
