import {test,expect} from "@playwright/test";
import {build} from "esbuild";

test("[#552 RD-06] D-1 T-73 approved practice creator sharing controls",async({page})=>{
  const bundle=await build({stdin:{loader:"tsx",resolveDir:process.cwd(),contents:`
    import {createRoot} from "react-dom/client";
    import {useState} from "react";
    import {CreatorShare} from "./app/studio/creator-share";
    function Fixture(){
      const [approved,setApproved]=useState(true);
      return <><button onClick={()=>setApproved(false)}>Stop fixture</button>
      <CreatorShare name="MAYA" approved={approved}/><CreatorShare name="admin" approved={true}/></>;
    }
    createRoot(document.getElementById("app")).render(<Fixture/>);
  `},write:false,bundle:true,jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}});
  const origin="http://127.0.0.1:41982";
  await page.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==="/app.js")return route.fulfill({body:bundle.outputFiles[0].text,contentType:"text/javascript"});
    return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div><script src="/app.js"></script>'});
  });
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"clipboard",{value:{writeText:async(value:string)=>{
      document.documentElement.dataset.copied=value;
    }}});
  });
  await page.goto(origin);
  const section=page.getByRole("region",{name:"Creator sharing"});
  await expect(section).toHaveCount(1);
  const qr=section.getByRole("link",{name:"Download QR"});
  await expect(qr).toHaveAttribute("href",/^data:image\/png;base64,/);
  await expect(qr).toHaveAttribute("download","hellodrop-practice-creator.png");
  for(const width of [320,390,430]){
    await page.setViewportSize({width,height:844});
    expect(await section.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    for(const control of [section.getByRole("button",{name:"Copy link"}),section.getByRole("button",{name:"Copy caption"}),qr])
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await section.getByRole("button",{name:"Copy link"}).click();
  await expect(page.locator("html")).toHaveAttribute("data-copied","https://staging-site.hellodrop.ai/r/maya");
  await section.getByRole("button",{name:"Copy caption"}).click();
  await expect(page.locator("html")).toHaveAttribute("data-copied",/I earn a little if you order with my link/);
  await page.getByRole("button",{name:"Stop fixture"}).click();
  await expect(section).toHaveCount(0);
});
