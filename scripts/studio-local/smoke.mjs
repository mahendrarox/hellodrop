import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {mkdirSync} from "node:fs";
import {chromium} from "@playwright/test";
import assert from "node:assert/strict";

// [#296 RD-03] [#344 RD-02] Two isolated browser sessions. No external requests.
const server=spawn(process.execPath,["--import","tsx","scripts/studio-local/server.ts","--temporary"],{stdio:["ignore","pipe","inherit"]});
let browser;
try{
  const keys={};
  for await(const line of createInterface({input:server.stdout})){
    const found=line.match(/^Local (founder|restaurant) key (\w+)$/);
    if(found)keys[found[1]]=found[2];
    if(keys.founder&&keys.restaurant)break;
  }
  assert.ok(keys.founder&&keys.restaurant,"Server did not start");
  browser=await chromium.launch({executablePath:process.env.CASHIER_CHROMIUM||undefined,args:["--disable-dev-shm-usage","--disable-gpu"]});
  mkdirSync("test-reports",{recursive:true});
  const url="http://127.0.0.1:43223";
  async function signIn(who,width){
    const p=await browser.newPage({viewport:{width,height:900}});
    p.setDefaultTimeout(15000);
    p.on("pageerror",e=>console.error(e.message.slice(0,160)));
    await p.route("**/*",route=>route.request().url().startsWith(url+"/")?route.continue():route.abort());
    await p.goto(url+"/studio/drops",{timeout:60000});
    await p.locator(".plan-login button:enabled").waitFor();
    await p.getByLabel("Sign-in key").fill(keys[who]);await p.getByRole("button",{name:"Sign in",exact:true}).click();
    await p.getByRole("heading",{name:"Drop schedule"}).waitFor().catch(async e=>{
      console.error("Sign-in state",await p.locator("main").innerText());throw e;
    });
    return p;
  }
  const click=(p,name)=>p.getByRole("button",{name,exact:true}).click();
  const fits=async p=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const founder=await signIn("founder",1140);
  await click(founder,"New Drop");
  await founder.getByLabel("milk",{exact:true}).check();
  await founder.getByText("$1.22",{exact:true}).waitFor();
  await fits(founder);
  await founder.screenshot({path:"test-reports/studio-create.png",fullPage:true});
  await click(founder,"Save draft");
  await founder.getByText("Awaiting restaurant",{exact:true}).waitFor();
  await founder.reload();
  await founder.getByText("Awaiting restaurant",{exact:true}).waitFor();
  const restaurant=await signIn("restaurant",390);
  await restaurant.getByText("Biryani Family Tray",{exact:true}).waitFor();
  assert.equal(await restaurant.getByText("Processing estimate").count(),0);
  assert.equal(await restaurant.getByRole("button",{name:"Edit run"}).count(),0);
  await fits(restaurant);
  await restaurant.screenshot({path:"test-reports/studio-confirm.png",fullPage:true});
  await click(restaurant,"Confirm offer");
  await restaurant.getByText("Awaiting founder",{exact:true}).waitFor();
  await click(founder,"Refresh");await click(founder,"Approve schedule");
  await founder.getByText("Scheduled",{exact:true}).waitFor();
  await founder.screenshot({path:"test-reports/studio-schedule.png",fullPage:true});
  await founder.setViewportSize({width:390,height:844});
  await click(founder,"Edit run");
  await founder.getByLabel("Price ($)",{exact:true}).fill("29");
  await fits(founder);
  await click(founder,"Save changes");
  await founder.getByText("Awaiting restaurant",{exact:true}).waitFor();
  await click(restaurant,"Refresh");await restaurant.getByText("$29.00",{exact:true}).waitFor();
  await fits(restaurant);
  console.log("PASS two roles, draft reload, mobile confirmation, founder schedule and approval reset");
}finally{
  await browser?.close();server.kill();
}
