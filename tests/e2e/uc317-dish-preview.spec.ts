import {test,expect,type Page} from "@playwright/test";

async function open(page:Page) {
  await page.goto("/dishes-preview",{waitUntil:"domcontentloaded"});
  await expect(page.getByRole("heading",{name:"Chicken Biryani"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Pause video"})).toBeVisible();
}

test("[#317 RD-01] D-41 D-48 T-101 switching cities updates tabs and restaurant counts",async({page})=>{
  await open(page);
  await page.getByRole("button",{name:/All areas/}).click();
  await page.getByRole("dialog").getByRole("button",{name:/Prosper/}).click();
  await expect(page.getByRole("button",{name:/2 restaurants/})).toBeVisible();
  await expect(page.getByRole("button",{name:"Tacos"})).toHaveCount(0);
  await page.getByRole("button",{name:/Paneer Biryani/}).click();
  await page.getByRole("button",{name:"Pulav"}).click();
  await page.getByRole("button",{name:"Biryani"}).click();
  await expect(page.locator("h1")).toHaveText("Paneer Biryani");
  await page.locator(".dish-filters").getByRole("button",{name:/Prosper/}).click();
  await page.getByRole("dialog").getByRole("button",{name:/Frisco/}).click();
  await expect(page.locator("h1")).toHaveText("Goat Dum Biryani");
  await expect(page.locator(".dish-thumbs")).toHaveCount(0);
  await expect(page.locator(".dish-action")).toBeDisabled();
});

test("[#317 RD-02] D-35 D-50 T-102 T-103 selection, decoded media and comparison agree",async({page})=>{
  await open(page);
  for (const [label,id] of [["Goat Dum",3],["Paneer",4],["Egg",5]] as const) {
    await page.getByRole("button",{name:new RegExp(label)}).click();
    await expect(page.locator("h1")).toContainText(label);
    await expect.poll(()=>page.locator("video").evaluate((v:HTMLVideoElement)=>[v.currentSrc.split("/").pop()?.split(".")[0],v.currentTime>0,!v.paused])).toEqual([String(id),true,true]);
    await expect(page.locator(".dish-cover")).toHaveCount(0);
  }
  await page.getByRole("button",{name:/4 restaurants/}).click();
  await page.getByLabel("Sort restaurants").selectOption("price");
  await expect(page.locator(".dish-row").first()).toContainText("Spice Yard");
  await page.getByRole("dialog").getByRole("button",{name:/The Dum House/}).click();
  await expect(page.locator("h1")).toHaveText("Goat Dum Biryani");
  await expect(page.locator(".dish-action")).toContainText("$29");
  await expect(page).toHaveURL(/drop=goat-biryani/);
  await page.reload({waitUntil:"domcontentloaded"});
  await expect(page.locator("h1")).toHaveText("Goat Dum Biryani");
});

test("[#317 RD-03] D-30 D-53 T-8 T-104 click and swipe open the same details and restore selection",async({page})=>{
  await open(page);
  const button=page.getByRole("button",{name:"View details"});
  const dialog=page.getByRole("dialog",{name:"Drop details"});
  await button.click();
  await expect(dialog).toContainText("Serves 4");
  const contents=await dialog.innerText();
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  for(const selector of [".dish-details",".dish-info",".dish-film"]){
    const b=(await page.locator(selector).boundingBox())!;
    const x=b.x+b.width/2,y=b.y+b.height/2;
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+8,y-80,{steps:8});await page.mouse.up();
    await expect(dialog).toBeVisible();
    expect(await dialog.innerText()).toBe(contents);
    await expect.poll(()=>page.locator("video").evaluate((v:HTMLVideoElement)=>v.paused)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(button).toBeFocused();
    await expect(page.locator("h1")).toHaveText("Chicken Biryani");
  }
});

test("[#317 RD-04] D-35 T-9 reduced motion keeps an actionable poster at short phone height",async({page})=>{
  await page.setViewportSize({width:320,height:568});
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/dishes-preview",{waitUntil:"domcontentloaded"});
  await expect(page.getByRole("button",{name:"Play video"})).toBeVisible();
  await expect(page.locator(".dish-cover")).toBeVisible();
  await expect(page.locator(".dish-details")).toBeInViewport();
  await expect(page.locator(".dish-thumbs button")).toHaveCount(4);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test("[#317 RD-02] T-102 rapid choices settle on the right poster if both video sources fail",async({page})=>{
  await page.route(/\/dish-fixtures\/5\.(webm|mp4)$/,route=>route.abort());
  await open(page);
  for (const variant of ["Goat Dum","Paneer","Egg"]) {
    await page.getByRole("button",{name:new RegExp(variant)}).click();
  }
  await expect(page.getByRole("button",{name:"Play video"})).toBeVisible();
  await expect(page.locator(".dish-cover")).toHaveAttribute("src","/dish-fixtures/5.jpg");
  await expect(page.locator("h1")).toHaveText("Egg Biryani");
  await expect(page.locator(".dish-action")).toContainText("$18");
  await expect(page.locator("video")).toHaveCount(1);
  await page.getByRole("button",{name:/Paneer Biryani/}).click();
  await expect(page.getByRole("button",{name:"Pause video"})).toBeVisible();
  await page.locator(".dish-film").click();
  await expect(page.getByRole("button",{name:"Play video"})).toBeVisible();
  await page.getByRole("button",{name:"View details"}).click();
  await expect(page.getByRole("dialog",{name:"Drop details"})).toContainText("Paneer Biryani");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button",{name:"Play video"})).toBeVisible();
});

test("[#317 RD-03] D-30 D-53 T-104 taps on offer text open details but horizontal and short drags do not",async({page},testInfo)=>{
  await open(page);
  const info=page.locator(".dish-info");
  const dialog=page.getByRole("dialog",{name:"Drop details"});
  const button=page.getByRole("button",{name:"View details"});
  for(const target of [info.getByRole("heading"),info.getByText(/Family tray/),info.getByText(/Pickup/)]) {
    if(testInfo.project.use.hasTouch) await target.tap();
    else await target.click();
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Chicken Biryani");
    await expect.poll(()=>page.locator("video").evaluate((v:HTMLVideoElement)=>v.paused)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(button).toBeFocused();
    await expect(page.getByRole("button",{name:"Pause video"})).toBeVisible();
  }
  const b=(await info.boundingBox())!;
  const x=b.x+b.width/2,y=b.y+b.height/2;
  for(const [dx,dy,title] of [[0,-30,"Chicken Biryani"],[-80,0,"Goat Dum Biryani"]] as const){
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+dx,y+dy,{steps:8});
    await page.mouse.up();
    await expect(page.locator("h1")).toHaveText(title);
    await expect(dialog).toHaveCount(0);
  }
  await info.getByRole("heading").click();
  await expect(dialog).toContainText("Goat Dum Biryani");
});
