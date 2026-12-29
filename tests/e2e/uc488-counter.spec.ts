import {test,expect} from "@playwright/test";
import {build} from "esbuild";

test("[#488 RD-02] X-8 S-3 C-13 T-32 T-33 Counter hands over the matched Drop, not the first pickup",async({page})=>{
  const bundle=await build({stdin:{loader:"tsx",resolveDir:process.cwd(),contents:`
    import {createRoot} from "react-dom/client";
    import {RehearsalScanner} from "./app/pickup/scanner";
    createRoot(document.getElementById("app")).render(<RehearsalScanner studio dish="First tray" version="first:1"/>);
  `},external:["/p1a-fixtures/*"],write:false,outdir:"out",jsx:"automatic",bundle:true,define:{"process.env.NODE_ENV":'"production"'}});
  const content=(ext:string)=>bundle.outputFiles.find(f=>f.path.endsWith(ext))!.text;
  const origin="http://127.0.0.1:41488";
  const sent:Record<string,string>[]=[];
  await page.route("**/*",async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==="/app.js")return route.fulfill({body:content(".js"),contentType:"text/javascript"});
    if(url.pathname==="/api/simulation"&&url.search==="?run=studio"){
      const input=route.request().postDataJSON();
      if(input.action==="staff")return route.fulfill({json:{staff:true,pendingCount:0}});
      sent.push(input);
      const order={units:2,id:"second-order",version:"second:3",name:"Second tray",lastFour:"0110",
        pickupStart:"2027-01-16T00:00:00Z",pickupEnd:"2027-01-16T02:00:00Z"};
      return route.fulfill({json:input.action==="check"?{...order,selection:"signed-choice"}:
        {...order,used:"2027-01-16T01:15:00Z"}});
    }
    return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><style>'+content(".css")+'</style><div id="app"></div><script src="/app.js"></script>'});
  });
  await page.goto(origin);
  for(const digit of "1245")await page.getByRole("button",{name:digit,exact:true}).click();
  await expect(page.getByRole("heading",{name:"2 × Second tray"})).toBeVisible();
  await page.getByRole("button",{name:"Hand over"}).click();
  await expect(page.getByText(/Pickup confirmed.*Second tray/)).toBeVisible();
  expect(sent).toHaveLength(2);
  expect(sent[0]).toMatchObject({action:"check",version:"first:1",method:"code",code:"1245"});
  expect(sent[1]).toMatchObject({action:"redeem",version:"second:3",id:"second-order",selection:"signed-choice"});
});
