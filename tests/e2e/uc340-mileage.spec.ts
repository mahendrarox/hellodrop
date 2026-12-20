import {test,expect,type Page} from "@playwright/test";

const active=(p:Page)=>p.locator('[data-testid=p1a-slide][data-active=true]');
const mileage=(p:Page)=>active(p).locator(".pickup-distance");
const button=(p:Page,name:string)=>p.getByRole("button",{name,exact:true});
const frisco={"x-vercel-ip-country":"US","x-vercel-ip-country-region":"TX","x-vercel-ip-city":"Frisco"};

test("[#340 RD-01] RT-8 D-15 DS-12 T-2 T-3 Frisco fallback and every restaurant comparison show miles",async({page,isMobile})=>{
  if(isMobile)await page.setViewportSize({width:320,height:568});
  await page.goto("/nearby");
  await expect(active(page)).toContainText("Casa Lumbre");
  await expect(mileage(page)).toHaveText("~0.4 mi from central Frisco");
  await expect(mileage(page)).toBeInViewport({ratio:1});
  await expect(mileage(page)).toHaveAccessibleName(/Use precise location/);
  await button(page,"Indian").click();
  await button(page,"4 Indian restaurants").click();
  const dialog=page.getByRole("dialog");
  await expect(dialog).toContainText("Straight-line miles from central Frisco");
  await expect(dialog.locator(".restaurant-list button").filter({hasText:/~\d+\.\d mi/})).toHaveCount(4);
});

for(const code of [1,3]){
  test("[#340 RD-02] L-8 D-41 T-15 T-88 wait for tap and retain estimate on "+(code===1?"denial":"timeout"),async({page})=>{
    await page.addInitScript(error=>{
      Object.defineProperty(navigator,"permissions",{value:{query:async()=>({state:"prompt"})}});
      Object.defineProperty(navigator,"geolocation",{value:{getCurrentPosition:(_ok:unknown,fail:(e:{code:number})=>void)=>{
        document.documentElement.dataset.asked="yes";fail({code:error});
      }}});
    },code);
    await page.goto("/nearby");
    await expect(mileage(page)).toHaveText("~0.4 mi from central Frisco");
    await expect(page.locator("html")).not.toHaveAttribute("data-asked","yes");
    await mileage(page).click();
    await expect(page.locator("html")).toHaveAttribute("data-asked","yes");
    await expect(active(page).getByRole("status")).toContainText("Showing estimate");
    await expect(mileage(page)).toHaveText("~0.4 mi from central Frisco");
    await expect(active(page).getByTestId("p1a-action")).toBeDisabled();
  });
}

test("[#340 RD-03] D-22 F-18 T-16 T-70 refine shared dish in place, keep mileage private across dish changes",async({page,context})=>{
  await page.setExtraHTTPHeaders(frisco);
  const traffic:string[]=[];
  page.on("request",r=>traffic.push(r.url(),r.postData()??""));
  await page.goto("/prosper/saffron-table/thali");
  const url=page.url();
  const location=page.getByRole("button",{name:/^Change location,/});
  const name=await location.getAttribute("aria-label");
  await expect(mileage(page)).toHaveText("~5.6 mi from central Frisco");
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({latitude:33.22345,longitude:-96.80678,accuracy:25});
  await mileage(page).click();
  await expect(mileage(page)).toHaveText("~0.5 mi from you");
  await expect(page).toHaveURL(url);
  await expect(location).toHaveAccessibleName(name!);
  await expect(active(page)).toContainText("Thali for Two");
  await expect(active(page).getByTestId("p1a-action")).toBeDisabled();
  await button(page,"Biryani").click();
  await expect(active(page)).toContainText("Biryani Family Tray");
  await expect(mileage(page)).toHaveText("~0.5 mi from you");
  const storage=await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]));
  expect(JSON.stringify([traffic,storage,await context.cookies()])).not.toMatch(/33\.22345|96\.80678/);
});
