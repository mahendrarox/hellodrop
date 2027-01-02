import {test,expect} from "@playwright/test";
import {build} from "esbuild";

// Shipping Market + reservation polling, with a controlled server clock and
// synthetic offers only. Never hit a hosted API or create a payment or text.
test("[#549 RD-01] [#549 RD-02] D-13 D-45 T-34 T-73 scheduled phone layouts, opening and preserved Alerts draft",async({browser})=>{
  test.setTimeout(90000);
  const bundle=await build({stdin:{loader:"tsx",resolveDir:process.cwd(),contents:`
    import {createRoot} from "react-dom/client";
    import {brandStyle} from "./lib/brand";
    import {Market} from "./app/p1a-preview/market";
    Object.entries(brandStyle).forEach(([key,value])=>document.documentElement.style.setProperty(key,value));
    const now=Date.parse("2027-01-16T16:00:00Z");
    const cards=[{restaurant:{name:"Saffron Table",address:"123 Example Way"},area:{slug:"prosper",name:"Prosper",time_zone:"America/Chicago"},
      cuisine:{label:"Indian"},drops:[{drop:{restaurant_id:"studio-fixture",slug:"biryani"},run:{id:"studio-fixture-1",name:"Biryani Tray",
      price_cents:3200,allergens:[],includes:[],poster_url:"/poster.webp",video_url:null,initialAvailability:"closed",
      use_starts_at:"2027-01-17T00:00:00Z",use_ends_at:"2027-01-17T02:00:00Z",
      openingWindow:{asOf:now,opensAt:now+10000}}}]}];
    createRoot(document.getElementById("app")).render(<Market direct={location.pathname.endsWith("/biryani")} cards={cards} settings={{customerRehearsal:true}}/>);
  `},write:false,outdir:"out",jsx:"automatic",bundle:true,define:{"process.env.NODE_ENV":'"production"'}});
  const code=(suffix:string)=>bundle.outputFiles.find(f=>f.path.endsWith(suffix))!.text;
  const origin="http://127.0.0.1:41982";
  for(const width of [320,390,430]){
    const page=await browser.newPage({viewport:{width,height:844},hasTouch:true,isMobile:true});
    try{
      let state:"scheduled"|"open"|"sold"|"stopped"|"closed"|"held"="scheduled";
      let requests=0,holds=0;
      await page.clock.setFixedTime(new Date("2027-01-16T23:00:00Z")); // seven hours fast
      await page.route("**/*",async route=>{
        const url=new URL(route.request().url());
        if(url.origin!==origin)return route.abort();
        if(url.pathname==="/api/simulation"){
          const data=route.request().postDataJSON();
          if(data.action!=="offer"){holds++;return route.fulfill({status:403,json:{error:"test"}});}
          requests++;
          const now=Date.parse("2027-01-16T16:00:00Z");
          return route.fulfill({json:{version:"fixture:1",name:"Biryani Tray",seller:"Saffron Table",cents:3200,limit:1,quantity:20,
            free:state==="sold"||state==="held"?0:12,closed:state!=="open"&&state!=="held",stopped:state==="stopped",soldOut:state==="sold",own:null,
            prices:[{tax:0,total:3200}],taxMode:"included",zone:"America/Chicago",pickupStart:"2027-01-17T00:00:00Z",pickupEnd:"2027-01-17T02:00:00Z",
            openingWindow:state==="scheduled"?{asOf:now,opensAt:now+10000}:undefined,
            claimWindow:{asOf:now,closesAt:now+3600000}}});
        }
        if(url.pathname==="/app.js")return route.fulfill({body:code(".js"),contentType:"text/javascript"});
        if(url.pathname.endsWith(".webp"))return route.fulfill({path:"public/p1a-fixtures/biryani.webp"});
        if(url.pathname.endsWith(".svg")||url.pathname.endsWith(".png"))return route.fulfill({status:404});
        return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}'+code(".css")+'</style><div id="app"></div><script src="/app.js"></script>'});
      });
      await page.goto(origin);
      const card=page.locator(".market-offer");
      await expect(card.getByText("Coming soon",{exact:true})).toBeVisible();
      await expect(card.locator("form")).toHaveCount(0);
      await expect(card.getByRole("button",{name:/Claim for/})).toHaveCount(0);
      await expect(page.locator("#after-drops form")).toHaveCount(1);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      await page.goto(origin+"/prosper/studio/biryani#checkout");
      await expect(card.getByText("Coming soon",{exact:true})).toBeVisible();
      await expect(card.getByText("$32.00 total with tax",{exact:true})).toBeVisible();
      await expect(card.getByRole("button",{name:/Claim for/})).toHaveCount(0);
      await expect(page.getByRole("dialog",{name:"Checkout"})).toBeHidden();
      const input=page.locator(".market-detail > .market-offer + .alert-section input[name=phone]");
      await input.fill("21455501");
      await input.focus();
      const show=async()=>page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
      // Simulate background/foreground visibility; opening still needs a fresh server sample.
      if(width!==390){
        await page.evaluate(()=>Object.defineProperty(document,"hidden",{configurable:true,value:true}));
        await show();
      }
      state="open";
      if(width!==390){
        await page.evaluate(()=>Object.defineProperty(document,"hidden",{configurable:true,value:false}));
        await show();
      }
      // At 390px no visibility event: the real reservation timer refreshes.
      await expect(card.getByRole("button",{name:"Claim for $32"})).toBeEnabled({timeout:20000});
      await expect(input).toHaveValue("214-555-01");
      await expect(input).toBeFocused();
      expect(holds).toBe(0);
      expect(requests).toBeGreaterThan(0);
      for(const terminal of ["sold","stopped","closed","held"] as const){
        state="scheduled";
        await page.goto(origin+"/prosper/studio/biryani");
        await expect(card.getByText("Coming soon",{exact:true})).toBeVisible();
        state=terminal;
        await show();
        await expect(card.getByText("Coming soon",{exact:true})).toHaveCount(0,{timeout:20000});
        await expect(card.getByRole("button",{name:/Claim for/})).toHaveCount(0);
        await expect(card.getByText("$32.00 total with tax",{exact:true})).toBeVisible();
        expect(holds).toBe(0);
      }
    }finally{await page.close();}
  }
});
