import {createHash,createHmac,randomBytes} from "node:crypto";
import {cookies,headers} from "next/headers";
import {NextRequest,NextResponse} from "next/server";
import {access,buyerCookie,cookieName,signedIn} from "../simulation/access";
import {hasDevicePass} from "../pilot/pass-library";
import {runDatabase} from "../pilot/studio-run";
import {nextDropCopy,nextDropWordingVersion} from "../pilot/next-drop";
import {neutralExact} from "../drops/private-path";
import {findCity} from "../feed/locations";
import {referralCookie,referredBy} from "./attribution";
import {validateEntry} from "./placement";

const hash=(value:string)=>createHash("sha256").update(value).digest("hex");
const cookie=(local:boolean)=>local?"hd-alerts":"__Host-hd-alerts";
const token=(value?:string)=>value&&/^[a-f0-9]{64}$/.test(value)?value:undefined;
export async function alertVisitor() {
  const host=(await headers()).get("host")??"",gate=access(host),jar=await cookies();
  if(typeof gate!=="object"||!signedIn(gate,"customer",jar.get(cookieName(gate,"customer"))?.value))
    return {joined:false,pass:false};
  const device=token(jar.get(cookie(gate.local))?.value);
  const pass=await hasDevicePass(host,jar.get(buyerCookie(gate,true))?.value).catch(()=>false);
  if(device)try{
    const result=await (await runDatabase()).query<{joined:boolean}>("select hd_studio.alert_check($1) as joined",[hash(device)]);
    return {joined:result.rows[0]?.joined===true,pass};
  }catch{/* A missing optional migration must not block a purchase. */}
  return {joined:false,pass};
}

export async function saveRequest(req:NextRequest,checkout?:{phone:unknown;version:unknown;id:unknown;website:unknown}) {
  const host=req.headers.get("host")??"",g=access(host);
  const reply=(status:number)=>NextResponse.json({ok:status===200},{status,headers:{"Cache-Control":"private, no-store"}});
  if(typeof g!=="object"||(!g.local&&host!=="staging-site.hellodrop.ai")||
     !signedIn(g,"customer",req.cookies.get(cookieName(g,"customer"))?.value)||
     process.env.HELLODROP_ALLOW_SMS!=="false")return reply(404);
  const origin=(g.local?"http://":"https://")+host;
  if(req.headers.get("origin")!==origin||req.headers.get("content-type")?.split(";")[0]!=="application/json")return reply(403);
  if(Number(req.headers.get("content-length"))>1500)return reply(413);
  const raw=checkout?JSON.stringify({...checkout,surface:"checkout",zip:"",consent:true}):await req.text();
  if(raw.length>1500)return reply(413);
  let data;
  try{data=JSON.parse(raw);}catch{return reply(400);}
  if(!data||typeof data.phone!=="string"||data.phone.length>24||typeof data.zip!=="string"||
    data.website!==""||typeof data.surface!=="string"||typeof data.id!=="string"||
    !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(data.id))return reply(400);
  const source=data.surface;
  if(source==="checkout"&&!checkout)return reply(400);
  const input=validateEntry({phone:data.phone,zip:data.zip,localZip:source==="zip",consent:data.consent,version:data.version});
  if(input.error||!input.phone)return reply(400);
  let path="";
  try{const ref=new URL(req.headers.get("referer")??"");if(ref.origin===origin)path=ref.pathname;}catch{}
  const area=findCity(path.split("/")[1]);
  const friendly=area&&path.length<=120&&/^\/[a-z-]+\/(?!studio(?:\/|$))[a-z0-9-]+(?:\/[a-z0-9-]+)?$/.test(path);
  const neutral=neutralExact(path);
  const direct=neutral||friendly||area&&/^\/[a-z-]+\/studio\/[a-z0-9-]+$/.test(path);
  const allowed=path==="/alerts"?["alerts"]:path==="/passes"?["passes","purchased","sheet"]:
    neutral||area||["/","/nearby"].includes(path)?["sheet","zip","checkout","purchased","gone","failed",
      ...(direct?["sold_out","closed","held","stopped"]:["homepage","empty","empty_tab"])]:
    ["/privacy","/terms","/for-restaurants"].includes(path)?["sheet"]:[];
  if(!allowed.includes(source))return reply(400);
  const previous=token(req.cookies.get(cookie(g.local))?.value);
  const device=previous??randomBytes(32).toString("hex");
  const rate=(s:string)=>createHmac("sha256",g.key).update("alerts:"+s).digest("hex");
  const address=req.headers.get("x-vercel-forwarded-for")??"local";
  try{
    const db=await runDatabase();
    const quota=await db.query<{ok:boolean}>("select hd_studio.alert_limit($1,$2) as ok",
      [rate(previous??req.cookies.get(cookieName(g,"customer"))!.value),rate(address)]);
    if(!quota.rows[0]?.ok)return reply(429);
    const page=neutral?"/other-city/studio/drop":friendly?path:direct&&area?"/"+area.slug+"/studio/drop":area?"/"+area.slug:path;
    const creator=referredBy(req.cookies.get(referralCookie(g.local))?.value,req.cookies.get(buyerCookie(g,true))?.value);
    const saved=await db.query<{ok:boolean}>("select hd_studio.alert_join($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true) as ok",
      [data.id,input.phone,data.zip,area?.slug??"north-texas",source,page,creator,nextDropWordingVersion,nextDropCopy,hash(device)]);
    if(!saved.rows[0]?.ok)return reply(503);
    const answer=reply(200);
    answer.cookies.set(cookie(g.local),device,{httpOnly:true,secure:!g.local,sameSite:"lax",path:"/",maxAge:90*86400});
    return answer;
  }catch{return reply(503);}
}
