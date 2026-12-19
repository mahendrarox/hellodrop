import {test,expect,type Page,type TestInfo} from "@playwright/test";
import {readFileSync} from "node:fs";
const active=(page:Page)=>page.locator('[data-testid="p1a-slide"][data-active="true"]');
const title=(page:Page)=>active(page).getByTestId("p1a-name");
const current=(page:Page)=>page.getByTestId("p1a-menu").locator('[data-current="true"]');
async function open(page:Page,key:string,width=390,height=762){
  await page.setViewportSize({width,height});
  expect((await page.goto("/?p1a="+key))?.status()).toBe(200);
  await expect(active(page)).toBeVisible();
  await expect(active(page).locator(".p1a-poster")).toHaveJSProperty("complete",true);
}
async function drag(page:Page,x:number,y:number,dx:number,dy:number){
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:8});await page.mouse.up();
}
test("[#306 RD-01] halfway immediate menu highlight, swipe one restaurant, keyboard, direct menu and scroll",async({page})=>{
  await open(page,"taco");
  await expect(current(page)).toHaveText("Tacos");
  await page.mouse.move(340,300);await page.mouse.down();
  await page.mouse.move(210,300,{steps:5});await expect(current(page)).toHaveText("Tacos");
  await page.mouse.move(100,300,{steps:5});await expect(current(page)).toHaveText("Indian");
  await expect(title(page)).toHaveText("Taco Family Box");
  await page.mouse.up();await expect(title(page)).toHaveText("Biryani Family Tray");
  await page.keyboard.press("ArrowLeft");await expect(title(page)).toHaveText("Taco Family Box");
  await page.getByTestId("p1a-menu").getByRole("button",{name:"Pizza"}).click();
  await expect(title(page)).toHaveText("Two Pies + Knots");await expect(current(page)).toHaveText("Pizza");
  await open(page,"menu-long");
  const menu=page.getByTestId("p1a-menu");
  const count=await menu.getByRole("button").count();
  for(let i=0;i<count;i++)await page.keyboard.press("ArrowRight");
  expect(await menu.evaluate(e=>e.scrollLeft)).toBeGreaterThan(0);
  await expect.poll(async()=>current(page).evaluate(e=>{const a=e.getBoundingClientRect(),b=e.parentElement!.getBoundingClientRect();return a.left>=b.left-1&&a.right<=b.right+1;})).toBe(true);
  await open(page,"single");await expect(page.getByTestId("p1a-menu")).toHaveCount(0);
  await page.keyboard.press("ArrowRight");await expect(title(page)).toHaveText("Taco Family Box");
});
test("[#306 RD-02] pills update all face, media, details and share address; selection retained and pill swipe",async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"share",{configurable:true,value:async(data:unknown)=>{(window as unknown as {shared:unknown}).shared=data;}});
  });
  await open(page,"thali");
  const track=page.getByTestId("p1c-track");
  const position=await track.evaluate(e=>getComputedStyle(e).transform);
  const historyLength=await page.evaluate(()=>history.length);
  const pill=active(page).getByRole("button",{name:"Biryani",exact:true});
  await expect(pill).toHaveCSS("min-height","44px");await pill.click();
  await expect(pill).toHaveAttribute("aria-pressed","true");
  await expect(title(page)).toHaveText("Biryani Family Tray");
  await expect(active(page).getByTestId("p1a-price")).toHaveText("$32");
  await expect(active(page).getByTestId("p1a-fact")).toHaveText("9 left");
  await expect(active(page).getByTestId("p1a-quiet")).toHaveText("Fri, 5–8 PM · Prosper");
  await expect(active(page).locator(".p1a-poster")).toHaveAttribute("src","/p1a-fixtures/biryani.webp");
  await expect(current(page)).toHaveText("Indian");await expect(page).toHaveURL(/\/prosper\/saffron-table\/biryani$/);
  expect(await page.evaluate(()=>history.length)).toBe(historyLength);
  expect(await track.evaluate(e=>getComputedStyle(e).transform)).toBe(position);
  await active(page).getByTestId("p1a-quiet").click();
  const details=page.getByRole("dialog",{name:"Drop details"});
  await expect(details.getByTestId("p1b-name")).toHaveText("Biryani Family Tray");
  await expect(details.locator("dd").last()).toHaveText("$32 total. No fees.");
  await details.getByRole("button",{name:"Share"}).click();
  expect(await page.evaluate(()=>(window as unknown as {shared:unknown}).shared)).toEqual({title:"Biryani Family Tray",url:page.url()});
  await page.keyboard.press("Escape");
  const b=await pill.boundingBox();expect(b).not.toBeNull();
  await drag(page,b!.x+b!.width/2,b!.y+b!.height/2,100,0);
  await expect(title(page)).toHaveText("Taco Family Box");
  await page.keyboard.press("ArrowRight");await expect(title(page)).toHaveText("Biryani Family Tray");
});
test("[#306 RD-03] first-visit nudge once, reduced motion, gesture intent, no overflow",async({page})=>{
  await page.setViewportSize({width:390,height:762});
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.addInitScript(()=>{
    const holder=window as unknown as {nudgeSeen:boolean};holder.nudgeSeen=false;
    new MutationObserver(()=>{if(document.querySelector('[data-nudge="true"]'))holder.nudgeSeen=true;}).observe(document,{subtree:true,attributes:true,childList:true});
  });
  await page.goto("/frisco");
  await expect.poll(()=>page.evaluate(()=>(window as unknown as {nudgeSeen:boolean}).nudgeSeen)).toBe(true);
  await expect(page.getByTestId("p1c-track")).toHaveAttribute("data-nudge","false");
  await page.reload();await expect(title(page)).toHaveText("Taco Family Box");
  await expect(page.getByTestId("p1c-track")).toHaveAttribute("data-nudge","false");
  expect(await page.evaluate(()=>(window as unknown as {nudgeSeen:boolean}).nudgeSeen)).toBe(false);
  await page.evaluate(()=>localStorage.clear());await page.emulateMedia({reducedMotion:"reduce"});await page.goto("/frisco");
  await expect(page.getByTestId("p1c-track")).toHaveAttribute("data-nudge","false");
  await open(page,"thali");
  await drag(page,180,300,90,-30);await expect(title(page)).toHaveText("Taco Family Box");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await drag(page,180,300,10,-80);await expect(page.getByRole("dialog",{name:"Drop details"})).toBeVisible();await page.keyboard.press("Escape");
  for(const width of [390,430]){
    await page.setViewportSize({width,height:762});
    expect(await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth,document.documentElement.scrollHeight,innerHeight])).toEqual([width,width,762,762]);
  }
});
test("[#306 RD-03] [#305 RD-01] immediate upward swipe during both sideways snap directions",async({page})=>{
  await page.emulateMedia({reducedMotion:"no-preference"});
  await open(page,"thali");
  // Lengthen only the test's transition to make the in-flight hit-test
  // deterministic under CI load; real production duration remains 200ms.
  await page.addStyleTag({content:".p1a-track { transition-duration: 1200ms !important; }"});
  const track=page.getByTestId("p1c-track");
  const surface=page.getByTestId("p1c-gesture-surface");
  const box=await surface.boundingBox();expect(box).not.toBeNull();
  const sheet=page.getByRole("dialog",{name:"Drop details"});
  async function expectStationary(){
    expect(await surface.boundingBox()).toEqual(box);
    expect(await page.evaluate(()=>{
      const shell=document.querySelector<HTMLElement>('[data-testid="p1a-shell"]')!;
      const viewport=document.querySelector<HTMLElement>('[data-testid="p1a-viewport"]')!;
      return [scrollX,scrollY,shell.scrollLeft,shell.scrollTop,viewport.scrollLeft,viewport.scrollTop];
    })).toEqual([0,0,0,0,0,0]);
  }
  await expectStationary();
  for(const [dx,name] of [[80,"Taco Family Box"],[-80,"Thali for Two"]] as const){
    await drag(page,180,300,dx,-30);
    await expect.poll(()=>track.evaluate(e=>e.getAnimations().some(a=>a.playState==="running"))).toBe(true);
    // The outgoing inert slide still covers this point; the gesture surface
    // must be stationary, and the next pointerdown must not be lost.
    await drag(page,180,300,10,-80);
    await expect(sheet).toBeVisible();
    await expect(sheet.getByTestId("p1b-name")).toHaveText(name);
    await expect(sheet.getByTestId("p1b-handle")).toBeFocused();
    await expectStationary();
    // Check again after the actual sheet entry animation settles; scrolling
    // the feed is forbidden both while entering and while open.
    await expect.poll(()=>sheet.evaluate(e=>e.getAnimations().every(a=>a.playState!=="running"))).toBe(true);
    await expectStationary();
    await page.keyboard.press("Escape");await expect(sheet).toHaveCount(0);
    await expect.poll(()=>track.evaluate(e=>e.getAnimations().every(a=>a.playState!=="running"))).toBe(true);
    await expectStationary();
  }
});
test("[#306 RD-04] poster, active-only muted looping media, tap sound, reset, reduced motion and states",async({page})=>{
  await page.emulateMedia({reducedMotion:"no-preference"});
  await open(page,"motion");
  const video=()=>active(page).locator("video");
  await expect.poll(()=>video().evaluate((e:HTMLVideoElement)=>!e.paused&&e.muted&&e.loop&&e.playsInline)).toBe(true);
  expect(await page.locator("video").count()).toBeLessThanOrEqual(2);
  expect(await page.locator("video").evaluateAll(els=>els.filter(e=>!(e as HTMLVideoElement).paused).length)).toBe(1);
  await active(page).getByRole("button",{name:"Unmute video"}).click();
  await expect(video()).toHaveJSProperty("muted",false);
  await page.keyboard.press("ArrowRight");await expect(title(page)).toHaveText("Biryani Family Tray");
  await expect.poll(()=>video().evaluate((e:HTMLVideoElement)=>!e.paused&&e.muted)).toBe(true);
  // The staged food clip runs eight seconds. Observe real playback across
  // the clip, including the wrap, without seeking or relaxing the timeout.
  const playbackTime = () => video().evaluate((e: HTMLVideoElement) => e.currentTime);
  await expect.poll(playbackTime, { intervals: [100] }).toBeGreaterThan(1.5);
  await expect.poll(playbackTime, { intervals: [100] }).toBeGreaterThan(4.5);
  await expect.poll(playbackTime, { intervals: [100] }).toBeGreaterThan(6.5);
  await expect.poll(playbackTime, { intervals: [100] }).toBeLessThan(0.8);
  await expect(title(page)).toHaveText("Biryani Family Tray");
  await active(page).getByRole("button",{name:"Thali",exact:true}).click();
  await expect.poll(()=>video().evaluate((e:HTMLVideoElement)=>!e.paused&&e.muted)).toBe(true);
  await expect.poll(()=>video().evaluate((e:HTMLVideoElement)=>new URL(e.currentSrc).pathname)).toMatch(/^\/feed-preview\/thali\.(mp4|webm)$/);
  for(const key of ["motion-fail","motion-paused","motion-sold","motion-closed"]){
    if(key==="motion-fail"){const fail=page.waitForResponse(r=>r.url().endsWith("/missing-motion.webm"));await open(page,key);expect((await fail).status()).toBe(404);}else await open(page,key);
    await expect(video()).toHaveCount(0);
    await expect(active(page).locator(".p1a-poster")).toBeVisible();
    if(key!=="motion-fail")await expect(active(page).getByTestId("p1a-media")).toHaveCSS("filter","grayscale(1) brightness(0.64)");
  }
  await page.emulateMedia({reducedMotion:"reduce"});await open(page,"motion");await expect(page.locator("video")).toHaveCount(0);
});
test("[#306 RD-05] clean fixture direct link, OG initial response, redirects, original legacy and empty",async({page})=>{
  await page.setViewportSize({width:390,height:762});
  const path="/prosper/saffron-table/thali";
  const res=await page.request.get(path,{headers:{"User-Agent":"facebookexternalhit/1.1"}});expect(res.status()).toBe(200);
  const head=(await res.text()).split("</head>")[0];
  expect(head).toContain("Thali for Two at Saffron Table");expect(head).toContain("thali-og.jpg");expect(head).toContain('content="1200"');expect(head).toContain('content="630"');
  await page.goto(path);await expect(title(page)).toHaveText("Thali for Two");await expect(current(page)).toHaveText("Indian");
  await page.goto("/prosper");await expect(title(page)).toHaveText("Biryani Family Tray");await expect(page).toHaveURL(/\/prosper\/saffron-table\/biryani$/);
  for(const id of ["retired-taco","cancelled-taco","no-run-taco","unknown"]){
    await page.goto("/frisco/casa-lumbre/"+id);await expect(title(page)).toHaveText("Taco Family Box");await expect(page).toHaveURL(/\/frisco\/casa-lumbre\/taco$/);
  }
  await page.goto("/?p1a=empty");await expect(page.getByTestId("p1c-empty")).toContainText("No Drops near Frisco right now");
  await expect(page.getByTestId("p1a-menu")).toHaveCount(0);await expect(page.getByRole("link",{name:"See Drops in Prosper"})).toHaveAttribute("href","/prosper");
  for(const legacy of ["/","/r/fuzzys-taco-shop","/d/fuzzys-taco-shop-drop-1"])expect((await page.request.get(legacy)).status()).toBe(200);
});
async function compare(page:Page,info:TestInfo,key:string,width:number,height:number){
  const shot=await page.getByTestId("p1a-viewport").screenshot({animations:"disabled",scale:"css"});
  const reference=readFileSync("tests/fixtures/p1a-references/"+key+"-face.webp");
  const p=await page.context().newPage();
  try {
    await p.setViewportSize({width:width*2+24,height:height+36});
    await p.setContent(`<style>body{margin:0;display:flex;gap:24px;background:#080808;color:white;font:14px system-ui}figure{margin:0}figcaption{height:34px;display:grid;place-items:center}img{width:${width}px;height:${height}px;display:block}</style><figure><figcaption>Approved mockup</figcaption><img src="data:image/webp;base64,${reference.toString("base64")}"></figure><figure><figcaption>P1c rendered</figcaption><img src="data:image/png;base64,${shot.toString("base64")}"></figure>`);
    await p.locator("img").evaluateAll(async els=>{await Promise.all(els.map(e=>(e as HTMLImageElement).decode()));});
    await info.attach(key+"-p1c-comparison-"+width,{body:await p.screenshot({scale:"css"}),contentType:"image/png"});
  }finally{await p.close();}
}
test("[#306 RD-06] actual face screenshots and clean #304 artwork at both 390 and 430",async({page},info)=>{
  test.setTimeout(60_000);
  await page.emulateMedia({reducedMotion:"reduce"});
  for(const [width,height] of [[390,762],[430,840]]){
    for(const key of ["thali","taco","biryani"]){
      await open(page,key,width,height);
      await expect(active(page).getByTestId("p1a-restaurant")).toHaveCount(1);
      await compare(page,info,key,width,height);
    }
  }
  for(const key of ["thali","biryani"]){
    await info.attach(key+"-clean-poster",{body:readFileSync("public/p1a-fixtures/"+key+".webp"),contentType:"image/webp"});
    await info.attach(key+"-clean-og",{body:readFileSync("public/p1a-fixtures/"+key+"-og.jpg"),contentType:"image/jpeg"});
  }
});
