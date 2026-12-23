import {gateway,ready} from "./stripe";
import {NextRequest,NextResponse} from "next/server";
import QRCode from "qrcode";
import {creatorCode,access,cookieName,privateHeaders,signedIn,type Role} from "../simulation/access";
import {readLaunchSettings} from "../env/launch-settings";
import {isCreator,newId,run,type Input} from "./run";
import {mac,valid} from "./ticket";
import {pilotStore} from "./store";

const reply=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:privateHeaders});
export async function pilotRequest(req:NextRequest){
  const g=access(req.headers.get("host")??"");
  if(typeof g==="string"||process.env.HD_PILOT!=="1")return reply({},404);
  if(req.headers.get("origin")!==(g.local?"http://":"https://")+g.host||
     req.headers.get("content-type")!=="application/json")return reply({},403);
  const text=await req.text();
  if(text.length>1024)return reply({},413);
  let input:Input;
  try{input=JSON.parse(text);}catch{return reply({},400);}
  if(!input||typeof input.action!=="string")return reply({},400);
  const role:Role=input.action==="report"&&isCreator(input.id)?input.id:["staff","check","redeem","confirm"].includes(input.action)||
    input.action==="report"&&input.id==="restaurant"?"restaurant":
    ["offer","hold","complete","visit"].includes(input.action)?"customer":"studio";
  const session=req.cookies.get(cookieName(g,role))?.value;
  if(!session||!signedIn(g,role,session))return reply({error:"access"},403);
  if(input.action==="visit"&&(!isCreator(input.creator)||!valid(input.ticket,input.creator,session)))
    return reply({error:"expired"},409);
  const name=(g.local?"":"__Host-")+"hd-pilot-buyer";
  const cookie=req.cookies.get(name)?.value;
  const visitor=cookie&&/^[0-9a-f]{64}$/.test(cookie)?cookie:undefined;
  if(role==="customer"&&!visitor&&!["offer","visit"].includes(input.action))return reply({error:"retry"},409);
  const key=visitor??newId()+newId();
  try{
    const store=pilotStore();
    const buyer=mac("buyer:"+key);
    const provider=ready(process.env)?gateway(store,process.env):undefined;
    const actor={role,buyer,paused:readLaunchSettings(process.env).claimsPaused,stripe:!!provider};
    if(provider&&input.action==="complete"){
      if(!input.id)return reply({error:"input"},400);
      const own=(await store.load()).batch.orders.find(o=>o.id===input.id&&o.buyer===buyer&&!o.paid);
      if(!own)return reply({error:"expired"},409);
      const redirect=await provider.sync(own.id,buyer);
      return redirect?reply({redirect}):reply({error:"retry"},409);
    }
    let result=await run(store,actor,input);
    if("error" in result)return reply(result,409);
    if(role==="studio"&&input.action==="report"&&input.id==="codes")
      return reply({maya:creatorCode(g.key,"maya"),leo:creatorCode(g.key,"leo")});
    if(provider){
      if(input.action==="hold"&&"own" in result&&result.own){
        const redirect=await provider.sync(result.own.id,buyer);
        if(redirect)return reply({redirect});
        return reply({error:"retry"},409);
      }
      if(input.action==="offer"||role==="studio"){
        const batch=(await store.load()).batch;
        const due=batch.orders.filter(o=>o.stripe&&!o.refund&&
          (o.stripe.refundDue||!o.paid&&(batch.cancelled||o.expires<=Date.now())));
        if(due.length){
          await Promise.allSettled(due.slice(0,3).map(o=>provider.sync(o.id)));
          result=await run(store,actor,role==="studio"?{action:"report"}:{action:"offer"});
          if("error" in result)return reply(result,409);
        }
      }
    }
    const receipt="receipt" in result?result.receipt:null;
    const res=reply(receipt?{...result,receipt:{...receipt,qr:receipt.used?"":await QRCode.toDataURL(
      "HD1:"+receipt.code,{width:480,margin:4,errorCorrectionLevel:"M"})}}:result);
    if(role==="customer"&&!visitor)res.cookies.set(name,key,{httpOnly:true,sameSite:"lax",secure:!g.local,path:"/",maxAge:2592000});
    return res;
  }catch{return reply({error:"retry"},503);}
}
