import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {chromium} from "@playwright/test";

const server=spawn(process.execPath,["--import","tsx","scripts/cashier-local/server.ts"],{stdio:["ignore","pipe","inherit"]});
let browser;
try{
  let key;
  for await(const line of createInterface({input:server.stdout})){
    if(line.startsWith("Demo sign-in key ")){key=line.split(" ").pop();break}
  }
  assert.ok(key);
  browser=await chromium.launch({executablePath:process.env.CASHIER_CHROMIUM||undefined,args:["--disable-dev-shm-usage","--disable-gpu"]});
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
  page.setDefaultTimeout(6000);
  page.on("pageerror",e=>console.error(e.message));
  await page.goto("http://127.0.0.1:43210/");
  await page.fill("#password",key);await page.click("#login button");
  await page.locator(".item").first().waitFor();
  assert.equal(await page.locator(".item").count(),4);
  await page.getByText("Final count: 7 trays · 7 remaining").waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:"test-reports/cashier-mobile.png",fullPage:true});
  const png=await (await page.request.get("http://127.0.0.1:43210/sample.png")).body();
  const upload=()=>page.setInputFiles("#file",{name:"sample.png",mimeType:"image/png",buffer:png});
  await upload();await page.getByText("Collected · 2 trays",{exact:true}).waitFor();
  await upload();await page.getByText(/Already collected at/).waitFor();
  await page.locator(".item button").first().click();await page.click("#confirm");
  await page.getByText(/Full refund simulated/).waitFor();
  await page.getByText(/· Refunded/).waitFor();
  await page.screenshot({path:"test-reports/cashier-refund.png",fullPage:true});
  const code=await page.locator(".item").filter({hasText:"Ready"}).first().locator("b").textContent();
  await page.fill("#code",code);await page.click("#manual button");
  await page.getByText(/^Collected ·/).waitFor();
  await page.click("#exit");await page.locator("#login").waitFor();
  console.log("PASS mobile sign-in, QR image decode, duplicate refusal, simulated full refund, manual pass and sign-out");
}finally{await browser?.close();server.kill()}
