import {test,expect} from "@playwright/test";
import {build} from "esbuild";
import {PGlite} from "@electric-sql/pglite";
import {randomUUID} from "node:crypto";
import {differentOffer} from "../approved-offer-fixture";
import {migration} from "../connected-fixture";
import {publicationRequest} from "../../lib/drops/publication";

test("[#493 RD-01] [#485 RD-01] [#485 RD-02] D-7 R-1 S-3 X-8 T-33 T-73 T-74 exact preview on two phone sessions, publish and stop",async({browser})=>{
 test.setTimeout(120000);
 const db=new PGlite();
 const bundle=await build({stdin:{loader:"tsx",resolveDir:process.cwd(),contents:`
  import {createRoot} from "react-dom/client";
  import {DraftList} from "./app/studio/drops/setup/use-draft";
  import {Setup} from "./app/studio/drops/setup/setup";
  import {PublicationMode} from "./app/studio/drops/publication-mode";
  import {PublicationBoard} from "./app/studio/drops/publication-board";
  const role=location.pathname==="/review"?"restaurant":"studio";
  createRoot(document.getElementById("app")).render(<PublicationMode enabled>
    {role==="restaurant"?<PublicationBoard role={role}/>:location.pathname.endsWith("/setup")?
      <Setup hosted publishing={false}/>:<DraftList archive/>}
  </PublicationMode>);
 `},write:false,outdir:"out",jsx:"automatic",bundle:true,define:{"process.env.NODE_ENV":'"production"'}});
 const code=(ext:string)=>bundle.outputFiles.find(f=>f.path.endsWith(ext))!.text;
 const origin="http://127.0.0.1:41485";
 const mobile={viewport:{width:390,height:844},hasTouch:true,isMobile:true};
 const founder=await browser.newPage(mobile),owner=await browser.newPage(mobile);
 let failNext=false;
 try{
  const {id,draft,store}=await differentOffer(db,"2099-02-20",true);
  await db.exec("BEGIN;"+migration("010_archive.up")+migration("011_catalog.up")+"\nCOMMIT;");
  for(const page of [founder,owner]){
   const role=page===owner?"restaurant":"studio",actor=randomUUID();
   await page.route("**/*",async route=>{
    const url=new URL(route.request().url()),path=url.pathname;
    if(url.origin!==origin)return route.abort();
    if(path==="/api/publish-drop"){
      if(failNext&&route.request().method()==="POST"){failNext=false;return route.fulfill({status:503});}
      const body=route.request().postData()??undefined;
      const req=new Request(url,{method:route.request().method(),body,headers:{"content-length":String(body?.length??0)}});
      const result=await publicationRequest(db,req,{role,actor});
      return route.fulfill({body:Buffer.from(await result.arrayBuffer()),status:result.status,contentType:result.headers.get("content-type")??"application/json"});
    }
    if(path==="/api/studio-drafts"){
      if(url.searchParams.has("media"))return route.fulfill({path:"public/feed-preview/taco.webp"});
      if(route.request().method()==="POST")return route.fulfill({json:await store.save(route.request().postDataJSON())});
      const key=url.searchParams.get("id");
      return route.fulfill({json:key?await store.read(key):await store.list()});
    }
    if(path==="/app.js")return route.fulfill({body:code(".js"),contentType:"text/javascript"});
    return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width"><style>'+code(".css")+'</style><div id="app"></div><script src="/app.js"></script>'});
   });
  }
  await founder.goto(origin);
  await founder.locator("summary").tap();
  await expect(founder.getByText(/8.25% tax/)).toBeVisible();
  await expect(founder.getByText(/Closes Feb 20, 2099, 3:30 PM CST/)).toBeVisible();
  // Blank cutoff still has an enforceable deadline, 60 + 15 minutes before 18:30.
  await db.exec("RESET ROLE; SET ROLE hd_studio_app");
  await store.save({id,revision:3,draft:{...draft,cutoff:"",prep:"60"}});
  await db.exec("RESET ROLE");
  await founder.getByText("Refresh",{exact:true}).tap();
  await founder.getByText("Preview saved version 4").tap();
  await expect(founder.getByText(/Closes Feb 20, 2099, 5:15 PM CST/)).toBeVisible();
  await founder.getByText("Send for restaurant approval").tap();
  await expect(founder.getByRole("status")).toHaveText("In review");
  await owner.goto(origin+"/review");
  await owner.locator("summary").tap();
  await expect(owner.getByRole("heading",{name:"Garden Taco Box"})).toBeVisible();
  await expect(owner.getByText("Publish this Drop")).toHaveCount(0);
  await expect(owner.getByText(/Closes Feb 20, 2099, 5:15 PM CST/)).toBeVisible();
  await expect(owner.getByText(/customer pay/i)).toHaveCount(0);
  await expect(founder.getByText(/New customer pay/)).toBeVisible();
  await owner.getByText("Approve this version").tap();
  await expect(owner.getByRole("status")).toHaveText("Approved");
  await founder.getByText("Refresh",{exact:true}).tap();
  await founder.getByText("Publish this Drop").tap();
  await expect(founder.getByRole("link",{name:"Open customer page"})).toHaveAttribute("href",
    "https://staging-site.hellodrop.ai/frisco/studio/drop-"+id+"-4");
  await expect(founder.getByRole("status")).toContainText("13 boxes left");
  expect(await founder.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const drafts=founder.getByRole("region",{name:"Local drafts"});
  await expect(drafts.getByText(/Published · Locked/)).toBeVisible();
  await expect(drafts.locator('a[href*="?draft='+id+'"]')).toHaveCount(0);
  await expect(drafts.getByText("Make a copy")).toHaveAttribute("href","/studio/drops/setup?copy="+id);
  let confirmStop=false;
  const prompts:string[]=[];
  founder.on("dialog",async dialog=>{
    prompts.push(dialog.message());
    if(confirmStop)await dialog.accept();else await dialog.dismiss();
  });
  await founder.getByText("Stop sales").tap();
  await expect.poll(()=>prompts.length).toBe(1);
  expect(prompts[0]).toMatch(/Are you sure.*Garden Taco Box.*version 4/);
  await expect(founder.getByRole("status")).toContainText("13 boxes left");
  confirmStop=true;
  failNext=true;
  await founder.getByText("Stop sales").tap();
  await expect(founder.getByRole("alert")).toContainText("Couldn’t confirm");
  await founder.getByText("Refresh",{exact:true}).tap();
  await founder.getByText("Stop sales").tap();
  await expect(founder.getByRole("status")).toContainText("Stopped");
  await founder.goto(origin+"/studio/drops/setup?draft="+id);
  await expect(founder.getByRole("alert")).toContainText("locked");
  await expect(founder.getByLabel("Drop name")).toHaveCount(0);
  await founder.getByText("Make a copy").tap();
  const name=founder.getByLabel("Drop name");
  await expect(name).toHaveValue(draft.name);
  await name.fill("Garden Taco Copy");
  await expect(founder.getByRole("status")).toContainText("Saved in staging · v1");
  const copy=new URL(founder.url()).searchParams.get("draft")!;
  expect(copy).toBeTruthy();
  expect(copy).not.toBe(id);
  expect((await store.read(id))!.revision).toBe(4);
  expect((await db.query("SELECT status FROM hd_studio.publication_list() WHERE id=$1",[copy])).rows).toEqual([{status:"Draft"}]);
 }finally{await founder.close();await owner.close();await db.close();}
});
