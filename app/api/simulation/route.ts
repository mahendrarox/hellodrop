import {catalogScope,publication} from "../../../lib/pilot/publications";
import {connected,runPin} from "../../../lib/pilot/studio-run";
import {serveMedia} from "../../../lib/drops/serve-media";
import {testLinks} from "../../../lib/pilot/source-links";
import {customerRehearsal} from "../../../lib/pilot/customer-rehearsal";
import {privatePath} from "../../../lib/drops/private-path";
import {mac} from "../../../lib/pilot/ticket";
import {pilotRequest} from "../../../lib/pilot/route";
import {access,cookieName,signedIn,type Role} from "../../../lib/simulation/access";
import {NextRequest,NextResponse} from "next/server";
import {createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import QRCode from "qrcode";
import {simulation} from "../../../lib/simulation/config";
import {transact} from "../../../lib/simulation/ledger";
import {durable,loopback} from "../../../lib/simulation/store";
import {readLaunchSettings} from "../../../lib/env/launch-settings";

function reply(body:unknown,status=200){
  return NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
}
function matches(value:unknown,expected:string){
  return typeof value==="string"&&/^[a-f0-9]{64}$/.test(value)&&
    timingSafeEqual(Buffer.from(value),Buffer.from(expected));
}
export async function GET(req:NextRequest){
  const host=req.headers.get("host")??"";
  const gate=access(host);
  if(typeof gate==="string"||(!catalogScope(process.env,host)&&!runPin(process.env,host))||req.nextUrl.searchParams.get("run")!=="studio")return reply({},404);
  if(!signedIn(gate,"customer",req.cookies.get(cookieName(gate,"customer"))?.value))return reply({},403);
  try{
    const version=req.nextUrl.searchParams.get("version");
    if(req.nextUrl.searchParams.has("campaign")){
      const pin=runPin(process.env,host);
      if(!pin||pin.card||process.env.HD_CATALOG_TEST==="1"||!customerRehearsal(process.env,host)||
        version!==pin.id+":"+pin.revision||req.nextUrl.searchParams.getAll("version").length!==1)return reply({},404);
      const source=await connected(host);
      const {batch}=await source.store(false).load();
      if(!batch.practice||batch.mode)return reply({},404);
      const {terms}=await source.read();
      const names=req.nextUrl.searchParams.getAll("campaign");
      const match=names.length===1&&testLinks(batch,terms.city,Date.now(),mac)
        .find(c=>c.source.kind==="influencer"&&c.source.creatorId===names[0]);
      const target=match?match.path:privatePath(terms.city,pin.id,pin.revision).path;
      return NextResponse.redirect(new URL(target,(gate.local?"http://":"https://")+gate.host),{
        status:307,headers:{"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"}
      });
    }
    if(process.env.HD_CATALOG_TEST==="1"){
      const selected=await publication(host,version);
      if(!selected||req.nextUrl.searchParams.getAll("version").length!==1)return reply({},404);
      const item=await selected.source.media(req.nextUrl.searchParams.get("media")??"");
      return item?serveMedia(req,item):reply({},404);
    }
    const pin=runPin(process.env,host);
    if(version!==null&&version!==pin?.id+":"+pin?.revision)return reply({},404);
    const item=await (await connected(host)).media(req.nextUrl.searchParams.get("media")??"");
    return item?serveMedia(req,item):reply({},404);
  }catch{return reply({},503);}
}
export async function POST(req:NextRequest){
  const runHost=req.headers.get("host")??"";
  if(req.nextUrl.searchParams.has("run")&&!catalogScope(process.env,runHost)&&!catalogScope(process.env,runHost,true)&&!runPin(process.env,runHost)&&!runPin(process.env,runHost,true))return reply({},404);
  const mode=simulation(process.env);
  if(!mode)return reply({},404);
  if(mode==="pilot"||process.env.HD_PILOT==="1")return pilotRequest(req);
  const local=mode==="loopback";
  const host=req.headers.get("host");
  if(!host||(local&&!/^127\.0\.0\.1:\d+$/.test(host))||
     req.headers.get("origin")!==(local?"http://":"https://")+host||
     req.headers.get("content-type")!=="application/json")return reply({},403);
  if(Number(req.headers.get("content-length"))>512)return reply({},413);
  const body=await req.json().catch(()=>null);
  if(!body||!["offer","hold","complete","staff","check","redeem"].includes(body.action))
    return reply({error:"input"},400);
  const gate=access(host);
  if(gate==="closed"||(gate==="off"&&!local))return reply({},403);
  const authenticated=(role:Role)=>gate!=="off"&&signedIn(gate,role,req.cookies.get(cookieName(gate,role))?.value);
  const staffAction=["staff","check","redeem"].includes(body.action);
  if(gate!=="off"&&!authenticated(staffAction?"restaurant":"customer"))
    return reply({error:staffAction?"staff":"access"},403);
  const sign=(v:string)=>createHmac("sha256",process.env.HD_REHEARSAL_KEY!).update(v).digest("hex");
  const cookie={httpOnly:true,secure:!local,path:"/",sameSite:"strict" as const};
  const prefix=local?"hd-":"__Host-hd-";
  const staffKey=prefix+"pickup";
  const staffSession=req.cookies.get(staffKey)?.value?.split(".")??[];
  const staff=gate!=="off"?authenticated("restaurant"):Number(staffSession[0])>Date.now()&&matches(staffSession[1],sign("staff:"+staffSession[0]));
  if(body.action==="staff"){
    if(gate!=="off"||!matches(body.ticket,sign("pickup:saffron-table")))return reply({staff});
    const res=reply({staff:true});
    const until=Date.now()+8*3600000;
    res.cookies.set(staffKey,until+"."+sign("staff:"+until),{...cookie,maxAge:28800});
    return res;
  }
  const buyerKey=prefix+"buyer";
  const existing=req.cookies.get(buyerKey)?.value;
  const token=existing&&/^[a-f0-9]{64}$/.test(existing)?existing:undefined;
  if(!token&&["hold","complete"].includes(body.action))return reply({error:"retry"},409);
  const session=token??randomBytes(32).toString("hex");
  try{
    const result=await transact(local?loopback:durable,{
      buyer:sign("buyer:"+session),staff,paused:readLaunchSettings(process.env).claimsPaused,
      action:body.action,phone:body.phone,units:body.units,id:body.id,previous:body.previous,code:body.code
    });
    if("error" in result)return reply(result,result.error==="staff"?403:409);
    const receipt="receipt" in result?result.receipt:null;
    const response=reply(receipt?{...result,receipt:{...receipt,qr:receipt.used?"":await QRCode.toDataURL(
      "HD1:"+receipt.code,{width:480,margin:4,errorCorrectionLevel:"H"}
    )}}:result);
    if(!token&&body.action==="offer")response.cookies.set(buyerKey,session,{...cookie,maxAge:172800});
    return response;
  }catch{return reply({error:"retry"},503);}
}
