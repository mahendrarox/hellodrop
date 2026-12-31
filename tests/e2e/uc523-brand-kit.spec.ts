import { test,expect } from "@playwright/test";
import { PNG } from "pngjs";
import jsQR from "jsqr";
import { expectOfficialLogo } from "./fixtures/official-logo";

test("[#523 RD-01] [#523 RD-03] D-1 D-7 S-3 T-5 T-73 T-104 kit artwork over black and white in mobile headers",async({page},info)=>{
  for(const path of ["/for-restaurants","/studio/discover"]){
    await page.goto(path);
    const mark=page.getByTestId("logo-lockup").first();
    await expectOfficialLogo(mark);
    for(const width of [320,390,430]){
      await page.setViewportSize({width,height:844});
      await expect(mark).toBeInViewport({ratio:0.99});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      for(const background of ["black","white"]){
        await mark.evaluate((el,color)=>{el.style.backgroundColor=color;},background);
        await expect(mark).toHaveCSS("background-color", background==="black" ? "rgb(0, 0, 0)" : "rgb(255, 255, 255)");
        await info.attach(path.slice(1).replace("/","-")+"-"+width+"-"+background,{
          body:await mark.screenshot(),contentType:"image/png"});
      }
      await mark.evaluate(el=>el.style.removeProperty("background-color"));
    }
  }
});

test("[#523 RD-02] [#523 RD-03] D-7 X-8 T-33 T-104 the displayed QR with the bubble still scans",async({page})=>{
  await page.goto("/pass-preview");
  const qr=page.getByTestId("pass-qr");
  await expect(qr).toBeVisible();
  await expect(qr.locator("span")).toHaveCSS("background-image",/icon\.svg/);
  await page.evaluate(async()=>{const i=new Image();i.src="/icon.svg";await i.decode();});
  function decode(raw:Buffer){
    const png=PNG.sync.read(raw);
    return jsQR(new Uint8ClampedArray(png.data),png.width,png.height)?.data;
  }
  const original=await qr.locator("img").getAttribute("src");
  const payload=decode(Buffer.from(original!.split(",")[1],"base64"));
  expect(!!payload).toBe(true);
  for(const width of [320,390,430]){
    await page.setViewportSize({width,height:844});
    const rendered=await qr.screenshot();
    const pixels=PNG.sync.read(rendered);
    let red=0;
    for(let i=0;i<pixels.data.length;i+=4)
      if(pixels.data[i]===229&&pixels.data[i+1]===9&&pixels.data[i+2]===20)red++;
    expect(red).toBeGreaterThan(15);
    expect(decode(rendered)===payload).toBe(true);
  }
});
