import {test,expect,type Page} from "@playwright/test";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {once} from "node:events";
import {createHash,createHmac,randomBytes} from "node:crypto";

import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {basename,join} from "node:path";
import {tmpdir} from "node:os";
import {PGlite} from "@electric-sql/pglite";

import {differentOffer} from "../approved-offer-fixture";
import {nextDropCopy} from "../../lib/pilot/next-drop";
test("[#560 RD-01] [#560 RD-02] [#499 RD-01] [#495 RD-01] C-4 C-5 [#474 RD-01] [#472 RD-03] D-1 S-3 T-5 T-73 approved alternative offer, tax, pass and staff handover",async({browser})=>{
  test.setTimeout(120000);
  const dir=mkdtempSync(join(tmpdir(),"hd-test-"));
  const db=new PGlite(dir);
  const day=new Date(Date.now()+86400000).toISOString().slice(0,10);
  
  const signingKey=randomBytes(32).toString("hex"),oldCookie=randomBytes(32).toString("hex");
  const {id,open,prior}=await differentOffer(db,day);
  const older=createHmac("sha256",signingKey).update("studio-buyer:"+oldCookie).digest("hex");
  await db.query("update hd_studio.test_run set state=$1::jsonb where drop_id=$2",
    [JSON.stringify({orders:prior.orders.map(o=>({...o,buyer:older}))}),prior.old]);
  await open();
  await db.close();
  const probe=createServer().listen(0,"127.0.0.1");await once(probe,"listening");
  const address=probe.address();if(!address||typeof address==="string")throw Error();
  await new Promise<void>(resolve=>probe.close(()=>resolve()));
  const origin="http://127.0.0.1:"+address.port;
  const codes=Array.from({length:3},()=>randomBytes(20).toString("base64url"));
  const start=(v=3)=>spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(address.port)],{
    stdio:"inherit",env:{PATH:process.env.PATH,NODE_ENV:"production",NEXT_TELEMETRY_DISABLED:"1",
      HELLODROP_STAGING:"1",HELLODROP_ENV:"staging",LIVE_PAYMENTS:"off",HELLODROP_ALLOW_SMS:"false",HD_PILOT:"1",HD_LOOPBACK_TEST:"1",HD_CUSTOMER_REHEARSAL_V2:"1",
      HD_SMS_PREVIEW:"1",HD_STUDIO_RUN:id+":"+v,HD_STUDIO_SETUP:"1",HD_TEST_DIRECTORY:basename(dir),
      HD_ACCESS_DIGESTS:codes.map(code=>createHash("sha256").update(code).digest("hex")).join("."),
      HD_REHEARSAL_KEY:signingKey,NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1",HELLODROP_PRODUCTION_SUPABASE_REF:"productionref"}
  });
  let server=start();
  const buyer=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:"reduce"});
  const staff=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  buyer.setDefaultTimeout(15000);staff.setDefaultTimeout(15000);
  const sign=async(p:Page,i:number)=>{await p.getByLabel("Staging password").fill(codes[i]);await p.getByRole("button",{name:"Sign in"}).click();};
  const click=(p:Page,name:string)=>p.getByRole("button",{name,exact:true}).click();
  const link=origin+"/frisco/studio/drop-"+id+"-3";
  const api=origin+"/api/simulation?run=studio";
  const post=(p:Page,data:object)=>p.request.post(api,{headers:{origin},data});
  const ready=()=>expect.poll(()=>fetch(link).then(r=>r.status).catch(()=>0),{timeout:30000}).toBe(200);
  try{
    await ready();
    expect((await post(buyer,{action:"offer"})).ok()).toBe(false);
    // The staging proxy serves a login page at the original URL. Even
    // social crawlers must not receive the dish, occasion or image metadata.
    const anonymous=await buyer.request.get(link,{headers:{"User-Agent":"Twitterbot/1.0"},maxRedirects:0});
    expect(anonymous.status()).toBe(200);
    const html=await anonymous.text();
    expect(html).toContain("Staging password");
    expect(html).not.toContain("Game Day · Feeds 4");
    expect(html).not.toMatch(/Garden Taco Box|og:title|og:image|twitter:image/i);
    expect((await buyer.request.get(api+"&media=poster")).ok()).toBe(false);
    await buyer.goto(link);
    await expect(buyer).toHaveTitle("HelloDrop · Private staging");
    await expect(buyer.locator('meta[property^="og:"]')).toHaveCount(0);
    await sign(buyer,0);
    const slide=buyer.locator('[data-active="true"]');
    const claim=slide.getByRole("button",{name:"Claim for $27"});
    await expect(claim).toBeEnabled({timeout:25000});
    await expect(slide.getByTestId("p1a-name")).toHaveText("Garden Taco Box");
    await expect(slide.getByTestId("p1a-fact")).toHaveText("13 left");
    expect((await buyer.request.get(api+"&version="+id+":2&media=video")).status()).toBe(404);
    const clip=await buyer.request.get(api+"&version="+id+":3&media=video");
    expect(clip.status()).toBe(200);
    expect((await buyer.request.get(api+"&media=poster")).ok()).toBe(true);
    expect((await post(buyer,{action:"staff"})).status()).toBe(403);
    const offer=await (await post(buyer,{action:"offer"})).json();
    expect(offer.limit).toBe(2);
    expect(JSON.stringify(offer)).not.toMatch(/commission|newPay|remitter|hd_studio/);
    expect((await post(buyer,{action:"hold",phone:"2025550100",version:offer.version,units:3})).status()).toBe(409);
    await buyer.goto(origin+"/frisco");
    await expect(slide.getByTestId("p1a-name")).toHaveText("Garden Taco Box");
    await buyer.goto(link);
    await claim.click();
    await click(buyer,"Add one");
    await expect(buyer.getByRole("button",{name:"Add one"})).toBeDisabled();
    const addressLink=buyer.getByRole("dialog",{name:"Checkout"}).getByRole("link",{name:"87 Example Street"});
    await expect(addressLink).toHaveCSS("color","rgb(24, 24, 27)");
    await expect(buyer.locator(".checkout-top-card")).toHaveCSS("background-color","rgb(255, 255, 255)");
    await buyer.setViewportSize({width:320,height:640});
    const minus=await buyer.getByRole("button",{name:"Remove one"}).boundingBox(),plus=await buyer.getByRole("button",{name:"Add one"}).boundingBox();
    expect(minus).not.toBeNull();expect(plus).not.toBeNull();expect(Math.abs(minus!.y-plus!.y)).toBeLessThan(2);
    await expect(buyer.locator(".checkout-clock .drop-live")).toHaveCSS("color","rgb(229, 9, 20)");
    await expect(buyer.getByRole("dialog",{name:"Checkout"})).toContainText("Full simulated refund including tax until claims close. No refunds after cutoff or for no-shows. Limit 2 cancellations per phone per Drop. After 2, this number cannot claim again on this Drop.");
    const smallFooter=buyer.getByTestId("checkout-total-pay");
    await expect(smallFooter).toBeInViewport({ratio:1});
    expect((await smallFooter.boundingBox())!.height).toBeLessThan(175);
    const phoneField=buyer.getByLabel("Mobile number");
    await phoneField.evaluate(el=>el.scrollIntoView({block:"center"}));
    await expect(phoneField).toBeInViewport({ratio:1});
    expect((await phoneField.boundingBox())!.y+(await phoneField.boundingBox())!.height).toBeLessThanOrEqual((await smallFooter.boundingBox())!.y);
    await buyer.setViewportSize({width:390,height:844});
    const optIn=buyer.getByRole("checkbox",{name:"Yes, text me about new Drops",exact:true});
    await expect(optIn).toHaveCount(0);
    await click(buyer,"Pay $58.46");
    await click(buyer,"Confirm test payment · $58.46");
    await expect(buyer.getByTestId("customer-pass")).toContainText("2 × Garden Taco Box · $58.46 paid");
    await expect(buyer.getByTestId("customer-pass")).toContainText("87 Example Street");
    const paidPass=buyer.getByTestId("customer-pass");
    await expect(paidPass).toHaveCSS("background-color","rgb(255, 255, 255)");
    await expect(paidPass.locator(".customer-pass-code")).toHaveCSS("background-color","rgb(255, 255, 255)");
    await expect(paidPass.locator(".customer-pass-success svg")).toHaveCSS("color","rgb(21, 128, 61)");
    await expect(paidPass.getByRole("heading",{name:"It’s yours."})).toBeVisible();
    await expect(buyer.getByRole("region",{name:"DropList signup"}).getByRole("heading",{name:"Text me the next Drop"})).toBeVisible();
    for(const width of [320,390,430]){
      await buyer.setViewportSize({width,height:844});
      const summary=await paidPass.getByRole("heading",{name:"2 × Garden Taco Box · $58.46 paid"}).boundingBox();
      const qr=await paidPass.getByAltText("Pickup QR code").boundingBox();
      const digits=await paidPass.getByTestId("pickup-code").boundingBox();
      const address=await paidPass.getByRole("link",{name:"87 Example Street"}).boundingBox();
      expect(summary).not.toBeNull();expect(qr).not.toBeNull();expect(digits).not.toBeNull();expect(address).not.toBeNull();
      expect(summary!.y+summary!.height).toBeLessThanOrEqual(qr!.y);
      expect(qr!.y+qr!.height).toBeLessThanOrEqual(digits!.y);
      expect(digits!.y+digits!.height).toBeLessThanOrEqual(address!.y);
      expect(qr!.x).toBeGreaterThanOrEqual(0);expect(qr!.x+qr!.width).toBeLessThanOrEqual(width);
      expect(await paidPass.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    }
    await buyer.setViewportSize({width:390,height:844});
    await expect(optIn).toBeVisible();
    await expect(optIn).not.toBeChecked();
    const disclosure=buyer.locator(".hd-consent small").filter({hasText:"By checking this box"});
    await expect(disclosure).toBeVisible();
    await expect(disclosure).toHaveCSS("font-size","12px");
    await expect(optIn).toHaveAccessibleDescription(/By checking this box, I agree to receive recurring automated marketing texts from HelloDrop.*STOP.*HELP/);
    expect("Yes, text me about new Drops\n"+await disclosure.textContent()).toBe(nextDropCopy);
    await expect(disclosure.getByRole("link",{name:"Terms"})).toHaveAttribute("href","/terms");
    await expect(disclosure.getByRole("link",{name:"Privacy Policy"})).toHaveAttribute("href","/privacy");
    for(const name of ["Terms","Privacy Policy"]){
      const link=disclosure.getByRole("link",{name});
      await expect(link).toHaveCSS("color","rgb(24, 24, 27)");
      await expect(link).toHaveCSS("text-decoration-line","underline");
    }
    await expect(buyer.getByRole("region",{name:"DropList signup"}).getByLabel("Mobile number")).toBeVisible();
    const code=await buyer.getByTestId("pickup-code").textContent();
    expect(code).toMatch(/^\d{4}$/);
    await buyer.getByAltText("Pickup QR code").evaluate((el:HTMLImageElement)=>el.decode());
    const reference=await buyer.getByText(/^Order [a-f0-9]{8}$/).textContent();
    // Browser contract only. Intercept every Checkout request in this
    // page, reuse its own receipt, and never send a request to Stripe.
    const saved=await (await post(buyer,{action:"offer"})).json();
    const checkout="https://checkout.stripe.com/c/pay/cs_test_OfflineOnly";
    let returned=false,verified=false;
    await buyer.route("https://checkout.stripe.com/**",async route=>{
      expect(route.request().url()).toBe(checkout);
      returned=true;
      await route.fulfill({contentType:"text/html",body:"<a href='"+link+"#checkout'>Return to test Drop</a>"});
    });
    await buyer.route(api,async route=>{
      const data=route.request().postDataJSON();
      if(data.action==="hold"){
        expect(data.units).toBe(2);expect(data.nextDrop).toBeUndefined();
        expect(data.nextDropVersion).toBeUndefined();
        await route.fulfill({json:{redirect:checkout}});return;
      }
      expect(data.action).toBe("offer");
      if(data.checkReturn===true&&returned)verified=true;
      await route.fulfill({json:{...(verified?saved:offer),stripe:true}});
    });
    await buyer.goto(origin+"/frisco");
    await buyer.goto(link);
    await claim.click();
    await expect(optIn).toHaveCount(0);
    await expect(buyer.getByText(/Use Stripe test details only/)).toBeVisible();
    await click(buyer,"Add one");
    await expect(buyer.getByText("2 × $27.00 = $54.00 · Tax $4.46 · Total $58.46",{exact:true})).toBeVisible();
    await click(buyer,"Pay $58.46");
    await buyer.getByRole("link",{name:"Return to test Drop"}).click();
    await expect(buyer.getByTestId("customer-pass")).toContainText("2 × Garden Taco Box · $58.46 paid");
    expect(verified).toBe(true);
    await expect(optIn).toBeVisible();
    await expect(optIn).not.toBeChecked();
    await expect(buyer.getByTestId("pickup-code")).toHaveText(code!);
    await expect(buyer.getByText("Reset my test order")).toHaveCount(0);
    await buyer.unroute(api);
    await staff.goto(origin+"/pickup");await sign(staff,1);
    await expect(staff.getByRole("heading",{name:"Cedar Test Kitchen"})).toBeVisible();
    await expect(staff.getByText(/2 × Garden Taco Box/)).toContainText(reference!,{timeout:20000});
    await staff.getByLabel(/Simulate pickup/).check();
    const lookup=async()=>{for(const digit of code!)await click(staff,digit);};
    await lookup();await click(staff,"Hand over");
    await expect(staff.getByText(/Pickup confirmed/)).toBeVisible();
    await lookup();
    await expect(staff.getByText(/Already picked up/)).toBeVisible();
    await staff.getByRole("combobox").selectOption("original");
    await expect(staff.getByRole("heading",{name:"Saffron Table"})).toBeVisible();
    await buyer.context().addCookies([{url:origin,name:"hd-studio-buyer",value:oldCookie}]);
    await buyer.goto(link);
    await claim.click();
    await buyer.getByText("Previous test passes").click();
    await expect(buyer.getByTestId("customer-pass").locator("h2")).toHaveText(["Biryani Test Tray","Biryani Test Tray"]);
    const stopped=once(server,"exit");server.kill();await stopped;
    server=start(99);
    await expect.poll(()=>fetch(origin+"/pickup").then(r=>r.status).catch(()=>0),{timeout:30000}).toBe(200);
    await staff.goto(origin+"/pickup");
    await expect(staff.getByText(/Studio Drop unavailable/)).toBeVisible();
    await expect(staff.getByRole("combobox")).toHaveValue("original");
  }finally{
    await buyer.close();await staff.close();
    if(server.exitCode===null&&server.signalCode===null){const done=once(server,"exit");server.kill();await done;}
    rmSync(dir,{recursive:true,force:true});
  }
});
