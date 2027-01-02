import {test,expect} from "@playwright/test";
import {creatorListPage} from "../../lib/pilot/creator-list-page";

test("[#552 RD-03] D-1 L-5 L-11 K-11 T-73 creator selection at phone widths",async({page})=>{
  const path=(rev:number)=>"/frisco/studio/drop-12345678-1234-1234-1234-123456789abc-"+rev+"?hdsrc="+"a".repeat(64);
  const items=[{path:path(1),name:"Family biryani tray",opens:1,closes:100},
    {path:path(2),name:"Extra-long restaurant signature dish name for the entire family",opens:1,closes:200}];
  await page.route("https://creator-list.test/**",r=>r.fulfill({contentType:"text/html",body:creatorListPage(items)!}));
  await page.goto("https://creator-list.test/r/maya");
  await expect(page.getByRole("heading",{name:"Choose a Drop"})).toBeVisible();
  for(const width of [320,390,430]){
    await page.setViewportSize({width,height:844});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    for(const item of items){
      const link=page.getByRole("link",{name:item.name,exact:true});
      await expect(link).toHaveAttribute("href",item.path);
      const box=await link.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.x+box!.width).toBeLessThanOrEqual(width);
    }
  }
  await page.getByRole("link",{name:items[1].name,exact:true}).click();
  await expect(page).toHaveURL("https://creator-list.test"+path(2));
});
