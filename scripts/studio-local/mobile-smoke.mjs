// [#296 RD-03] N-5. Run after npm run build. Real local Next server only.
// Isolate both device profiles and never send test requests to a remote host.
import {spawn} from "node:child_process";
import {request} from "node:http";
import {mkdirSync} from "node:fs";
import assert from "node:assert/strict";
import {chromium,webkit,devices} from "@playwright/test";
const host="hellodrop-staging-test-dealspros-projects.vercel.app";
const origin="https://"+host,port=3099;
const server=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p",String(port)],{
  stdio:["ignore","pipe","inherit"],env:{
    PATH:process.env.PATH,HOME:process.env.HOME,NEXT_TELEMETRY_DISABLED:"1",
    HELLODROP_ENV:"staging",LIVE_PAYMENTS:"off",CLAIMS_PAUSED:"on",HELLODROP_ALLOW_SMS:"false",
    NEXT_PUBLIC_SUPABASE_URL:"https://stagingprojectref.supabase.co",HELLODROP_PRODUCTION_SUPABASE_REF:"productionprojref",
    STRIPE_SECRET_KEY:"sk_test_e2e_placeholder",VERCEL_ENV:"preview",VERCEL_GIT_COMMIT_REF:"review/v9-commerce-through-322",
    HELLODROP_MOBILE_REVIEW:"rehearsal-v1",VERCEL_URL:host}});
async function local(route){
  const r=route.request(),u=new URL(r.url());
  if(u.protocol==="blob:"&&u.origin===origin)return route.continue();
  if(u.origin!==origin)return route.abort();
  const body=r.postDataBuffer();
  const res=await new Promise((resolve,reject)=>{
    const h={...r.headers(),host,"accept-encoding":"identity"};
    if(body)h["content-length"]=String(body.length);
    request({hostname:"127.0.0.1",port,path:u.pathname+u.search,method:r.method(),headers:h},resolve)
      .on("error",reject).end(body);
  });
  const parts=[];
  for await(const part of res)parts.push(part);
  const headers={...res.headers};delete headers["transfer-encoding"];
  await route.fulfill({status:res.statusCode,headers,body:Buffer.concat(parts)});
}
const tap=(p,name)=>p.getByRole("button",{name,exact:true}).tap();
const see=(p,text)=>p.getByText(text,{exact:true}).first().waitFor();
async function shot(p,stage){
  const info=await p.evaluate(()=>({width:innerWidth,sw:document.documentElement.scrollWidth,
    bad:[...document.querySelectorAll(".run-plan button")].filter(b=>b.offsetHeight<44||b.getBoundingClientRect().right>innerWidth+1).map(b=>b.textContent)}));
  assert.ok(info.sw<=info.width,JSON.stringify(info));assert.deepEqual(info.bad,[]);
  await p.screenshot({path:"test-reports/mobile-"+stage+".png",fullPage:true,scale:"css"});
}
let browser;
try{
  mkdirSync("test-reports",{recursive:true});
  await new Promise((resolve,reject)=>{
    const t=setTimeout(()=>reject(Error("No local server")),18000);
    server.stdout.on("data",chunk=>{if(String(chunk).includes("startup guards passed")){clearTimeout(t);resolve()}});
    server.once("exit",()=>{clearTimeout(t);reject(Error("Startup failed"))});
  });
  const wk=process.argv.includes("--webkit");
  browser=wk?await webkit.launch({executablePath:webkit.executablePath()}):await chromium.launch({executablePath:process.env.CASHIER_CHROMIUM||undefined,args:["--disable-dev-shm-usage"]});
  for(const [name,device] of [["iphone","iPhone 14"],["ipad","iPad Pro 11"]]){
    const d=devices[device],p=await browser.newPage({...d,timezoneId:"America/Chicago",locale:"en-US"});
    p.setDefaultTimeout(10000);
    p.on("pageerror",e=>console.error(e.message.slice(0,120)));
    await p.route("**/*",local);
    const r=await p.goto(origin+"/studio/mobile");assert.equal(r.status(),200);
    await tap(p,"New Drop");
    await p.getByLabel("milk",{exact:true}).tap();
    await shot(p,name+"-new");
    const size=d.screen??d.viewport;
    await p.setViewportSize({width:size.height,height:size.width});
    await shot(p,name+"-wide");
    await p.setViewportSize(d.viewport);
    await tap(p,"Save draft");await see(p,"Awaiting restaurant");
    await p.reload();await see(p,"Awaiting restaurant");
    await tap(p,"Simulate restaurant confirmation");await see(p,"Awaiting founder");
    await shot(p,name+"-review");
    await tap(p,"Approve test schedule");await see(p,"Scheduled");
    await tap(p,"Edit run");await p.getByLabel("Price ($)",{exact:true}).fill("29");
    await tap(p,"Save changes");await see(p,"Awaiting restaurant");
    await see(p,"$29.00");
    p.once("dialog",dialog=>dialog.accept());
    await tap(p,"Remove");await see(p,"No runs yet");
    console.log("PASS",device,wk?"WebKit":"Chromium","touch, rotation, draft, approval, price reset and removal");
    await p.close();
  }
}finally{await browser?.close();server.kill()}
