import {checkPhoneLayouts} from "./feed-clock-position";
import {test,expect,type Page} from "@playwright/test";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {once} from "node:events";
import {createHash,randomBytes} from "node:crypto";

test("[#449 RD-01] [#443 RD-01] [#443 RD-02] [#443 RD-03] [#443 RD-04] [#443 RD-05] [#443 RD-06] D-13 D-45 T-5 T-33 T-42 X-1 X-3 X-6 X-8 X-9 S-3 NF-13 private loopback customer screens and authenticated staff",async({browser},info)=>{
  test.setTimeout(90000);
  const probe=createServer().listen(0,"127.0.0.1");await once(probe,"listening");
  const address=probe.address();if(!address||typeof address==="string")throw Error();
  await new Promise<void>(resolve=>probe.close(()=>resolve()));
  const origin="http://127.0.0.1:"+address.port;
  const codes=Array.from({length:3},()=>randomBytes(20).toString("base64url"));
  const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(address.port)],{
    stdio:"inherit",env:{PATH:process.env.PATH,NODE_ENV:"production",NEXT_TELEMETRY_DISABLED:"1",
      HELLODROP_STAGING:"1",HELLODROP_ENV:"staging",LIVE_PAYMENTS:"off",HELLODROP_ALLOW_SMS:"false",HD_PILOT:"1",HD_LOOPBACK_TEST:"1",HD_CUSTOMER_REHEARSAL_V2:"1",
      HD_ACCESS_DIGESTS:codes.map(code=>createHash("sha256").update(code).digest("hex")).join("."),
      HD_REHEARSAL_KEY:randomBytes(32).toString("hex"),NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1",HELLODROP_PRODUCTION_SUPABASE_REF:"productionref"}
  });
  const buyer=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:"reduce"});
  const staff=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  const sign=async(p:Page,i:number)=>{await p.getByLabel("Staging password").fill(codes[i]);await p.getByRole("button",{name:"Sign in"}).click();};
  const click=(p:Page,name:string)=>p.getByRole("button",{name,exact:true}).click();
  const shot=(name:string)=>buyer.screenshot({path:info.outputPath(name+".png"),animations:"disabled"});
  try{
    await expect.poll(()=>fetch(origin+"/prosper").then(r=>r.status).catch(()=>0),{timeout:40000}).toBe(200);
    await buyer.goto(origin+"/prosper/saffron-table/biryani");await sign(buyer,0);
    const slide=buyer.locator('[data-active="true"]');
    await expect(slide.getByRole("button",{name:"Claim for $32"})).toBeEnabled();
    const timer=slide.getByRole("timer");
    await expect(timer).toHaveAccessibleName(/Live\. Closes in/);
    await expect(timer.locator(".drop-live")).toHaveCSS("color","rgb(255, 255, 255)");
     await expect(timer.locator(".drop-live")).toHaveCSS("background-color","rgb(229, 9, 20)");
    await checkPhoneLayouts(buyer);
    await shot("01-local-before");
    await slide.getByTestId("p1a-quiet").click();
    const details=buyer.getByTestId("p1b-details-content");
    await expect(details.locator(".more-info-photo img")).toBeVisible();
    await expect(details.locator(".more-info-clock .drop-clock")).toHaveCSS("background-color","rgb(255, 255, 255)");
    await expect(details.locator(".drop-live")).toHaveCSS("color","rgb(255, 255, 255)");
     await expect(details.locator(".drop-live")).toHaveCSS("background-color","rgb(229, 9, 20)");
    await expect(details.getByTestId("p1b-allergens")).toBeVisible();
    await expect(details.locator(".more-info-card")).toContainText(["What you get","Pickup"]);
    await expect(details.locator(".drop-visible-facts")).toContainText("Available");
    await expect(details.locator("details[open]")).toHaveCount(0);
    await expect(details.getByRole("button",{name:"Claim for $32"})).toBeVisible();
    await shot("03-local-details");
    for(const viewport of [{width:320,height:568},{width:820,height:1180}]){
      await buyer.setViewportSize(viewport);
      const action=details.getByRole("button",{name:"Claim for $32"});
      await expect(action).toBeInViewport();
      await expect(buyer.getByLabel("Close details")).toBeInViewport();
    }
    await buyer.setViewportSize({width:390,height:844});
    await details.getByTestId("p1b-includes").scrollIntoViewIfNeeded();
    await expect(details.getByTestId("p1b-includes")).toBeVisible();
    await buyer.getByLabel("Close details").click();
    await click(buyer,"Claim for $32");
    const rehearsalPay=buyer.getByRole("button",{name:"Pay $32.00",exact:true});
    for(const width of [320,430,390]){
      await buyer.setViewportSize({width,height:844});
      await expect(rehearsalPay).toBeEnabled();
      await expect(rehearsalPay).toHaveCSS("background-color","rgb(229, 9, 20)");
      await expect(rehearsalPay).toHaveCSS("color","rgb(255, 255, 255)");
      await expect(rehearsalPay).toHaveCSS("-webkit-text-fill-color","rgb(255, 255, 255)");
      await expect(rehearsalPay).toHaveCSS("font-size","21px");
      await expect(rehearsalPay).toHaveCSS("font-weight","800");
      expect(await rehearsalPay.evaluate(el=>{
        const range=document.createRange();
        range.selectNodeContents(el);
        return range.getClientRects().length===1&&el.scrollWidth<=el.clientWidth;
      })).toBe(true);
    }
    await click(buyer,"Pay $32.00");
    await buyer.getByRole("button",{name:/Confirm test payment/}).click();
    await expect.poll(()=>buyer.getByTestId("pickup-code").textContent()).toMatch(/^\d{4}$/);
    await expect(buyer.getByTestId("pickup-code").locator("span")).toHaveCount(4);
    await expect(buyer.getByTestId("pickup-code").locator("span").first()).toHaveCSS("background-color","rgb(245, 245, 247)");
    const code=(await buyer.getByTestId("pickup-code").textContent())!;
    await expect(buyer.getByTestId("customer-pass")).toContainText("Paid");
    await expect(buyer.getByTestId("customer-pass")).not.toContainText("$32 each");
    await expect(buyer.getByTestId("customer-pass")).not.toContainText(/\d+ left/);
    await expect(buyer.getByRole("link",{name:"Directions"})).toBeVisible();
    await expect(buyer.getByRole("link",{name:"Call restaurant"})).toHaveAttribute("href",/^tel:/);
    await expect(buyer.getByRole("link",{name:"Text HelloDrop"})).toHaveAttribute("href",/^sms:/);
    await expect(buyer.getByAltText("Pickup QR code")).toHaveAttribute("width","240");
    await shot("04-local-pass");
    await buyer.getByLabel("Close checkout").click();
    await expect(slide.getByRole("button",{name:"View my pass"})).toBeVisible();
    await expect(timer).toBeVisible();await shot("02-local-after");
    await checkPhoneLayouts(buyer);
    await staff.goto(origin+"/pickup");await sign(staff,1);
    await expect(staff.getByText("Enter the 4-digit code")).toBeVisible();
    await staff.getByLabel("Simulate pickup now (staging only)").check();
    for(const digit of code)await click(staff,digit);
    await expect(staff.getByRole("button",{name:"Hand over"})).toBeVisible();
    // Invalid/expired lookup selection never becomes a handover or login error.
    await staff.route("**/api/simulation",async route=>{
      const data=route.request().postDataJSON();
      if(data.action==="redeem")await route.continue({postData:JSON.stringify({...data,selection:"expired"})});
      else await route.continue();
    });
    await click(staff,"Hand over");
    await expect(staff.getByText("Order lookup expired or invalid. Look up the order again before handing over.")).toBeVisible();
    await staff.unroute("**/api/simulation");
    for(const digit of code)await click(staff,digit);
    await expect(staff.getByRole("button",{name:"Hand over"})).toBeVisible();
    await click(staff,"Hand over");
    await expect(staff.getByText(/^Pickup confirmed/)).toBeVisible();
    for(const digit of code)await click(staff,digit);
    await expect(staff.getByText(/^Already picked up/)).toBeVisible();
    await click(buyer,"View my pass");
    await expect(buyer.getByTestId("customer-pass")).toContainText("Picked up",{timeout:12000});
    await expect(buyer.getByTestId("pickup-code")).toHaveCount(0);
    await click(buyer,"Reset my test order");
    await expect(buyer.getByText("Previous test passes")).toBeVisible();
    await buyer.getByText("Previous test passes").click();
    await expect(buyer.getByTestId("customer-pass")).toContainText("Picked up");
    await buyer.getByText("Previous test passes").click();
    await buyer.getByLabel("Mobile number").fill("202-555-0101");
    await click(buyer,"Pay $32.00");
    await buyer.getByRole("button",{name:/Confirm test payment/}).click();
    const next=(await buyer.getByTestId("pickup-code").textContent())!;
    expect(next).not.toBe(code);
    await click(staff,"Phone");
    await staff.getByLabel("Customer phone").fill("202-555-0101");
    await click(staff,"Find order");
    await expect(staff.getByRole("button",{name:"Hand over"})).toBeVisible();
    await expect(staff.getByText("Pickup code: "+next)).toBeVisible();
    await click(staff,"Cancel");
    await click(staff,"Scan");
    const png=await buyer.getByAltText("Pickup QR code").getAttribute("src");
    expect(png?.startsWith("data:image/png")).toBeTruthy();
    await staff.evaluate(async url=>{
      const img=new Image();img.src=url;await img.decode();
      const canvas=document.createElement("canvas");canvas.width=640;canvas.height=480;
      const ctx=canvas.getContext("2d")!;
      ctx.fillStyle="#eeeeee";ctx.fillRect(0,0,640,480);
      ctx.drawImage(img,165,90,310,310);
      const redraw=setInterval(()=>ctx.drawImage(img,165,90,310,310),80);setTimeout(()=>clearInterval(redraw),15000);
      Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value:async()=>canvas.captureStream(20)});
    },png!);
    await click(staff,"Scan QR code");
    await expect(staff.getByRole("button",{name:"Hand over"})).toBeVisible({timeout:12000});
    await expect(staff.getByText("Pickup code: "+next)).toBeVisible();
    await click(staff,"Hand over");
    await expect(staff.getByText(/^Pickup confirmed/)).toBeVisible();
    expect((await buyer.request.post(origin+"/api/simulation",{headers:{Origin:origin},data:{action:"check",method:"code",code}})).status()).toBe(403);
    // Rehearsal does not turn another restaurant's unavailable Drop into a claim.
    await buyer.goto(origin+"/frisco/casa-lumbre/taco");
    const nonTray=buyer.locator('[data-active="true"]');
    await expect(nonTray.getByRole("button",{name:"Back soon"})).toBeDisabled();
    await nonTray.getByTestId("p1a-quiet").click();
    const nonTrayDetails=buyer.getByTestId("p1b-details-content");
    await expect(nonTrayDetails.getByRole("button",{name:"Back soon"})).toBeDisabled();
    await expect(nonTrayDetails.getByRole("timer")).toHaveCount(0);
    await expect(nonTrayDetails.getByTestId("p1b-allergens")).toBeVisible();
  }finally{
    await buyer.close();await staff.close();
    server.kill("SIGTERM");await once(server,"exit").catch(()=>{});
  }
});
