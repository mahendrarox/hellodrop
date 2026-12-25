import {test,expect} from "@playwright/test";
import {spawn} from "node:child_process";
import {createServer} from "node:net";
import {once} from "node:events";
import {createHmac,randomBytes} from "node:crypto";
import {PNG} from "pngjs";
import jsQR from "jsqr";

test("[#395 RD-03] [#393 RD-01] [#393 RD-02] [#393 RD-03] C-6 C-11 X-1 X-8 T-26 T-33 T-42 two devices from Claim to confirmed pickup",async({page,browser})=>{
  test.setTimeout(100000);
  const probe=createServer().listen(0,"127.0.0.1");
  await once(probe,"listening");
  const address=probe.address();
  if(!address||typeof address==="string")throw Error();
  await new Promise<void>(resolve=>probe.close(()=>resolve()));
  const origin="http://127.0.0.1:"+address.port;
  const key=randomBytes(32).toString("hex");
  const ticket=createHmac("sha256",key).update("pickup:saffron-table").digest("hex");
  const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(address.port)],{
    stdio:"inherit",env:{PATH:process.env.PATH,NODE_ENV:"production",NEXT_TELEMETRY_DISABLED:"1",
      HELLODROP_STAGING:"1",HELLODROP_ENV:"staging",LIVE_PAYMENTS:"off",HELLODROP_ALLOW_SMS:"false",HD_LOOPBACK_TEST:"1",HELLODROP_LOCAL_REHEARSAL:"1",
      HD_REHEARSAL_KEY:key,NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1",HELLODROP_PRODUCTION_SUPABASE_REF:"productionref"}
  });
  const ipad=await browser.newPage({viewport:{width:820,height:1180},hasTouch:true});
  try{
    await expect.poll(()=>fetch(origin+"/api/version").then(r=>r.status).catch(()=>0),{timeout:40000}).toBe(200);
    await page.goto(origin+"/prosper");
    const active=page.locator("[data-active=true][data-testid=p1a-slide]");
    await expect(active.getByTestId("p1a-fact")).toHaveText("9 left",{timeout:15000});
    await active.getByTestId("p1a-action").click();
    const sheet=page.getByRole("dialog");
    await expect(sheet).toContainText("Simulated payment");
    await sheet.getByRole("button",{name:"Add one"}).click();
    await sheet.getByRole("button",{name:"Pay $64.00"}).click();
    await expect(sheet.getByRole("img",{name:"Pickup QR code"})).toHaveCount(0);
    await ipad.goto(origin+"/prosper");
    await expect(ipad.locator("[data-active=true] [data-testid=p1a-fact]")).toHaveText("7 left");
    await sheet.getByRole("button",{name:/Confirm test payment/}).click();
    const qr=sheet.getByRole("img",{name:"Pickup QR code"});
    await expect(qr).toBeVisible();
    const png=PNG.sync.read(Buffer.from((await qr.getAttribute("src"))!.split(",")[1],"base64"));
    const scanned=jsQR(new Uint8ClampedArray(png.data),png.width,png.height)!.data;
    expect(scanned).toMatch(/^HD1:[A-F0-9]{12}$/);
    const code=scanned.slice(4);
    await page.reload();
    await active.getByRole("button",{name:"View pass"}).click();
    await expect(sheet).toContainText(code);
    await ipad.goto(origin+"/pickup");
    await expect(ipad.getByText(/Open the private staff link/)).toBeVisible();
    await ipad.goto(origin+"/pickup?enter=1#"+ticket);
    await expect(ipad.getByRole("button",{name:"Scan QR code"})).toBeVisible();
    await expect(ipad).toHaveURL(origin+"/pickup");
    // Send the actual buyer PNG through the scanner as a synthetic camera.
    await ipad.evaluate(async src=>{
      const image=new Image();
      image.src=src;
      await image.decode();
      const canvas=document.createElement("canvas");
      canvas.width=canvas.height=480;
      const ctx=canvas.getContext("2d")!;
      Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value:async()=>{
        const stream=canvas.captureStream(10);
        const timer=window.setInterval(()=>{
          if(stream.active)ctx.drawImage(image,0,0);
          else clearInterval(timer);
        },100);
        return stream;
      }});
    },(await qr.getAttribute("src"))!);
    await ipad.getByRole("button",{name:"Scan QR code"}).click();
    await expect(ipad.getByText("2 × Biryani Family Tray")).toBeVisible({timeout:15000});
    await ipad.getByRole("button",{name:"Confirm pickup"}).click();
    await expect(ipad.getByText(/Pickup confirmed/)).toBeVisible();
    await expect(sheet.getByText(/Picked up/)).toBeVisible({timeout:12000});
    await expect(qr).toHaveCount(0);
    await ipad.getByLabel("Pass code").fill(code);
    await ipad.getByRole("button",{name:"Check pass"}).click();
    await expect(ipad.getByText(/Already picked up/)).toBeVisible();
    // A fresh session may start another order. The first pass must stay
    // redeemed, retain no QR, and never select the second order for pickup.
    await page.reload();
    await active.getByRole("button",{name:"View pass"}).click();
    await expect(sheet.getByText(/Picked up/)).toBeVisible();
    await expect(qr).toHaveCount(0);
    await sheet.getByRole("button",{name:"Claim again"}).click();
    await sheet.getByRole("button",{name:"Pay $32.00"}).click();
    await sheet.getByRole("button",{name:/Confirm test payment/}).click();
    await expect(qr).toBeVisible();
    const repeat=(await sheet.getByText(/^Pass code /).innerText()).split(" ").at(-1)!;
    expect(repeat).not.toBe(code);
    await page.reload();
    await active.getByRole("button",{name:"View pass"}).click();
    await expect(sheet).toContainText(repeat);
    await expect(sheet).toContainText("6 left");
    await ipad.getByLabel("Pass code").fill(code);
    await ipad.getByRole("button",{name:"Check pass"}).click();
    await expect(ipad.getByText(/Already picked up/)).toBeVisible();
    await ipad.getByLabel("Pass code").fill(repeat);
    await ipad.getByRole("button",{name:"Check pass"}).click();
    await expect(ipad.getByText("1 × Biryani Family Tray")).toBeVisible();
    await ipad.getByRole("button",{name:"Confirm pickup"}).click();
    await expect(sheet.getByText(/Picked up/)).toBeVisible({timeout:12000});
    const second=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    try {
      await second.goto(origin+"/prosper");
      await second.getByRole("button",{name:"Claim for $32"}).click();
      const secondSheet=second.getByRole("dialog");
      await secondSheet.getByLabel("Mobile number").fill("202-555-0101");
      await secondSheet.getByRole("button",{name:"Pay $32.00"}).click();
      await secondSheet.getByRole("button",{name:/Confirm test payment/}).click();
      const secondPass=secondSheet.getByText(/^Pass code /);
      await expect(secondPass).toBeVisible();
      const nextCode=(await secondPass.innerText()).split(" ").at(-1)!;
      expect(nextCode).toMatch(/^[A-F0-9]{12}$/);
      expect(nextCode).not.toBe(code);
      await expect(secondSheet).toContainText("5 left");
      await ipad.getByLabel("Pass code").fill(code);
      await ipad.getByRole("button",{name:"Check pass"}).click();
      await expect(ipad.getByText(/Already picked up/)).toBeVisible();
      await ipad.getByLabel("Pass code").fill(nextCode);
      await ipad.getByRole("button",{name:"Check pass"}).click();
      await expect(ipad.getByText("1 × Biryani Family Tray")).toBeVisible();
      await ipad.getByRole("button",{name:"Confirm pickup"}).click();
      await expect(secondSheet.getByText(/Picked up/)).toBeVisible({timeout:12000});
      await expect(sheet.getByText(/Picked up/)).toBeVisible();
    } finally {
      await second.close();
    }
  }finally{
    server.kill();
    await ipad.close();
  }
});
