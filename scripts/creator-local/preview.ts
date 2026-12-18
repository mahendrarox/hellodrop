// Build a self-contained replay from actual synthetic SQL results. No external assets.
import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {creatorFixture} from "../../tests/fixtures/creator";
import {processRefund} from "../../lib/commerce/cashier";
async function main(){
  const db=new PGlite();
  try{
    const q=<T=Record<string,unknown>>(sql:string,params:unknown[]=[])=>db.query<T>(sql,params);
    const f=creatorFixture(q,s=>db.exec(s));await f.init();
    await q("update hd_inventory.creator_settings set enabled=true");
    const creator=await f.partner("priya"),customer=await f.verified();
    const frisco=await f.offer(f.other),prosper=await f.offer(),repeat=await f.offer(f.other);
    await f.pilot.tag(creator,frisco.id);
    const steps=[];
    const capture=async(label:string,heading:string,note:string)=>({label,heading,note,report:await f.pilot.report(creator)});
    await f.click(customer,creator,frisco);
    const first=await f.hold(customer,prosper,2),key=await f.pay(first);
    steps.push(await capture("Order","First order in Prosper","A customer followed your Frisco link and ordered two trays in Prosper. Both cities are in your approved DFW area. The order earns one commission."));
    await f.window(prosper.id);await f.desk.submit(prosper.id,key.code,{action:"redeem"});
    steps.push(await capture("Pickup","Two trays collected","The restaurant scanned the pass. Your commission stays pending until the payment and pickup records are matched."));
    await f.review(first.id);
    steps.push(await capture("Review","Ready for payout","The pickup and payment match. Your first-time customer commission is ready for the weekly payout."));
    await q("select hd_inventory.record_creator_payment($1,$2,date_trunc('week',now() at time zone 'America/Chicago')::date,150,'demo-transfer')",[f.admin,creator.id]);
    await f.click(customer,creator,frisco);
    const next=await f.hold(customer,repeat);await f.pay(next);
    steps.push(await capture("Repeat","A returning customer","The first payout was recorded. A fresh click brought this customer back for a different run in Frisco. This order earns the returning rate after pickup and review."));
    const incident=(await q<{id:string}>("select hd_inventory.support_action($1,$2,'open',null,'wrong_item') id",[f.admin,first.id])).rows[0].id;
    await q("select hd_inventory.support_action($1,$2,'restaurant_failure',$3)",[f.admin,first.id,incident]);
    await processRefund(q,{lookup:async()=>null,create:async data=>({...data,id:"re_demo",status:"succeeded"})});
    steps.push(await capture("Refund","First order refunded","The original payout stays on your statement. A separate adjustment will reduce a future payout. The second order is still pending."));
    const source=readFileSync("scripts/creator-local/report.html","utf8");
    const photo=readFileSync("public/p1a-fixtures/biryani.webp").toString("base64");
    mkdirSync("test-reports",{recursive:true});
    writeFileSync("test-reports/HelloDrop-324-creator.html",source.replace("PHOTO_DATA",photo).replace("REPORT_DATA",JSON.stringify(steps).replaceAll("<","\\u003c")));
  }finally{await db.close()}
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
