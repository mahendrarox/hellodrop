import {test,expect} from "@playwright/test";
test.use({reducedMotion:"reduce"});

test("[#409 RD-03] D-22 D-38 D-45 T-3 T-8 one timer on phone, tablet and details",async({page})=>{
  await page.goto("/?p1a=biryani");
  const clock=page.getByRole("timer");
  const slide=page.locator('[data-testid="p1a-slide"][data-active="true"]');
  await expect(clock).toHaveAccessibleName(/^Closes in /);
  await expect(clock.locator("small")).toHaveText(["DAY","HR","MIN","SEC"]);
  for(const [width,height] of [[320,568],[390,844],[430,932],[820,1180]]){
    await page.setViewportSize({width,height});
    await expect(clock).toBeInViewport({ratio:1});
    await expect(slide.getByTestId("p1a-action")).toBeInViewport({ratio:1});
    await expect(slide.getByTestId("p1a-quiet")).toBeInViewport({ratio:1});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  await slide.getByTestId("p1a-quiet").click();
  await expect(page.getByRole("dialog").getByRole("timer")).toHaveAccessibleName(/^Closes in /);
  await expect(clock).toHaveCount(1);
});

test("[#409 RD-01] D-13 D-45 T-5 T-72 scheduled and unavailable states",async({page})=>{
  await page.goto("/?p1a=scheduled");
  await expect(page.getByRole("timer")).toHaveAccessibleName(/^Opens in /);
  for(const key of ["paused","held","sold-out","closed"]){
    await page.goto("/?p1a="+key);
    await expect(page.locator('[data-active="true"]').getByTestId("p1a-action")).toBeVisible();
    await expect(page.getByRole("timer")).toHaveCount(0);
  }
});

test("[#409 RD-03] D-22 D-45 T-72 Advance through a complete open and close on the same dish",async({page})=>{
  await page.clock.install();
  await page.goto("/prosper/brick-ember/pizza");
  const clock=page.getByRole("timer");
  const action=page.locator('[data-active="true"]').getByTestId("p1a-action");
  await expect(clock).toHaveAccessibleName(/^Opens in /);
  const y=(await action.boundingBox())!.y;
  await page.clock.fastForward(2*86400000+1000);
  await page.evaluate(()=>window.dispatchEvent(new Event("pageshow")));
  await expect(clock).toHaveAccessibleName(/^Closes in /);
  await expect(clock).toHaveAccessibleName(/^Closes in 1 day /);
  await expect(page.locator('[data-active="true"]')).toHaveAttribute("data-state","live");
  expect((await action.boundingBox())!.y).toBe(y);
  await page.clock.fastForward(28*3600000);
  await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
  await expect(clock).toHaveCount(0);
  await expect(page.locator('[data-active="true"]')).toHaveAttribute("data-state","closed");
  await expect(action).toBeDisabled();
});
