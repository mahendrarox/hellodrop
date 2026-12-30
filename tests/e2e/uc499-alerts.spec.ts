import {test,expect} from "@playwright/test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {StandaloneFixture} from "../../scripts/alerts/standalone-fixture";
import {rehearseAlerts} from "../../scripts/alerts/rehearsal";
import {nextDropLabel,nextDropTerms} from "../../lib/pilot/next-drop";

test("[#499 RD-01] [#499 RD-02] M-5 M-7 M-12 T-73 T-74 Three offline forms keep separate receipts for one phone",async({page})=>{
  const f=rehearseAlerts(),requests:string[]=[];
  await page.route("**/*",route=>{requests.push(route.request().method());return route.abort()});
  await page.setViewportSize({width:320,height:640});
  for(const [i,source] of (["homepage","sold_out","alerts"] as const).entries()){
    const markup=renderToStaticMarkup(createElement(StandaloneFixture,{source}));
    await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1">'+markup);
    await page.evaluate(()=>{
      document.querySelector("form")!.addEventListener("submit",e=>{
        e.preventDefault();
        (e.currentTarget as HTMLFormElement).dataset.submitted="yes";
      });
    });
    const box=page.getByRole("checkbox",{name:nextDropLabel,exact:true});
    await expect(box).not.toBeChecked();
    await expect(box).toHaveAccessibleDescription(nextDropTerms);
    await page.getByRole("textbox",{name:"Mobile number"}).fill(["2145550123","(214) 555-0123","+12145550123"][i]);
    const submit=page.getByRole("button",{name:"Test request"});
    await submit.click();
    await expect(page.locator("form")).not.toHaveAttribute("data-submitted","yes");
    await box.check();
    await submit.click();
    await expect(page.locator("form")).toHaveAttribute("data-submitted","yes");
    const entries=await page.locator("form").evaluate(el=>Array.from(new FormData(el as HTMLFormElement),
      ([key,value])=>[key,String(value)]));
    const data=new FormData();
    for(const [key,value] of entries)data.append(key,value);
    const ctx={requestId:source,at:100+i};
    const context=source==="sold_out"?{...ctx,source,restaurant:"north"}:{...ctx,source,area:"Prosper"};
    expect(f.submit(context,data)).toBe("pending");
    expect(f.submit(context,data)).toBe("duplicate");
    expect(f.evidence(source)?.source).toBe(source);
  }
  expect(f.previewOpening({id:"test",area:"Prosper",restaurant:"north",open:true}))
    .toEqual({receipts:3,uniqueNumbers:1,newlyMatched:0});
  expect(requests).toEqual([]);
});
