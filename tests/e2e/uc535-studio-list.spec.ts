import {test,expect} from "@playwright/test";
import {build} from "esbuild";

test("[#535 RD-05] R-1 S-3 T-73 grouped saved drafts on mobile, exact revision and read-only fallback",async({page},info)=>{
  const bundle=await build({stdin:{loader:"tsx",resolveDir:process.cwd(),contents:`
    import {createRoot} from "react-dom/client";
    import {DraftList} from "./app/studio/drops/setup/use-draft";
    createRoot(document.getElementById("root")).render(<DraftList archive/>);
  `},bundle:true,write:false,outdir:"out",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}});
  const shared={revision:1,restaurant:"Sample Kitchen",city:"Frisco",address:"100 Sample Road",date:"2027-01-05",start:"18:00",end:"19:00",price:"32",stock:"20",status:"unknown",remaining:null};
  const rows=[{...shared,id:"one",name:"Biryani"},{...shared,id:"two",name:"Thali"},{...shared,id:"three",name:"Taco",address:"200 Sample Road"}];
  const writes:string[]=[];
  let stale=false;
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(route.request().method()!=="GET"){writes.push(route.request().method());return route.fulfill({status:403});}
    if(url.pathname==="/api/studio-drafts"){
      if(url.search==="?summary=1")return route.fulfill({json:rows.map(row=>stale&&row.id==="one"?{...row,revision:2}:row)});
      return route.fulfill({json:rows.map(({id,revision,name,restaurant})=>({id,revision,name,restaurant}))});
    }
    return route.fulfill({contentType:"text/html",body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;padding:12px;font-family:system-ui}</style><div id="root"></div>'});
  });
  const mount=async()=>{
    await page.goto("https://studio-list.test/");
    for(const file of bundle.outputFiles){
      if(file.path.endsWith(".css"))await page.addStyleTag({content:file.text});
      if(file.path.endsWith(".js"))await page.addScriptTag({content:file.text});
    }
  };
  await mount();
  const search=page.getByRole("searchbox",{name:"Search restaurant or Drop"});
  await expect(search).toBeVisible();
  const groups=page.locator('section[aria-label="Local drafts"] > details');
  await expect(groups).toHaveCount(2);
  const first=groups.filter({hasText:"100 Sample Road"});
  await expect(first.locator("summary")).toContainText("2 Drops");
  await expect(first.getByRole("link",{name:/Biryani/})).toBeVisible();
  await expect(first.getByText("Remaining unavailable of 20")).toHaveCount(2);
  await expect(first.getByText("Status unavailable")).toHaveCount(2);
  for(const width of [320,390,430]){
    await page.setViewportSize({width,height:844});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    for(const button of await page.getByRole("button",{name:"Archive",exact:true}).all()){
      const box=await button.boundingBox();expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    await info.attach("studio-list-"+width,{body:await page.screenshot(),contentType:"image/png"});
  }
  await first.locator("summary").click();
  await expect(first.getByRole("link",{name:/Biryani/})).not.toBeVisible();
  await first.locator("summary").click();
  await search.fill("thali");
  await expect(groups).toHaveCount(1);
  await expect(groups.getByRole("link",{name:/Thali/})).toBeVisible();
  await expect(groups.getByRole("link",{name:/Biryani/})).toHaveCount(0);
  await search.fill("nothing here");
  await expect(page.getByText("No matching Drops.")).toBeVisible();
  stale=true;await mount();
  await expect(page.getByText(/Grouped details unavailable/)).toBeVisible();
  await expect(page.getByRole("link",{name:/Biryani/})).toBeVisible();
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  expect(writes).toEqual([]);
});
