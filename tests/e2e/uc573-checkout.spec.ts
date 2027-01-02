import {test,expect} from "@playwright/test";
import {build} from "esbuild";

test("[#573 RD-01] [#573 RD-02] [#576 RD-02] [#576 RD-03] [#576 RD-04] [#576 RD-05] [#576 RD-06] [#579 RD-01] [#579 RD-02] [#579 RD-03] D-13 D-16 T-104 mobile checkout and long pickup address",async({page})=>{
 test.setTimeout(90000);
 const bundle=await build({stdin:{loader:"tsx",resolveDir:process.cwd(),contents:`
 import {createRoot} from "react-dom/client";
 import {Customer} from "./app/studio/drops/setup/customer";
 import {empty} from "./lib/drops/setup";
 const draft={...empty,name:"Family Thali",restaurant:"Sample Kitchen",address:"2800 E Sample Boulevard, Unit 180",city:"Frisco",date:"2027-01-04",start:"10:03",end:"15:03",opens:"2026-12-10T10:00",price:"35",stock:"30",limit:"2",prep:"60",tax:"0",feeds:"4",unit:"tray",plural:"trays",contains:["Milk"],contents:"Biryani, raita"};
 import {Reservation,useReservation,Checkout} from "./app/p1a-preview/reservation";
 import {AlertForm} from "./app/alerts/forms";
 function Buyer(){
   const state=useReservation(true,()=>{},true,true,"studio-test-1","",true);
   return <Reservation.Provider value={state}><main className="market-frame"><dialog open className="market-checkout"><Checkout/></dialog></main></Reservation.Provider>
 }
 const root=createRoot(document.getElementById("root"));
 window.buy=()=>root.render(<Buyer/>);
 window.alerts=()=>root.render(<AlertForm surface="sheet"/>);
 window.dine=()=>root.render(<Customer key="dine" saved={{id:"test",revision:91,draft:{...draft,format:"dine_in"}}} back={()=>{}}/>);
 root.render(<Customer saved={{id:"test",revision:91,draft}} back={()=>{}}/>)
 `},write:false,outdir:"out",bundle:true,jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}});
 await page.clock.install({time:new Date("2027-01-03T14:00:00Z")});
 await page.route("**/*",r=>r.fulfill({contentType:"text/html",body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;--brand:#e50914}</style><div id="root"></div>'}));
 await page.goto("https://checkout.test/");
 await page.addStyleTag({content:bundle.outputFiles.find(f=>f.path.endsWith(".css"))!.text});
 await page.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith(".js"))!.text});
 await page.emulateMedia({reducedMotion:"no-preference"});
 await page.setViewportSize({width:390,height:844});
 // Compare the badge to its previous presentation on the same shared face,
 // with identical date, stock, fonts and viewport. Only the badge may move.
 const legacy=await page.addStyleTag({content:`
 .drop-live-slot .drop-live{position:static;transform:none;padding:0;background:none;font-size:inherit;line-height:inherit;gap:4px}
 .drop-live-slot .drop-live::before{width:6px;height:6px}
 .drop-live-space{display:none}
 `});
 await legacy.evaluate(e=>(e as HTMLStyleElement).disabled=true);
 const face=page.locator(".market-preview .p1a-content");
 const unchanged=async(selectors:string[])=>{
   const measure=()=>Promise.all(selectors.map(async selector=>{
     const box=await page.locator(selector).first().boundingBox();
     expect(box,selector).not.toBeNull();return box!;
   }));
   const current=await measure();
   await legacy.evaluate(e=>(e as HTMLStyleElement).disabled=false);
   const old=await measure();
   await legacy.evaluate(e=>(e as HTMLStyleElement).disabled=true);
   for(let i=0;i<old.length;i++)for(const field of ["x","y","width","height"] as const)
     expect(Math.abs(current[i][field]-old[i][field]),selectors[i]+" "+field).toBeLessThanOrEqual(1);
 };
 for(const width of [320,390,430]){
   await page.setViewportSize({width,height:844});
   await expect(face.locator(".drop-live")).toBeVisible();
   await unchanged([".market-preview [data-testid=p1a-name]",".market-preview .market-when",".market-preview [data-testid=p1a-fact]",".market-preview .drop-close-label",".market-preview .drop-clock-digits",".market-preview [data-testid=p1a-action]"]);
   const badge=(await face.locator(".drop-live").boundingBox())!,digits=(await face.locator(".drop-clock-digits").boundingBox())!;
   expect(badge.y+badge.height).toBeLessThan(digits.y);
 }
 await page.getByTestId("p1a-action").click();
 const sheet=page.locator("dialog"),badge=sheet.locator(".drop-live");
 await expect(badge).toHaveCSS("background-color","rgb(229, 9, 20)");
 await expect(badge).toHaveCSS("font-size","13px");
 const pulse=()=>badge.evaluate(e=>getComputedStyle(e,"::before").animationDuration);
 expect(await pulse()).toBe("1.4s");
 await page.emulateMedia({reducedMotion:"reduce"});
 expect(await pulse()).toBe("0s");
 for(const width of [320,390,430]){
   await page.setViewportSize({width,height:844});
   await unchanged(["dialog .drop-compact-text","dialog [data-testid=checkout-total-pay]"]);
   const slot=sheet.locator(".checkout-window");
   await expect(slot).toContainText("Mon, Jan 4, 10:03 AM–3:03 PM CT");
   const box=(await slot.boundingBox())!,address=(await sheet.getByText(/2800 E Sample/).boundingBox())!;
   expect(box.height).toBeLessThan(60);
   expect(box.y+box.height).toBeLessThanOrEqual(address.y+1);
   expect(await sheet.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);
   expect((await sheet.boundingBox())!.y+(await sheet.boundingBox())!.height).toBeCloseTo(844,0);
 }
 await sheet.getByLabel("Add one").click();
 await expect(sheet.getByText("Pay $70.00")).toBeDisabled();
 await expect(sheet.getByText("Pay $70.00")).toHaveCSS("background-color","rgb(229, 9, 20)");
 await page.evaluate("window.dine()");
 await page.getByTestId("p1a-action").click();
 await expect(sheet).toContainText("Covers 4 people. Walk in. Seating is first come, first served.");
 await sheet.getByLabel("Add one").click();
 await expect(sheet).toContainText("Covers 8 people. Walk in. Seating is first come, first served.");
 const actions:string[]=[];
 let offerReads=0;
 let stalled=false,confirmStalled=false;
 await page.route("**/api/simulation*",async r=>{
   const {action}=r.request().postDataJSON();
   actions.push(action);
   if(action==="offer"){
     offerReads++;
     if(offerReads===2){await r.fulfill({status:503,json:{error:"retry"}});return;}
     if(offerReads===4){stalled=true;return;}
     if(offerReads===5){confirmStalled=true;return;}
   }
   await r.fulfill({json:{version:"test:1",quantity:30,free:18,limit:2,prices:[{total:3500,tax:0},{total:7000,tax:0}],taxMode:"included",name:"Tray",seller:"Kitchen",cents:3500,zone:"America/Chicago",pickupStart:"2027-01-04T16:03:00Z",pickupEnd:"2027-01-04T21:03:00Z",own:action==="hold"?{id:"hold",units:2,pending:false}:undefined,rehearsal:action==="complete",receipt:action==="complete"?{code:"test-pass",pickupCode:"1234",units:2,name:"Tray",total:7000,seller:"Kitchen",address:"2800 E Sample Boulevard",contents:"Biryani",version:"test:1"}:undefined}});
 });
 await page.evaluate("window.buy()");
 await expect(sheet).toContainText("18 left · 17 after your order");
 await sheet.getByLabel("Add one").click();
 await expect(sheet).toContainText("18 left · 16 after your order");
 const phone=sheet.locator("input[type=tel]"),pay=sheet.getByText("Pay $70.00");
 await phone.fill("214555");
 await expect(sheet).toContainText("4 more digits needed");
 await pay.click();
 expect(actions).toEqual(["offer"]);
 const repairPhone=async(field:typeof phone)=>{
   await field.fill("2145590123");
   await field.evaluate(e=>(e as HTMLInputElement).setSelectionRange(7,7));
   await field.press("Backspace");
   await field.press("5");
   await expect(field).toHaveValue("214-555-0123");
 };
 await repairPhone(phone);
 await expect(sheet).toContainText("Number looks good");
 await page.clock.fastForward(5000);
 await expect(sheet.getByRole("alert")).toContainText("Couldn’t confirm availability");
 await expect(sheet.getByRole("button",{name:/^Pay /})).toHaveCount(0);
 await page.clock.fastForward(10000);
 await expect(phone).toHaveValue("214-555-0123");
 await expect(pay).toBeEnabled();
 await expect(sheet).toContainText("18 left · 16 after your order");
 await page.clock.fastForward(5000);
 await expect.poll(()=>stalled).toBe(true);
 await expect(pay).toBeEnabled();
 await pay.evaluate(e=>{if(e instanceof HTMLButtonElement){e.click();e.click();}});
 await expect(sheet).toContainText("Confirm test payment");
 expect(actions).toEqual(["offer","offer","offer","offer","hold"]);
 expect(await sheet.evaluate(e=>parseFloat(getComputedStyle(e).paddingBottom))).toBeGreaterThanOrEqual(34);
 for(const width of [320,390,430]){
   await page.setViewportSize({width,height:844});
   const confirm=sheet.getByRole("button",{name:/Confirm test payment/});
   await confirm.scrollIntoViewIfNeeded();
   const gap=await sheet.evaluate(e=>{e.scrollTop=e.scrollHeight;return e.getBoundingClientRect().bottom-e.querySelector("button.trial-cta")!.getBoundingClientRect().bottom;});
   expect(gap).toBeGreaterThanOrEqual(33);
 }
 await page.clock.fastForward(2500);
 await expect.poll(()=>confirmStalled).toBe(true);
 const confirm=sheet.getByRole("button",{name:/Confirm test payment/});
 await expect(confirm).toBeEnabled();
 await expect(confirm).toHaveCSS("background-color","rgb(229, 9, 20)");
 await confirm.evaluate(e=>{if(e instanceof HTMLButtonElement){e.click();e.click();}});
 await expect.poll(()=>actions.filter(a=>a==="complete").length).toBe(1);
 await expect(sheet.getByTestId("customer-pass")).toBeVisible();
 for(const width of [320,390,430]){
   await page.setViewportSize({width,height:844});
   const gap=await sheet.evaluate(e=>{e.scrollTop=e.scrollHeight;const last=e.querySelector(".paid-checkout")!.lastElementChild!;return e.getBoundingClientRect().bottom-last.getBoundingClientRect().bottom;});
   expect(gap).toBeGreaterThanOrEqual(33);
 }
 await page.evaluate("window.alerts()");
 await repairPhone(page.getByLabel("Mobile number"));
 await expect(page.getByText("Number looks good")).toBeVisible();
});
