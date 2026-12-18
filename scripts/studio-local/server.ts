// Development-only loopback adapter. This is the only runtime that mounts the
// rehearsal API. It has no network database connection or delivery transport.
import {createServer,type IncomingMessage,type ServerResponse} from "node:http";
import {randomBytes,randomUUID} from "node:crypto";
import {mkdirSync} from "node:fs";
import {openRehearsal} from "./database";
import {planner,PlannerError} from "../../lib/studio/planner";

async function main(){
  if(process.env.VERCEL||process.env.NODE_ENV==="production"||process.env.HELLODROP_ENV==="production"||
     process.env.DEALSPRO_ENV==="production")throw Error("Development only");
  Object.assign(process.env,{HELLODROP_ENV:"staging",LIVE_PAYMENTS:"off",CLAIMS_PAUSED:"on",
    HELLODROP_ALLOW_SMS:"false",STRIPE_SECRET_KEY:"sk_test_rehearsal",HELLODROP_STUDIO_REHEARSAL:"local",
    NEXT_PUBLIC_SUPABASE_URL:"https://stagingprojectref.supabase.co",HELLODROP_PRODUCTION_SUPABASE_REF:"productionprojref",
    NEXT_TELEMETRY_DISABLED:"1"});
  const ephemeral=process.argv.includes("--temporary");
  const dir="test-reports/studio-local-v1";
  if(!ephemeral)mkdirSync(dir,{recursive:true,mode:0o700});
  const {db,q,seller}=await openRehearsal(ephemeral?undefined:dir);
  const secret=()=>randomBytes(24).toString("hex");
  const keys=new Map<string,string>(),cookies=new Map<string,string>();
  for(const gate of ["founder","restaurant"]){
    const session=randomUUID(),principal=randomUUID(),key=secret();
    await q("select hd_inventory.record_verified_gate_session($1,$2,now()+interval '2 hours')",[session,principal]);
    await q("insert into hd_inventory.approval_authorities(principal_id,gate,restaurant_id,expires_at) values($1,$2,$3,now()+interval '2 hours')",
      [principal,gate,gate==="founder"?null:seller]);
    if(gate==="founder")await q("insert into hd_inventory.staff_roles(principal_id,role,expires_at) values($1,'admin',now()+interval '2 hours')",[principal]);
    keys.set(key,session);
  }
  const port=43223,hostname="127.0.0.1",host=hostname+":"+port;
  const next=(await import("next")).default;
  const app=next({dev:true,hostname,port,webpack:true});
  await app.prepare();
  const handle=app.getRequestHandler();
  const api=async(req:IncomingMessage,res:ServerResponse)=>{
    res.setHeader("Cache-Control","no-store");
    res.setHeader("Content-Type","application/json");
    const send=(status:number,out:unknown)=>{res.writeHead(status);res.end(JSON.stringify(out))};
    if(req.method!=="POST"||req.headers.origin!=="http://"+host||req.headers["content-type"]!=="application/json")
      return send(403,{error:"Local request required."});
    let raw="";
    for await(const part of req){raw+=part;if(raw.length>8192)return send(413,{error:"Draft is too large."})}
    const data=JSON.parse(raw);
    const cookie=req.headers.cookie?.split("; ").find(t=>t.startsWith("hd_rehearsal="))?.split("=")[1]??"";
    const session=req.url==="/__studio/login"?keys.get(data.key):cookies.get(cookie);
    if(!session)return send(401,{error:"Enter the local sign-in key."});
    const store=planner(q,session,seller);
    if(req.url==="/__studio/logout"){
      cookies.delete(cookie);
      res.setHeader("Set-Cookie","hd_rehearsal=; HttpOnly; SameSite=Strict; Path=/__studio; Max-Age=0");
      return send(200,{});
    }
    if(req.url==="/__studio/login"){
      cookies.delete(cookie);const token=secret();cookies.set(token,session);
      res.setHeader("Set-Cookie","hd_rehearsal="+token+"; HttpOnly; SameSite=Strict; Path=/__studio; Max-Age=7200");
    }else if(req.url==="/__studio/save")await store.save(data);
    else if(req.url==="/__studio/decide")await store.decide(data);
    else if(req.url!=="/__studio/board")return send(404,{error:"Unknown operation."});
    send(200,await store.board());
  };
  const server=createServer(async(req,res)=>{
    if(req.headers.host!==host){res.writeHead(403);res.end();return}
    if(!req.url?.startsWith("/__studio/"))return handle(req,res);
    try{await api(req,res)}catch(e){
      const msg=e instanceof Error?e.message:"";
      const safe=e instanceof PlannerError||/^(Opening must|Negative contribution|Costs changed|Restaurant is unavailable|Refresh the run|Sign in again|Request already used)/.test(msg);
      res.writeHead(409,{"Content-Type":"application/json"});
      res.end(JSON.stringify({error:safe?msg:"Unable to verify this action. Refresh and review the current run."}));
    }
  });
  server.on("upgrade",app.getUpgradeHandler());
  server.listen(port,hostname,()=>{
    console.log("Studio rehearsal http://"+host+"/studio/drops");
    const [founder,restaurant]=keys.keys();
    console.log("Local founder key "+founder+"\nLocal restaurant key "+restaurant);
  });
  for(const signal of ["SIGTERM","SIGINT"])process.once(signal,async()=>{
    server.close();await db.close();await app.close();process.exit(0);
  });
}
main().catch(error=>{console.error(error.message);process.exitCode=1});
