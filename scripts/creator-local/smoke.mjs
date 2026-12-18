import {chromium} from "@playwright/test";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import assert from "node:assert/strict";
const browser=await chromium.launch({executablePath:process.env.CREATOR_CHROMIUM||undefined,args:["--disable-dev-shm-usage","--disable-gpu"]});
try{
 const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
 await page.goto(pathToFileURL(resolve("test-reports/HelloDrop-324-creator.html")).href);
 for(const [stage,selector,value] of [["Order","pending","$1.50"],["Pickup","pickups","1"],["Review","payable","$1.50"],["Repeat","pending","$0.75"],["Refund","offset span","−$1.50"]]){
   await page.getByRole("button",{name:stage,exact:true}).click();
   assert.equal(await page.locator("#"+selector).textContent(),value);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   if(stage==="Repeat"){
     assert.equal(await page.locator(".order section b").first().textContent(),"Biryani Family Tray");
     assert.deepEqual(await page.locator(".order section small").allTextContents(),["Prosper · New","Frisco · Returning"]);
     await page.screenshot({path:"test-reports/HelloDrop-324-creator.png",fullPage:true});
   }
 }
 console.log("Mobile replay passed for all five stages.");
}finally{await browser.close()}
