import { test,expect,type Page } from "@playwright/test";

const active=(p:Page)=>p.locator('[data-testid=p1a-slide][data-active=true]');
const button=(p:Page,name:string)=>p.getByRole("button",{name,exact:true});
const picker=(p:Page)=>button(p,"4 Indian restaurants");
const sheet=(p:Page)=>p.getByRole("dialog",{name:"Choose a restaurant"});

test("[#331 RD-01] F-1 F-4 F-5 F-6 T-95 Indian scopes swipes and preserves the current restaurant",async({page,isMobile})=>{
  await page.setViewportSize({width:390,height:740});
  await page.goto("/?p1a=motion");
  const indian=button(page,"Indian");
  await expect(indian).toHaveCount(1);
  await indian.click();
  await expect(indian).toHaveAttribute("aria-pressed","true");
  await expect(indian.locator(".cuisine-count")).toHaveText("4");
  await expect(page.getByTestId("p1a-slide")).toHaveCount(4);
  await expect(page.locator(".cuisine-tip")).toBeVisible();
  if(isMobile){
    // A mouse drag misses Chromium's suppression of a tap just after a fling.
    const touch=await page.context().newCDPSession(page);
    try{
      for(let x=310;x>=70;x-=20)
        await touch.send("Input.dispatchTouchEvent",{type:x===310?"touchStart":"touchMove",touchPoints:[{x,y:280}]});
      await touch.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
      await picker(page).tap();
      await expect(sheet(page)).toBeVisible();
      await page.keyboard.press("Escape");
    }finally{await touch.detach();}
  }else{
    await page.mouse.move(315,280);await page.mouse.down();
    await page.mouse.move(90,280,{steps:8});await page.mouse.up();
  }
  await expect(page.locator(".restaurant-position")).toHaveText("2 / 4");
  await expect(page).toHaveURL(/\/prosper\/the-dum-house\/goat-biryani$/);
  await button(page,"All").click();
  await expect(page.getByTestId("p1a-slide")).toHaveCount(7);
  await expect(active(page).getByTestId("p1a-name")).toHaveText("Goat Dum Biryani");
  await indian.click();
  await expect(page.locator(".cuisine-tip")).toHaveCount(0);
  await expect(page.locator(".restaurant-position")).toHaveText("2 / 4");
  for(let i=0;i<3;i++)await page.keyboard.press("ArrowRight");
  await expect(active(page).getByTestId("p1a-name")).toHaveText("Egg Biryani");
  await button(page,"Pizza").click();
  await expect(active(page).getByTestId("p1a-name")).toHaveText("Two Pies + Knots");
  await expect(page.locator(".restaurant-picker")).toHaveCount(0);
  await button(page,"Pizza").click();
  await expect(button(page,"All")).toHaveAttribute("aria-pressed","true");
  await expect(button(page,"Indian")).toHaveAttribute("aria-pressed","false");
  await expect(button(page,"Pizza")).toHaveAttribute("aria-pressed","false");
});

test("[#331 RD-02] D-22 D-24 T-3 T-7 compare four offers and remember each restaurant's dish",async({page},info)=>{
  await page.setViewportSize({width:320,height:568});
  await page.goto("/prosper/saffron-table/thali");
  await button(page,"Indian").click();
  await picker(page).click();
  const dialog=sheet(page);
  await expect(dialog.locator(".restaurant-list button")).toHaveCount(4);
  await expect(dialog.locator("[aria-current=true]")).toContainText("Thali for Two");
  const dum=dialog.getByRole("button",{name:/The Dum House/});
  for(const fact of ["Goat Dum Biryani","Fri, 6–8 PM","$29","7 left"])
    await expect(dum).toContainText(fact);
  await expect(dum.locator("img")).toHaveAttribute("src","/feed-preview/goat-biryani.webp");
  await info.attach("picker",{body:await page.screenshot(),contentType:"image/png"});
  await dum.click();
  await expect(dialog).toHaveCount(0);
  const slide=active(page);
  await expect(slide.getByTestId("p1a-price")).toHaveText("$29");
  await expect(slide.getByTestId("p1a-fact")).toHaveText("7 left");
  await expect(slide.getByTestId("p1a-pills")).toHaveCount(0);
  await expect(slide.getByTestId("p1a-action")).toBeDisabled();
  await picker(page).click();
  await dialog.getByRole("button",{name:/Saffron Table/}).click();
  await expect(page).toHaveURL(/\/prosper\/saffron-table\/thali$/);
  await expect(slide.getByTestId("p1a-name")).toHaveText("Thali for Two");
  await expect(slide.getByTestId("p1a-price")).toHaveText("$24");
  await expect(button(page,"Thali")).toHaveAttribute("aria-pressed","true");
});

test("[#331 RD-03] F-7 F-18 D-30 T-70 shared links, reduced motion, focus and area reset",async({page})=>{
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/prosper");
  await button(page,"Indian").click();
  await picker(page).click();
  await page.keyboard.press("Escape");
  await expect(picker(page)).toBeFocused();
  await picker(page).click();
  await sheet(page).getByRole("button",{name:/Curry Leaf/}).click();
  await expect(page).toHaveURL(/\/prosper\/curry-leaf\/paneer-pulav$/);
  await page.reload();
  await expect(active(page).getByTestId("p1a-name")).toHaveText("Paneer Pulav");
  await expect(button(page,"All")).toHaveAttribute("aria-pressed","true");
  await expect(button(page,"Indian")).toHaveAttribute("aria-pressed","false");
  await expect(button(page,"Pizza")).toHaveAttribute("aria-pressed","false");
  await expect(active(page).locator("video")).toHaveCount(0);
  await expect(active(page).locator(".p1a-poster")).toHaveAttribute("src","/feed-preview/paneer-pulav.webp");
  await button(page,"Indian").click();
  await page.getByTestId("p1b-mark").click();
  await button(page,"Change").click();
  await button(page,"Frisco").click();
  await expect(page.getByTestId("p1a-menu").getByRole("button")).toHaveText(["Tacos","Dim sum"]);
  await expect(page.locator(".restaurant-picker")).toHaveCount(0);
});
