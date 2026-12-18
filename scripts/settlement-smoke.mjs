import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {chromium} from "@playwright/test";
const server=spawn(process.execPath,["--import","tsx","scripts/settlement-local.ts"],{stdio:["ignore","pipe","inherit"]});
let browser;
try{
  let url;
  for await(const line of createInterface({input:server.stdout})){
    if(line.startsWith("Synthetic restaurant settlements at ")){url=line.split(" ").pop();break}
  }
  assert.equal(url,"http://127.0.0.1:43222");
  browser=await chromium.launch({executablePath:process.env.CASHIER_CHROMIUM||undefined,args:["--disable-dev-shm-usage","--disable-gpu"]});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(6000);
  await page.goto(url);
  const fits=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await fits();
  await page.getByText("$16.70",{exact:true}).waitFor();
  await page.selectOption("select","failed");
  assert.equal(await page.locator("article:visible").count(),1);
  await page.getByRole("button").click();
  await page.waitForSelector("article[data-state=completed]:nth-of-type(3)");
  assert.equal(await page.locator("[data-state=completed]").count(),3);
  await page.getByText("View restaurant statement").first().click();
  assert.equal(await page.locator(".big").textContent(),"$170.00");
  assert.equal(await page.getByText("Run contribution").count(),0);
  await fits();
  await page.screenshot({path:"test-reports/settlement-mobile.png",fullPage:true});
  const pdf=await page.pdf({format:"Letter",margin:{top:"0.5in",bottom:"0.5in"}});
  assert.equal(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)?.length,1);
  console.log("PASS settlement filter, simulated payout recovery, mobile layout, restaurant statement and one-page print");
}finally{await browser?.close();server.kill()}
