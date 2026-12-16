import { test, expect } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Release } from "../../app/release";
import { legacyClaimHref } from "../../lib/release/legacy-claim";
const before=Date.parse("2026-12-17T12:00:00-06:00");
const pay="https://pay.example.invalid/b/abc";
for(const width of [320,390,430,1440]) {
  test(`[#288 RD-04] claim is primary, above secondary DropList at ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:900});
    await page.clock.setFixedTime(before);
    await page.goto("/");
    // Render configured state without activating or contacting a payment provider.
    const html=renderToStaticMarkup(createElement(Release,{now:before,claimHref:legacyClaimHref({LIVE_PAYMENTS:"on",NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL:pay}),mobile:false,droplist:true,remind:true}));
    await page.getByTestId("release-calendar").evaluate((el,markup)=>{el.innerHTML=markup;},html);
    const card=page.getByTestId("featured");
    const claim=card.getByRole("link",{name:"Claim this Drop — $25",exact:true});
    const join=card.getByTestId("droplist-join");
    const c=(await claim.boundingBox())!, j=(await join.boundingBox())!, v=(await card.getByTestId("brand-slot").boundingBox())!, d=(await card.locator(".hd-details").boundingBox())!;
    expect(c.y).toBeGreaterThanOrEqual(v.y+v.height);
    expect(j.y).toBeGreaterThanOrEqual(c.y+c.height);
    expect(c.width).toBeGreaterThan(d.width-50);
    await expect(claim).toHaveCSS("background-color","rgb(201, 37, 19)");
    await expect(claim).toHaveAttribute("href",pay+"?client_reference_id=hellodrop-site");
    await expect(join.getByRole("button",{name:/Join DropList/})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
  });
}
test("[#288 RD-04] unconfigured homepage keeps reminder first and no enabled claim",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.clock.setFixedTime(before);
  await page.goto("/");
  const card=page.getByTestId("featured");
  const reminder=card.getByRole("button",{name:"Remind me about this Drop"});
  const join=card.getByTestId("droplist-join");
  const a=(await reminder.boundingBox())!, b=(await join.boundingBox())!;
  expect(b.y).toBeGreaterThanOrEqual(a.y+a.height);
  await expect(card.getByRole("link",{name:/Claim this Drop/})).toHaveCount(0);
  await reminder.click();
  await expect(page.getByTestId("remind-sheet")).toBeVisible();
  await page.getByTestId("remind-sheet").getByRole("button",{name:"Close"}).click();
  await join.getByRole("button",{name:/Join DropList/}).click();
  await expect(page.getByTestId("droplist-sheet")).toBeVisible();
});
