// Local only. Generate statements from checkout, QR redemption and refund events.
import {createServer} from "node:http";
import {randomBytes} from "node:crypto";
import {readFileSync,writeFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {creatorFixture} from "../tests/fixtures/creator";
import {processRefund} from "../lib/commerce/cashier";
import {finance,reconcileRun,type Simulator,type Receipt} from "../lib/commerce/settlement";
import {adminView,statement} from "../lib/commerce/settlement-view";

async function preview(){
  const db=new PGlite();
  const q=<T=Record<string,unknown>>(sql:string,p:unknown[]=[])=>db.query<T>(sql,p);
  const f=creatorFixture(q,sql=>db.exec(sql));
  await f.init();
  await db.exec("begin;"+readFileSync("db/candidates/006_settlement.sql","utf8")+"commit;");
  const desk=finance(q,f.admin);
  await q("update hd_inventory.creator_settings set enabled=true");
  const p=await f.partner("localchef");
  const receipts=new Map<string,Receipt>();
  const bank:Simulator={
    lookup:async key=>receipts.get(key)??null,
    create:async request=>{
      const result:Receipt={...request,ref:"tr_demo_"+request.key.slice(0,8),status:"completed"};
      receipts.set(request.key,result);return result;
    }
  };
  const ledger=new Map<string,{payment:string;amount:number;currency:string;fee:number;refunded:number;refund:string|null}[]>();
  const reconcile=(id:string)=>reconcileRun(q,id,async()=>ledger.get(id)!);
  async function example(n:number,refunded:number,creators:number){
    const r=await f.run(10,f.seller,2500,(id,v)=>q("select hd_inventory.review_margin($1,$2,$3,103,0)",[f.admin,id,v]));
    await q("select hd_inventory.publish_creator_rates($1,$2,103)",[f.admin,r.id]);
    await f.pilot.tag(p,r.id);
    const codes:string[]=[];
    ledger.set(r.id,[]);
    for(let i=0;i<n;i++){
      const b=await f.verified();
      if(i<creators)await f.click(b,p,r);
      const c=await f.hold(b,r);
      codes.push((await f.pay(c)).code);
      ledger.get(r.id)!.push({payment:"pi_"+c.id.replaceAll("-",""),amount:2500,currency:"usd",fee:103,refunded:0,refund:null});
    }
    await f.window(r.id);
    await q("select hd_inventory.finalize_count($1)",[r.id]);
    for(let i=0;i<n;i++)await f.desk.submit(r.id,codes[i],i<n-refunded?{action:"redeem"}:{action:"failure",reason:"wrong_item"});
    while(await processRefund(q,{lookup:async()=>null,create:async(data,key)=>{
      const row=ledger.get(r.id)!.find(x=>x.payment===data.payment_intent)!;
      row.refund="re_"+key.replaceAll("-","");row.refunded=data.amount;
      return {...data,status:"succeeded",id:row.refund};
    }})){}
    await f.window(r.id,50);await reconcile(r.id);
    return r.id;
  }
  const first=await example(10,2,2);
  await desk.settle(first,bank);
  const second=await example(3,0,1);
  await desk.settle(second,{...bank,create:async request=>({...request,status:"failed",ref:""})});
  const third=await example(1,1,0);
  await desk.settle(third,bank);
  const reports=await desk.list();
  if(process.argv.includes("--export")){
    writeFileSync("../HelloDrop-322-restaurant.html",statement(reports.find(r=>r.run_id===first)!));
    writeFileSync("../HelloDrop-322-admin.html",adminView(reports));
    return db.close();
  }
  const token=randomBytes(32).toString("hex"),host="127.0.0.1:43222";
  createServer(async(req,res)=>{
    res.setHeader("Cache-Control","no-store");
    res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
    res.setHeader("Content-Type","text/html; charset=utf-8");
    try{
      if(req.headers.host!==host)throw Error();
      if(req.method==="GET"&&req.url==="/")return res.end(adminView(await desk.list(),token));
      const id=req.url?.split("/")[2];
      if(req.method==="GET"&&id&&ledger.has(id)&&req.url==="/statement/"+id)
        return res.end(statement((await desk.list("completed",id))[0]));
      if(req.method!=="POST"||req.url!=="/retry"||req.headers.origin!=="http://"+host)throw Error();
      let body="";
      for await(const data of req){body+=data;if(body.length>512)throw Error()}
      const form=new URLSearchParams(body),run=form.get("run");
      if(form.get("token")!==token||!run||!ledger.has(run))throw Error();
      if(await reconcile(run))await desk.settle(run,bank);
      res.writeHead(303,{Location:"/"});res.end();
    }catch{res.writeHead(400);res.end("Unable to verify the local request.")}
  }).listen(43222,"127.0.0.1",()=>console.log("Synthetic restaurant settlements at http://"+host));
}
preview().catch(e=>{console.error(e.message);process.exitCode=1});
