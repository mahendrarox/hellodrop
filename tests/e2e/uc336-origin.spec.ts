import {test,expect,type Page} from "@playwright/test";

const headers={"x-vercel-ip-country":"US","x-vercel-ip-country-region":"TX","x-vercel-ip-city":"Frisco",
  "x-vercel-ip-postal-code":"75033","x-vercel-ip-latitude":"33.201234","x-vercel-ip-longitude":"-96.811111"};
const button=(p:Page,name:string|RegExp)=>p.getByRole("button",{name,exact:typeof name==="string"});
const where=(p:Page)=>button(p,/^Change location,/);
const active=(p:Page)=>p.locator('[data-testid=p1a-slide][data-active=true]');
const show=(p:Page)=>button(p,/^Show \d+ Drops?$/);

test("[#336 RD-01] RT-8 T-2 T-15 automatic origin stays approximate across range changes and explicit links win",async({page})=>{
  await page.setExtraHTTPHeaders(headers);
  const html=await (await page.request.get("/nearby",{headers})).text();
  for(const value of ["33.201234","-96.811111","75033"])expect(html).not.toContain(value);
  await page.goto("/nearby");
  await expect(active(page)).toContainText("~1 mi from your area");
  await expect(active(page)).toContainText("Curry Leaf");
  await where(page).click();
  await expect(page.getByRole("dialog")).toContainText("Estimated area · Frisco");
  await button(page,"5 miles").click();await expect(show(page)).toHaveText("Show 8 Drops");
  await show(page).click();
  await expect(where(page)).toHaveAccessibleName("Change location, Frisco, 5 miles");
  await expect(page.getByTestId("p1a-slide")).toHaveCount(7);
  await page.reload();
  await expect(where(page)).toHaveAccessibleName("Change location, Frisco, 5 miles");
  await expect(active(page)).toContainText("from your area");
  await page.goto("/prosper/saffron-table/thali");
  await expect(active(page)).toContainText("Thali for Two");
  await expect(active(page)).not.toContainText("from your area");
});

test("[#336 RD-02] D-15 T-70 granted device fix personalizes the feed and directions contain only a destination",async({context,page})=>{
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({latitude:33.22345,longitude:-96.80678,accuracy:25});
  await page.setExtraHTTPHeaders(headers);
  const posts:string[]=[];
  page.on("request",r=>{if(r.method()==="POST")posts.push(r.postData()??"");});
  await page.goto("/nearby");
  await expect(active(page)).toContainText("~0.5 mi from you");
  await where(page).click();
  await button(page,"5 miles").click();
  await show(page).click();
  await expect(where(page)).toHaveAccessibleName("Change location, Prosper, 5 miles");
  await expect(active(page)).toContainText("~0.5 mi from you");
  expect(posts).toEqual(["mode=follow&range=5"]);
  expect((await context.cookies()).filter(c=>c.name.startsWith("p1a_")).map(c=>c.value)).toEqual(["5"]);
  await expect(active(page).getByTestId("p1a-action")).toBeDisabled();
  await active(page).getByTestId("p1a-quiet").click();
  const maps=page.getByRole("link",{name:/Preview drive/});
  const url=new URL((await maps.getAttribute("href"))!);
  expect(url.searchParams.get("destination")).toBe("33.231,-96.807");
  expect(url.searchParams.has("origin")).toBe(false);
  expect(url.searchParams.get("travelmode")).toBe("driving");
  await expect(page.getByRole("dialog")).toContainText("Sample pickup point");
});

test("[#336 RD-03] D-41 T-88 wait for explicit opt-in and keep discovery usable after denial",async({page})=>{
  await page.setExtraHTTPHeaders(headers);
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"permissions",{value:{query:async()=>({state:"prompt"})}});
    Object.defineProperty(navigator,"geolocation",{value:{getCurrentPosition:(_ok:unknown,fail:()=>void)=>{
      document.documentElement.dataset.asked="yes";fail();
    }}});
  });
  await page.goto("/nearby");
  await where(page).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-asked","yes");
  await button(page,"Use my location").click();
  await expect(page.getByRole("status")).toContainText("Choose a city");
  await button(page,"Prosper").click();
  await show(page).click();
  await expect(where(page)).toHaveAccessibleName("Change location, Prosper, 10 miles");
  await expect(active(page)).toContainText("from Prosper");
  await expect(active(page)).not.toContainText("from you");
});
