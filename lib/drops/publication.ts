import {createHmac} from "node:crypto";
import {readyOffer,type Draft} from "./setup";
import {uuid,type DraftConnection} from "./studio-db";
import {privatePath} from "./private-path";
import {access,cookieName,signedIn} from "../simulation/access";
import type {EnvLike} from "../env/guards";
import {hostedRun,hostedStudio} from "../simulation/setup-access";
import {serveMedia} from "./serve-media";

export type ReviewRole="studio"|"restaurant";
export type ReviewRow={id:string;version:number;terms:Draft;remaining:number|null;status:string;link?:string};
type Session={role:ReviewRole;actor:string};

export function publicationSession(env:EnvLike,req:Request,read:(name:string)=>string|undefined):Session|undefined{
  const host=req.headers.get("host")??"",gate=access(host,env);
  if(typeof gate!=="object"||env.HD_CATALOG_TEST!=="1"||env.HD_STUDIO_SETUP!=="1"||
     env.LIVE_PAYMENTS!=="off"||env.HELLODROP_ALLOW_SMS!=="false"||env.HD_PILOT!=="1")return;
  const role=new URL(req.url).searchParams.get("role");
  if(role!=="studio"&&role!=="restaurant")return;
  if(!gate.local&&!(role==="studio"?hostedStudio(env,host):hostedRun(env,host)))return;
  if(!signedIn(gate,role,read(cookieName(gate,role))))return;
  if(req.method!=="GET"&&(req.method!=="POST"||req.headers.get("origin")!==(gate.local?"http://":"https://")+host||
     req.headers.get("content-type")?.split(";")[0]!=="application/json"))return;
  // A stable test principal for each role, never supplied by the form.
  const id=createHmac("sha256",gate.key).update("publication-principal:"+role).digest("hex");
  return {role,actor:[id.slice(0,8),id.slice(8,12),"4"+id.slice(13,16),"8"+id.slice(17,20),id.slice(20,32)].join("-")};
}
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
export async function publicationRequest(db:DraftConnection,req:Request,session:Session){
  const founder=session.role==="studio",params=new URL(req.url).searchParams;
  if(req.method==="GET"){
    if(params.has("media")){
      if(founder)return json(null,403);
      const id=params.get("id")??"",version=params.get("version")??"",kind=params.get("media")??"";
      if(!uuid.test(id)||!/^\d{1,9}$/.test(version)||!["poster","video"].includes(kind))return json(null,400);
      const [item]=(await db.query<{bytes:Uint8Array;mime:string}>("select * from hd_studio.review_media($1,$2,$3)",[id,Number(version),kind])).rows;
      return item?serveMedia(req,item):json(null,404);
    }
    const {rows}=await db.query<ReviewRow & {confirmed?:boolean}>(founder?
      "select * from hd_studio.publication_list()":"select * from hd_studio.review_queue()",[]);
    return json(rows.filter(r=>r.remaining!=null||readyOffer(r.terms)).map(r=>{
      const {id,version,terms}=r;
      const status=founder?r.status:r.confirmed?"Approved":"In review";
      const link=founder&&r.remaining!=null?"https://staging-site.hellodrop.ai"+privatePath(terms.city,id,version).path:undefined;
      if(founder)return {id,version,terms,status,remaining:r.remaining??null,link};
      // Send only the review fields. Adding a private payout term must never
      // automatically add it to the restaurant payload.
      const {restaurant,city,address,phone,name,occasion,story,cuisine,format,contents,feeds,contains,
        video,price,unit,plural,tax,mode,remitter,stock,limit,opens,cutoff,date,start,end,
        prep,commission,feeMode,fee,refundStripe}=terms;
      return {id,version,status,remaining:null,terms:{restaurant,city,address,phone,name,
        occasion,...(story?{story}:{}),cuisine,format,contents,feeds,contains,video:video?"available":"",price,unit,plural,
        tax,mode,remitter,stock,limit,opens,cutoff,date,start,end,prep,commission,feeMode,fee,refundStripe}};
    }));
  }
  if(req.method!=="POST")return json(null,405);
  const size=Number(req.headers.get("content-length"));
  if(!Number.isSafeInteger(size)||size<1||size>512)return json(null,400);
  const body=await req.json().catch(()=>null);
  if(!body||Object.keys(body).sort().join()!=="action,id,version"||typeof body.id!=="string"||
     !uuid.test(body.id)||!Number.isSafeInteger(body.version)||body.version<=0)return json(null,400);
  const {id,version,action}=body;
  try{
    if(founder&&action==="submit")await db.query("select hd_studio.request_review($1,$2)",[id,version]);
    else if(!founder&&action==="approve")await db.query("select hd_studio.accept_review($1,$2,$3)",[id,version,session.actor]);
    else if(founder&&action==="publish")await db.query("select hd_studio.publish_review($1,$2,$3)",[id,version,session.actor]);
    else if(founder&&action==="stop"){
      const [result]=(await db.query<{ok:boolean}>("select hd_studio.stop_sales($1,$2) ok",[id,version])).rows;
      if(!result?.ok)return json(null,409);
    }else return json(null,403);
    return json({ok:true});
  }catch{return json(null,409);}
}
