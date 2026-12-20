import { test, expect, type Page } from "@playwright/test";

const active = (page: Page) => page.locator('[data-testid="p1a-slide"][data-active=true]');
const path = "/prosper/saffron-table/";

test("[#329 RD-01] D-1 D-22 T-3 food stays clear above the compact switch on phones", async ({page}, info) => {
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/?p1a=motion");
  await expect(active(page).getByTestId("p1a-pills")).toHaveCount(0);
  await page.getByRole("button", {name:"Indian",exact:true}).click();
  const slide = active(page);
  await expect(slide.getByTestId("p1a-restaurant")).toHaveText("Saffron Table · Prosper");
  await expect(slide.getByTestId("p1a-pills").getByRole("button")).toHaveText(["Thali","Biryani"]);
  await expect(slide.getByTestId("p1a-action")).toBeDisabled();
  await expect(slide.locator("video")).toHaveCount(0);
  for(const [width,height] of [[320,568],[390,740],[430,860]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(()=>document.fonts.ready);
    const top = await slide.getByTestId("p1a-content").boundingBox();
    expect(top!.y).toBeGreaterThan(height * .46);
    const tabs = slide.getByTestId("p1a-pills");
    expect((await tabs.boundingBox())!.y).toBeGreaterThan(height * .5);
    for (const button of await tabs.getByRole("button").all())
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const menu = page.getByTestId("p1a-menu");
    expect(await menu.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.scrollHeight])).toEqual([width,height]);
    await info.attach("staging-biryani-"+width, {body:await page.screenshot({scale:"css"}),contentType:"image/png"});
  }
});

test("[#329 RD-02] D-23 D-24 D-47 T-3 T-7 switching dishes updates the entire offer and deep link", async ({page}) => {
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.goto("/?p1a=motion");
  await page.getByRole("button",{name:"Indian",exact:true}).click();
  const slide=active(page);
  for(const [id,name,price,count,when,summary] of [
    ["biryani","Biryani Family Tray","$32","9 left","Fri, 5–8 PM","Chicken biryani + raita · Serves 4"],
    ["thali","Thali for Two","$24","6 left","Jan 4–14","2 curries, dal + naan · Serves 2"],
  ]){
    if(id==="thali") await slide.getByRole("button",{name:"Thali",exact:true}).click();
    await expect(page).toHaveURL(new RegExp(path+id+"$"));
    await expect(page).toHaveTitle(name+" at Saffron Table");
    await expect(slide.getByTestId("p1a-name")).toHaveText(name);
    await expect(slide.getByTestId("p1a-price")).toHaveText(price);
    await expect(slide.getByTestId("p1a-fact")).toHaveText(count);
    await expect(slide.getByTestId("p1a-facts")).toContainText(when);
    await expect(slide.locator(".food-summary")).toHaveText(summary);
    await expect(slide.locator(".p1a-poster")).toHaveAttribute("src","/feed-preview/"+id+".webp");
    await expect.poll(()=>slide.locator("video").evaluate((v:HTMLVideoElement)=>
      v.muted && !v.paused && v.currentTime>.1 && v.currentSrc)).toMatch(new RegExp("/feed-preview/"+id+"\\.(mp4|webm)$"));
    await slide.getByTestId("p1a-quiet").click();
    const details=page.getByRole("dialog");
    await expect(details.getByTestId("p1b-name")).toHaveText(name);
    await expect(details).toContainText(price+" total");
    await expect(details).toContainText(when);
    await page.keyboard.press("Escape");
  }
  await page.keyboard.press("ArrowRight");
  await expect(slide.getByTestId("p1a-pills")).toHaveCount(0);
  await page.keyboard.press("ArrowLeft");
  await expect(slide.getByTestId("p1a-name")).toHaveText("Thali for Two");
  await page.reload();
  await expect(slide.getByTestId("p1a-name")).toHaveText("Thali for Two");
  await expect(slide.getByRole("button",{name:"Thali",exact:true})).toHaveAttribute("aria-pressed","true");
});

test("[#329 RD-03] D-30 O-13 T-70 failed media keeps the right poster, gestures and disabled checkout",async({page})=>{
  await page.route("**/feed-preview/*.{mp4,webm}",route=>route.abort());
  await page.goto(path+"biryani");
  const slide=active(page);
  const poster=slide.locator(".p1a-poster");
  await expect(poster).toHaveAttribute("src","/feed-preview/biryani.webp");
  await expect.poll(()=>poster.evaluate((el:HTMLImageElement)=>el.naturalWidth)).toBeGreaterThan(0);
  await expect(slide.getByRole("button",{name:"Back soon"})).toBeDisabled();
  await expect(slide.locator("a")).toHaveCount(0);
  await slide.getByRole("button",{name:"Biryani Family Tray"}).click();
  await expect(page.getByRole("dialog")).toContainText("Cucumber raita");
  await page.keyboard.press("Escape");
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("dialog")).toBeVisible();
});
