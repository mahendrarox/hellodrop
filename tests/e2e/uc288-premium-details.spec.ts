import { test, expect } from "@playwright/test";
const before=Date.parse("2026-12-17T12:00:00-06:00");
const canonical="https://www.hellodrop.ai/d/fuzzys-taco-shop-drop-1";
for(const path of ["/","/r/fuzzys-taco-shop","/d/fuzzys-taco-shop-drop-1"]) {
  test("[#288 RD-05] truthful premium Drop details on "+path,async({page})=>{
    await page.setViewportSize({width:390,height:844});
    await page.clock.setFixedTime(before);
    await page.goto(path);
    const card=page.getByTestId("featured");
    await expect(card.getByTestId("drop-description")).toHaveText("A taco night for the whole family, without the cooking.");
    await expect(card.getByTestId("drop-value")).toContainText("From $4.17 per person");
    await expect(card.getByTestId("drop-batch")).toContainText("25 meals total");
    await expect(card.getByTestId("pickup-window")).toContainText("5–8 PM pickup");
    await expect(card).not.toContainText(/\d+ (?:claimed|left)|Verified restaurant|Normally \$/i);
    await expect(card.locator("[role=progressbar]")).toHaveCount(0);
    const value=(await card.getByTestId("drop-value").boundingBox())!, pickup=(await card.getByTestId("pickup-window").boundingBox())!, action=(await card.locator(".hd-row-cta").boundingBox())!;
    expect(pickup.y).toBeGreaterThanOrEqual(value.y+value.height);
    expect(action.y).toBeGreaterThanOrEqual(pickup.y+pickup.height);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
  });
}
test("[#288 RD-05] native share uses canonical Drop URL, not environment or checkout URL",async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"share",{configurable:true,value:async(data:ShareData)=>{(window as unknown as {shared:ShareData}).shared=data;}});
  });
  await page.clock.setFixedTime(before);
  await page.goto("/");
  await page.getByRole("button",{name:"Share this Drop"}).click();
  await expect.poll(()=>page.evaluate(()=>(window as unknown as {shared?:ShareData}).shared?.url)).toBe(canonical);
});
test("[#288 RD-05] clipboard failure exposes selectable canonical link",async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"share",{configurable:true,value:undefined});
    Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async()=>{throw Error("blocked");}}});
  });
  await page.clock.setFixedTime(before);
  await page.goto("/");
  await page.getByRole("button",{name:"Share this Drop"}).click();
  await expect(page.getByRole("textbox",{name:"Drop link"})).toHaveValue(canonical);
});
