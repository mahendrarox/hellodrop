import {test,expect,type Page} from "@playwright/test";
const active=(p:Page)=>p.locator('[data-testid=p1a-slide][data-active=true]');
const btn=(p:Page,name:string)=>p.getByRole("button",{name,exact:true});

test("[v9 DN-02 DN-03 T-DN-02 T-DN-03] existing chooser reaches any cuisine and status/price are distinct",async({page},info)=>{
  await page.setViewportSize({width:390,height:740});
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/?p1a=motion");
  await btn(page,"Indian").click();
  await expect(active(page).getByTestId("drop-state-cue")).toHaveText("Live preview");
  await expect(active(page).getByTestId("drop-state-cue").locator(".food-state-dot")).toHaveCSS("animation-name","none");
  await expect(active(page).getByTestId("p1a-price")).toHaveCSS("color","rgb(255, 209, 102)");
  await expect(active(page).getByTestId("p1a-action")).toHaveText("Back soon");
  await expect(active(page).getByTestId("p1a-action")).toBeDisabled();
  for(const [width,height] of [[320,568],[390,740],[430,860]]) {
    await page.setViewportSize({width,height});
    await expect(active(page).getByTestId("drop-state-cue")).toBeInViewport({ratio:1});
    await expect(active(page).getByTestId("p1a-price")).toBeInViewport({ratio:1});
    expect(await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.scrollHeight])).toEqual([width,height]);
    await info.attach("live-preview-"+width,{body:await page.screenshot({scale:"css"}),contentType:"image/png"});
  }
  await btn(page,"4 Indian restaurants").click();
  const dialog=page.getByRole("dialog",{name:"Choose a restaurant"});
  await expect(dialog.locator(".restaurant-list button")).toHaveCount(4);
  await btn(page,"All restaurants").click();
  await expect(dialog.locator(".restaurant-list button")).toHaveCount(7);
  await dialog.getByRole("button",{name:/Brick & Ember/}).click();
  await expect(active(page).getByTestId("p1a-name")).toHaveText("Two Pies + Knots");
  await expect(active(page).getByTestId("drop-state-cue")).toHaveText("Coming soon");
  await expect(active(page).getByTestId("drop-state-cue")).toHaveAttribute("data-pulse","false");
  await expect(active(page).getByTestId("p1a-fact")).toContainText("Opens");
  await expect(page).toHaveURL(/\/prosper\/brick-ember\/pizza$/);
  await expect(btn(page,"All")).toHaveCount(0);
  await expect(active(page).getByTestId("p1a-action")).toBeDisabled();
  await info.attach("coming-soon",{body:await page.screenshot({scale:"css"}),contentType:"image/png"});
});
test("[v9 DN-01 DN-04 T-DN-01 T-DN-04] remembered area and navigation leave referral sentinel unchanged",async({page,context})=>{
  await page.goto("/nearby");
  // Test-only synthetic referral sentinel. Real creator attribution is NOT
  // an implemented feature in this fixture.
  await context.addCookies([{name:"synthetic_referral",value:"fixture-only",url:page.url(),expires:Math.floor(Date.now()/1000)+3600,httpOnly:true,sameSite:"Lax"}]);
  const before=(await context.cookies()).find(c=>c.name==="synthetic_referral");
  await page.getByRole("button",{name:/Change location,/}).click();
  await btn(page,"Prosper").click();
  await page.getByRole("button",{name:/Show \d+ Drops/}).click();
  await expect(page.getByRole("button",{name:/Change location, Prosper/})).toBeVisible();
  await btn(page,"Indian").click();
  await page.reload();
  await expect(page.getByRole("button",{name:/Change location, Prosper/})).toBeVisible();
  async function assertCookie(){expect((await context.cookies()).find(c=>c.name==="synthetic_referral")).toEqual(before);}
  await assertCookie();
});
