import {test,expect} from "@playwright/test";
import {build} from "esbuild";

test("[#571 RD-01] [#571 RD-02] [#571 RD-03] D-14 FL-2 T-104 shared More info on phones",async({browser})=>{
  test.setTimeout(90000);
  const bundle=await build({stdin:{loader:"tsx",resolveDir:process.cwd(),contents:`
    import {createRoot} from "react-dom/client";
    import {MoreInfoBody} from "./app/p1a-preview/more-info";
    import "./app/p1a-preview/face.css";
    const root=createRoot(document.getElementById("root"));
    window.show=({story,feeds,taxAdded,preview})=>root.render(<article className="direct-more-info">
      <MoreInfoBody run={{name:"Tray",story,price_cents:7700,packFeeds:feeds,taxAdded,
        format:preview?"pickup":"dine_in",description:"One tray",includes:["Goat fry biryani, full tray","Raita"],allergens:["milk"]}}
        preview={preview} restaurant={{name:"Test Kitchen",address:"1 Sample Way"}} area="Frisco" pickup="Saturday" stock="13 left"/>
      <footer className="more-info-footer"><button>Claim for $77</button></footer>
    </article>);
  `},bundle:true,write:false,outdir:"out",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}});
  const code=(ext:string)=>bundle.outputFiles.find(f=>f.path.endsWith(ext))!.text;
  const page=await browser.newPage();
  try{
    await page.setContent('<div id="root"></div>');
    await page.addStyleTag({content:code(".css")});
    await page.addScriptTag({content:code(".js")});
    for(const width of [320,390,430]){
      await page.setViewportSize({width,height:640});
      for(const feeds of [1,2,6]){
        const story=feeds===1?"":feeds===2?"పులావ్\nबिरयानी <a>🍛</a>":"a".repeat(300);
        await page.evaluate(data=>(window as unknown as {show:(d:typeof data)=>void}).show(data),
          {story,feeds,taxAdded:feeds===6,preview:feeds===2});
        await expect(page.locator(".more-info-facts strong").first()).toHaveText(String(feeds));
        await expect(page.locator(".dish-story")).toHaveCount(story?1:0);
        if(story)expect(await page.locator(".dish-story p").textContent()).toBe(story);
        await expect(page.locator(".dish-story a")).toHaveCount(0);
        await expect(page.getByTestId("p1b-includes").locator("li")).toHaveText(["Goat fry biryani, full tray","Raita"]);
        await expect(page.getByTestId("p1b-allergens")).toHaveText("milk");
        const price=page.getByTestId("per-person");
        if(feeds===1)await expect(price).toHaveCount(0);
        else await expect(price).toHaveText(feeds===6?"~$13per personbefore tax":"~$39per person");
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
        await expect(page.getByRole("button",{name:"Claim for $77"})).toBeInViewport();
      }
    }
  }finally{await page.close();}
});


test("[#571 RD-01] D-14 T-104 restaurant saved-version preview shows Story before approval",async({browser})=>{
  const bundle=await build({stdin:{loader:"tsx",resolveDir:process.cwd(),contents:`
    import {createRoot} from "react-dom/client";
    import {PublicationBoard} from "./app/studio/drops/publication-board";
    createRoot(document.getElementById("root")).render(<PublicationBoard role="restaurant"/>);
  `},bundle:true,write:false,outdir:"out",jsx:"automatic",loader:{".css":"empty"},define:{"process.env.NODE_ENV":'"production"'}});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  try{
    const story="Made for sharing.\nFreshly prepared <b>today</b>.";
    await page.setContent('<div id="root"></div>');
    await page.evaluate(({story})=>{
      window.fetch=async()=>new Response(JSON.stringify([{id:"example",version:3,status:"In review",remaining:null,terms:{restaurant:"Test Kitchen",city:"Frisco",name:"Tray",story,contents:"Rice",contains:[],feeds:"4",opens:"2099-02-20T10:00",cutoff:"2099-02-20T15:00",date:"2099-02-20",start:"18:00",end:"20:00",poster:"",video:""}}]),{status:200});
    },{story});
    await page.addScriptTag({content:bundle.outputFiles.find(f=>f.path.endsWith(".js"))!.text});
    await page.getByText("Preview saved version 3").click();
    const shown=page.getByText("The story ·",{exact:false});
    await expect(shown).toBeVisible();
    expect(await shown.textContent()).toBe("The story · "+story);
    await expect(shown.locator("b")).toHaveCount(0);
    await expect(page.getByRole("button",{name:"Approve this version"})).toBeVisible();
  }finally{await page.close();}
});
