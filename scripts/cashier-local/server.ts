// Loopback-only demo. No application database or real provider can be configured.
import {createServer} from "node:http";
import {randomBytes} from "node:crypto";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {fixture,origin} from "../../tests/fixtures/cashier";
import {processRefund,type Action} from "../../lib/commerce/cashier";
import {passQr} from "../../lib/commerce/private-pass";
async function main(){
  const db=new PGlite();
  const q=<T=Record<string,unknown>>(sql:string,p:unknown[]=[])=>db.query<T>(sql,p);
  const f=fixture(q,s=>db.exec(s));
  await f.init();
  const run=await f.run(),keys=[];
  for(const n of [2,1,1,3])keys.push(await f.pay(await f.hold(run,n)));
  await f.window(run.id);
  const sample=Buffer.from((await passQr(origin,keys[0].token)).split(",")[1],"base64");
  const secret=randomBytes(18).toString("hex");
  let cookie="desk="+randomBytes(32).toString("hex");
  const reader=readFileSync("node_modules/html5-qrcode/html5-qrcode.min.js");
  const server=createServer(async(req,res)=>{
    res.setHeader("Cache-Control","no-store");
    res.setHeader("Referrer-Policy","no-referrer");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Content-Security-Policy","default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const send=(status:number,data:string|Buffer,type="text/plain; charset=utf-8")=>{
      res.writeHead(status,{"Content-Type":type});res.end(data);
    };
    const json=(data:unknown)=>send(200,JSON.stringify(data),"application/json");
    try{
      if(req.headers.host!=="127.0.0.1:43210")return send(403,"Loopback only");
      if(req.method==="GET"&&req.url==="/"){
        return send(200,readFileSync("scripts/cashier-local/index.html"),"text/html; charset=utf-8");
      }
      if(req.method==="GET"&&req.url==="/desk.js")return send(200,readFileSync("scripts/cashier-local/desk.js"),"text/javascript");
      if(req.method==="GET"&&req.url==="/reader.js")return send(200,reader,"text/javascript");
      if(req.method==="GET"&&req.url==="/sample.png"&&req.headers.cookie===cookie)return send(200,sample,"image/png");
      if(req.method!=="POST"||req.headers.origin!=="http://127.0.0.1:43210"||req.headers["content-type"]!=="application/json")
        return send(403,"Local request required");
      let body="";
      for await(const data of req){body+=data;if(body.length>2048)return send(413,"Request too large")}
      const input=JSON.parse(body);
      if(req.url==="/sign-in"&&input.password===secret){
        res.setHeader("Set-Cookie",cookie+"; HttpOnly; SameSite=Strict; Path=/");return json({ok:true});
      }
      if(req.headers.cookie!==cookie)return send(401,"Sign in required");
      if(req.url==="/sign-out"){
        cookie="desk="+randomBytes(32).toString("hex");
        res.setHeader("Set-Cookie","desk=; HttpOnly; SameSite=Strict; Max-Age=0; Path=/");return json({ok:true});
      }
      if(req.url==="/list"){
        const times=(await q("select use_starts_at,use_ends_at from hd_inventory.drop_runs where id=$1",[run.id])).rows[0];
        return json({rows:await f.desk.list(run.id),...times});
      }
      if(req.url!=="/action"||typeof input.credential!=="string")return send(400,"Invalid request");
      const action:Action=input.action;
      if(!action||!["redeem","failure","offline"].includes(action.action))return send(400,"Unknown action");
      const decision=await f.desk.submit(run.id,input.credential,action);
      if(decision.result==="refund_pending"){
        const status=await processRefund(q,{lookup:async()=>null,create:async(data,key)=>({
          ...data,status:"succeeded",id:"re_"+key.replaceAll("-","")})});
        return json({...decision,simulated:status});
      }
      json(decision);
    }catch{send(400,"Could not verify request. Check the pickup list before retrying.")}
  });
  server.listen(43210,"127.0.0.1",()=>console.log("Local cashier http://127.0.0.1:43210\nDemo sign-in key "+secret));
}
main().catch(()=>{console.error("Local cashier startup failed");process.exitCode=1});
