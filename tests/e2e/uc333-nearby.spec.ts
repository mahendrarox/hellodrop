import { test,expect,type Page } from "@playwright/test";

const button=(p:Page,name:string|RegExp)=>p.getByRole("button",{name,exact:typeof name==="string"});
const locationButton=(p:Page)=>button(p,/^Change location,/);
const show=(p:Page)=>button(p,/^Show \d+ Drops?$/);
const current=(p:Page)=>p.locator('[data-testid=p1a-slide][data-active=true]');
const auto={"x-vercel-ip-country":"US","x-vercel-ip-country-region":"TX","x-vercel-ip-city":"Prosper"};

test("[#333 RD-01] RT-8 T-2 T-15 estimate without a prompt and respect explicit links",async({page})=>{
  await page.setExtraHTTPHeaders(auto);
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"permissions",{value:{query:async()=>({state:"prompt"})}});
    Object.defineProperty(navigator,"geolocation",{value:{getCurrentPosition:()=>{throw Error("unexpected prompt");}}});
  });
  const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto("/nearby");
  await expect(locationButton(page)).toHaveAccessibleName("Change location, Prosper, 10 miles");
  await expect(current(page).getByTestId("p1a-name")).toHaveText("Biryani Family Tray");
  await locationButton(page).click();
  await expect(page.getByRole("dialog")).toContainText("Estimated city · Prosper");
  await page.keyboard.press("Escape");
  await expect(locationButton(page)).toBeFocused();
  await page.goto("/austin/juniper-kitchen/goat-biryani");
  await expect(current(page).getByTestId("p1a-name")).toHaveText("Goat Dum Biryani");
  await expect(locationButton(page)).toHaveAccessibleName("Change location, Austin");
  expect(errors).toEqual([]);
});

test("[#333 RD-01] RT-8 T-2 already granted device access can refine an estimate without persisting coordinates",async({page,context})=>{
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({latitude:30.2672,longitude:-97.7431,accuracy:25});
  await page.setExtraHTTPHeaders(auto);
  await page.goto("/nearby");
  await expect(locationButton(page)).toHaveAccessibleName("Change location, Austin, 10 miles");
  await expect(current(page)).toContainText("Juniper Kitchen");
  expect((await context.cookies()).filter(c=>c.name.startsWith("p1a_"))).toEqual([]);
  await expect(page).toHaveURL(/\/nearby$/);
});

test("[#333 RD-02] D-41 F-18 T-16 T-88 radius crosses cities, empty recovery and metro change",async({page})=>{
  await page.goto("/nearby");
  await expect(locationButton(page)).toHaveAccessibleName("Change location, Frisco, 10 miles");
  await button(page,"Indian").click();
  await expect(button(page,"4 Indian restaurants")).toBeVisible();
  await expect(current(page)).toContainText("Prosper");
  await locationButton(page).click();
  await button(page,"5 miles").click();
  await expect(show(page)).toHaveText("Show 3 Drops");
  await show(page).click();
  await expect(locationButton(page)).toHaveAccessibleName("Change location, Frisco, 5 miles");
  await expect(page.getByTestId("p1a-slide")).toHaveCount(3);
  await expect(button(page,"All")).toHaveCount(0);
  await locationButton(page).click();
  await button(page,"Arlington").click();
  await expect(page.getByRole("dialog")).toContainText("No Drops within 5 miles");
  await button(page,"Browse Dallas–Fort Worth").click();
  await expect(locationButton(page)).toHaveAccessibleName("Change location, Dallas–Fort Worth");
  await locationButton(page).click();
  await page.getByLabel("Metro in Texas").selectOption("austin");
  await expect(button(page,"Frisco")).toHaveCount(0);
  await button(page,"Round Rock").click();
  await show(page).click();
  await expect(current(page)).toContainText("Red Rock Oven");
  await expect(current(page).getByTestId("p1a-action")).toBeDisabled();
  await page.goto("/arlington");
  await expect(page.getByRole("heading",{name: "No Drops in Arlington right now"})).toContainText("No Drops in Arlington");
  await button(page,"Browse Dallas–Fort Worth").click();
  await expect(locationButton(page)).toHaveAccessibleName("Change location, Dallas–Fort Worth");
});

test("[#333 RD-03] D-15 D-22 T-3 T-70 top selector, remembered choice, reset and disabled checkout",async({page},info)=>{
  await page.setViewportSize({width:320,height:568});
  await page.goto("/prosper");
  await expect(button(page,"Thali")).toBeVisible();
  await locationButton(page).click();
  await expect(show(page)).toBeInViewport();
  await info.attach("city-selector",{body:await page.screenshot(),contentType:"image/png"});
  await button(page,"5 miles").click();
  await expect(show(page)).toHaveText("Show 6 Drops");
  await show(page).click();
  await expect(locationButton(page)).toHaveAccessibleName("Change location, Prosper, 5 miles");
  await button(page,"Thali").click();
  await expect(page).toHaveURL(/\/nearby$/);
  await expect(current(page)).toContainText("Thali for Two");
  await expect(current(page).getByTestId("p1a-action")).toBeDisabled();
  await page.setExtraHTTPHeaders({...auto,"x-vercel-ip-city":"Houston"});
  await page.goto("/nearby");
  await expect(locationButton(page)).toHaveAccessibleName("Change location, Prosper, 5 miles");
  await locationButton(page).click();
  await button(page,"Near me").click();
  await button(page,"10 miles").click();
  await show(page).click();
  await expect(locationButton(page)).toHaveAccessibleName("Change location, Houston, 10 miles");
  const invalid=await page.request.post("/p1a-preview/area",{form:{area:"invalid",range:"50"},maxRedirects:0});
  expect(invalid.status()).toBe(400);
});
