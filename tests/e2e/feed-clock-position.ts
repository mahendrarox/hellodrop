import {expect,type Page} from "@playwright/test";

// D-45: LIVE belongs to the right of pickup, including for an existing buyer.
export async function expectClockBesidePickup(page:Page){
  const row=page.locator('[data-active="true"] .food-pickup');
  await expect(row.locator(".drop-live")).toBeVisible();
  await expect(row.getByRole("timer")).toBeVisible();
  await expect(row.locator(".drop-clock-unit b")).toHaveCount(3);
  const dimensions=await row.evaluate(el=>{
    const rect=(selector:string)=>el.querySelector(selector)!.getBoundingClientRect();
    const clock=rect(".drop-clock"),pickup=rect("button"),bounds=el.getBoundingClientRect();
    const right=Math.max(...[".pickup-time",".pickup-label",".food-availability"].map(s=>rect(s).right));
    return {
      gap:clock.left-right,
      centerOffset:Math.abs((clock.top+clock.bottom-pickup.top-pickup.bottom)/2),
      overflow:clock.right-Math.min(bounds.right,window.innerWidth)
    };
  });
  expect(dimensions.gap).toBeGreaterThan(0);
  expect(dimensions.centerOffset).toBeLessThan(2);
  expect(dimensions.overflow).toBeLessThan(1);
}

export async function checkPhoneLayouts(page:Page){
  for(const [width,height] of [[320,568],[354,610],[375,667],[430,932],[390,844]]){
    await page.setViewportSize({width,height});
    await expectClockBesidePickup(page);
  }
}
