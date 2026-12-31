import {NextRequest,NextResponse} from "next/server";
import QRCode from "qrcode";
import {access,cookieName,signedIn,privateHeaders,lifetime} from "../../../lib/simulation/access";
import {pilotStore} from "../../../lib/pilot/store";
import {enabled,recovery} from "../../../lib/pilot/verify";
const reply=(x:unknown,status=200)=>NextResponse.json(x,{status,headers:privateHeaders});
export async function POST(req:NextRequest){
  const host=req.headers.get("host")??"";
  const g=access(host);
  if(typeof g==="string"||host!=="staging-site.hellodrop.ai"||!enabled(process.env))return reply({},404);
  const session=req.cookies.get(cookieName(g,"customer"))?.value;
  if(!session||!signedIn(g,"customer",session)||req.headers.get("origin")!=="https://"+host||
    req.headers.get("content-type")!=="application/json")return reply({},403);
  const key=req.cookies.get("__Host-hd-recovery")?.value??"";
  const proof=req.cookies.get("__Host-hd-verified")?.value??"";
  const options={httpOnly:true,secure:true,sameSite:"strict" as const,path:"/",maxAge:lifetime};
  try{
    const input=await req.text();
    if(input.length>256)return reply({},413);
    const body=JSON.parse(input);
    const api=recovery(pilotStore(),process.env);
    if(body.action==="start"&&body.consent===true){
      const id=await api.start(session,body.phone);
      const res=reply({step:"check"});
      res.cookies.set("__Host-hd-recovery",id,options);
      res.cookies.set("__Host-hd-verified","",{...options,maxAge:0});
      return res;
    }
    if(body.action==="check"&&key){
      const token=await api.finish(session,key,body.code);
      const res=reply({step:"list"});
      res.cookies.set("__Host-hd-verified",token,options);
      return res;
    }
    if(body.action==="list"&&key&&proof){
      const orders=await api.passes(session,key,proof);
      return reply({orders:await Promise.all(orders.map(async o=>({...o,
        qr:await QRCode.toDataURL("HD1:"+o.code,{width:480,margin:4,errorCorrectionLevel:"H"})})))});
    }
  }catch{return reply({},409);}
  return reply({},403);
}
