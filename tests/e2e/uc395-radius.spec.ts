import {test,expect} from "@playwright/test";

test("[#395 RD-01] [#395 RD-02] D-15 D-41 F-18 T-2 T-3 T-16 T-88 Prosper results match each radius and the selected origin",async({page})=>{
  await page.setExtraHTTPHeaders({"x-vercel-ip-country":"US","x-vercel-ip-country-region":"TX","x-vercel-ip-city":"Austin"});
  await page.goto("/prosper");
  const where=page.getByRole("button",{name:/^Change location,/});
  const active=page.locator("[data-active=true][data-testid=p1a-slide]");
  await expect(active).toContainText("from central Prosper");
  for(const [radius,total,drops] of [["5 miles",5,6],["10 miles",7,8],["Whole metro",11,12]] as const){
    await where.click();
    const dialog=page.getByRole("dialog");
    await dialog.getByRole("button",{name:radius,exact:true}).click();
    await expect(dialog).toContainText(total+" restaurants");
    await dialog.getByRole("button",{name:"Show "+drops+" Drops"}).click();
    await expect(page.getByTestId("p1a-slide")).toHaveCount(total);
    await expect(active).toContainText("from central Prosper");
    await page.getByRole("button",{name:"Thali",exact:true}).click();
    await expect(active).toContainText("Thali for Two");
    await page.getByRole("button",{name:"Biryani",exact:true}).click();
    const names=new Set<string>();
    for(let i=1;i<=total;i++){
      await expect(page.locator(".restaurant-position")).toHaveText(i+" / "+total);
      names.add(await active.getByTestId("p1a-restaurant").innerText());
      if(i<total)await page.keyboard.press("ArrowRight");
    }
    expect(names.size).toBe(total);
    await page.locator(".restaurant-picker").click();
    await expect(dialog.locator(".restaurant-list button")).toHaveCount(total);
    await dialog.getByRole("button",{name:/Saffron Table/}).click();
    await expect(page.locator(".restaurant-position")).toHaveText("1 / "+total);
    await page.reload();
    await expect(page.getByTestId("p1a-slide")).toHaveCount(total);
  }
});
