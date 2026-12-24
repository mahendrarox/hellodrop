import {expect,test,type Page} from "@playwright/test";

test.use({reducedMotion:"reduce"});
const active=(page:Page)=>page.locator('[data-testid="p1a-slide"][data-active=true]');

test("[#411 RD-01] [#411 RD-03] D-13 D-38 D-45 T-5 T-7 T-8 pickup and opening clock share one row on phones and tablets",async({page})=>{
  await page.goto("/prosper/brick-ember/pizza?via=marco");
  const slide=active(page),row=slide.getByTestId("p1a-facts");
  const timer=row.getByRole("timer");
  await expect(timer).toHaveAccessibleName(/^Claims open in /);
  await expect(timer.locator("small")).toHaveText(["DAY","HR","MIN","SEC"]);
  await expect(timer).toHaveCSS("background-color","rgba(0, 0, 0, 0)");
  await expect(timer.locator(".drop-clock-digits")).toHaveCSS("background-color","rgba(0, 0, 0, 0)");
  await expect(row.getByRole("button")).toHaveAccessibleName(/Pickup Sat, 4–7 PM/i);
  await expect(slide.getByTestId("p1a-fact")).toBeHidden();
  await expect(page.getByRole("timer")).toHaveCount(1);
  await page.evaluate(()=>document.fonts.ready);
  for(const [width,height] of [[320,568],[390,760],[430,932],[820,1180]]){
    await page.setViewportSize({width,height});
    await expect(timer).toBeInViewport({ratio:1});
    const left=(await row.getByRole("button").boundingBox())!;
    const right=(await timer.boundingBox())!;
    expect(left.x+left.width).toBeLessThanOrEqual(right.x);
    expect(Math.abs(left.y+left.height/2-right.y-right.height/2)).toBeLessThan(2);
    expect(right.y+right.height).toBeLessThanOrEqual((await slide.getByTestId("p1a-action").boundingBox())!.y);
    expect(await row.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  }
  // Tapping either side of the row still opens the same sheet.
  const bounds=(await timer.boundingBox())!;
  await page.mouse.click(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
  await expect(page.getByRole("dialog").getByRole("timer")).toHaveAccessibleName(/^Claims open in /);
  await expect(page.getByRole("timer")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await row.getByRole("button").click();
  await expect(page.getByRole("dialog")).toContainText("Two Pies + Knots");
});

test("[#421 RD-01] [#421 RD-02] [#421 RD-03] D-17 D-45 D-38 T-3 T-5 T-8 [#411 RD-02] D-17 D-22 D-45 T-3 T-26 T-72 five hours left keeps pickup, live stock and only useful digit groups",async({page})=>{
  // The Taco fixture starts with 27 hours remaining. Freeze the browser clock
  // before mounting so an exact hour boundary does not depend on CPU speed.
  const instant=new Date("2026-12-16T16:00:00Z");
  await page.clock.install({time:instant});
  await page.clock.pauseAt(new Date(instant.getTime()+10000));
  await page.goto("/frisco/casa-lumbre/taco?via=marco");
  const row=active(page).getByTestId("p1a-facts");
  const timer=row.getByRole("timer");
  await expect(timer).toHaveAccessibleName(/^Claims close in /);
  await page.clock.fastForward(22*3600000);
  await page.evaluate(()=>window.dispatchEvent(new Event("pageshow")));
  await expect(timer.locator("b")).toHaveText(["05","00","00"]);
  await expect(row.getByTestId("p1a-fact")).toBeVisible();
  await expect(row.getByTestId("p1a-fact")).toHaveText("18 left");
  await expect(row).toContainText("Thu, 5–8 PM");
  const before=await timer.boundingBox();
  await page.clock.fastForward(1000);
  await expect(timer.locator("b")).toHaveText(["04","59","59"]);
  expect(await timer.boundingBox()).toEqual(before);
  await expect(timer.locator("b").first()).toHaveCSS("color","rgb(168, 232, 255)");
  await page.clock.fastForward(4*3600000);
  await expect(timer.locator("small")).toHaveText(["MIN","SEC"]);
  await expect(timer).toHaveAccessibleName("Claims close in 59 minutes 59 seconds");
  await page.clock.fastForward(59*60000);
  await expect(timer.locator("small")).toHaveText(["SEC"]);
  await expect(timer).toHaveAccessibleName("Claims close in 59 seconds");
  await page.clock.fastForward(59000);
  await expect(page.getByRole("timer")).toHaveCount(0);
});

test("[#411 RD-03] D-38 D-47 T-7 T-8 switching dishes moves both stock and timer together",async({page})=>{
  await page.goto("/prosper/saffron-table/thali?via=marco");
  const row=active(page).getByTestId("p1a-facts");
  await expect(row.getByRole("timer")).toHaveAccessibleName(/^Claims close in 18 days /);
  await expect(row.getByTestId("p1a-fact")).toHaveText("6 left");
  await active(page).getByRole("button",{name:"Biryani",exact:true}).click();
  await expect(row.getByRole("timer")).toHaveAccessibleName(/^Claims close in 2 days /);
  await expect(row.getByTestId("p1a-fact")).toHaveText("9 left");
  await expect(page.getByRole("timer")).toHaveCount(1);
});
