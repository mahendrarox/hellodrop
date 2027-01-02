import {locateDraft} from "../../../lib/drops/census";
import {mp4Problem} from "../../../lib/drops/video-metadata";
import {rejectUpload,videoPartBytes,videoFormatMessage,videoRetryMessage} from "../../../lib/drops/upload-limit";
import {NextRequest} from "next/server";
import {serveMedia} from "../../../lib/drops/serve-media";
import {studioDatabase,retryable,uuid,type Saved} from "../../../lib/drops/studio-db";
import {isDraft} from "../../../lib/drops/setup";
import {openStagingStudio} from "../../../lib/drops/staging-db";
import {hostedDraftRequest,localDraftRequest,setupAllowed} from "../../../lib/simulation/setup-access";
import {simulation} from "../../../lib/simulation/config";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const server=globalThis as typeof globalThis & {hdStagingDrafts?:typeof openStagingStudio};
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});

type DB=Awaited<ReturnType<typeof openStagingStudio>>;
function service(handler:(req:NextRequest,db:DB,hosted:boolean)=>Promise<Response>){
  return async(req:NextRequest)=>{
    const host=req.headers.get("host")??"";
    const origin=req.headers.get("origin");
    const hosted=hostedDraftRequest(process.env,host,req.method,origin);
    const local=localDraftRequest(process.env,host,req.method,origin)&&simulation(process.env)==="loopback";
    if((!hosted&&!local)||!await setupAllowed())return json(null,403);
    if(req.method==="PUT"){
      const rejection=rejectUpload(Number(req.headers.get("content-length")),hosted,req.headers.get("content-type"));
      if(rejection)return rejection;
    }
    try{
      const database=hosted ? (server.hdStagingDrafts??=retryable(openStagingStudio))
        : studioDatabase;
      return await handler(req,await database(),hosted);
    }catch(e){
      if(e instanceof Error && e.message.includes("Published Drop is locked"))return json({error:"published"},409);
      if(e instanceof Error && e.message.includes("This Drop changed"))return json(null,409);
      return json({error:"Draft storage unavailable. Retry."},503);
    }
  };
}
export const GET=service(async(req,db)=>{
  const params=req.nextUrl.searchParams;
  // Keep the legacy list response unchanged. The grouped-list client uses
  // an explicit, read-only projection under the same Studio session gate.
  if(params.has("summary")){
    if(req.nextUrl.search!=="?summary=1")return json(null,400);
    return json(await db.listSummary());
  }
  const media=params.get("media"), id=params.get("id");
  if(media!==null){
    const item=uuid.test(media)&&await db.media(media);
    if(!item)return json(null,404);
    return serveMedia(req,item);
  }
  if(id===null)return json(await db.list());
  const row=uuid.test(id)&&await db.read(id);
  return row?json(row):json(null,404);
});

export const POST=service(async(req,db,hosted)=>{
  if(req.headers.get("content-type")!=="application/json" || !bounded(req,32768))return json(null,400);
  if(req.nextUrl.searchParams.has("archive")){
    const data=await req.json().catch(()=>null);
    if(req.nextUrl.search!=="?archive=1"||!data||typeof data.id!=="string"||!uuid.test(data.id)||
      Object.keys(data).length!==2||!Number.isSafeInteger(data.revision)||data.revision<1||data.revision>=2147483647)
      return json(null,400);
    return await db.archive(data.id,data.revision)?json({archived:true}):json({archived:false},409);
  }
  const data:Saved|null=await req.json().catch(()=>null);
  if(!data||typeof data.id!=="string"||!uuid.test(data.id)||!Number.isSafeInteger(data.revision)||
    data.revision<0 || data.revision>=2147483647 || !isDraft(data.draft))return json(null,400);
  for(const key of ["poster","video"] as const) {
    const id=data.draft[key];
    if(!id)continue;
    const mime=await db.mediaType(id);
    if(!mime?.startsWith(key==="poster"?"image/":"video/"))return json(null,400);
  }
  const canLocate=hosted&&req.headers.get("host")==="staging-studio.hellodrop.ai"&&process.env.VERCEL_ENV==="preview";
  const retry=req.nextUrl.search==="?locate=1";
  if(req.nextUrl.searchParams.has("locate")&&(!canLocate||!retry||!data.revision))return json(null,400);
  if(canLocate){
    const previous=data.revision?await db.read(data.id):null;
    if(data.revision&&previous?.revision!==data.revision)return json(null,409);
    data.draft=await locateDraft(data.draft,previous?.draft,fetch,retry);
  }else delete data.draft.restaurantPin;
  return json(await db.save(data));
});

function bounded(req:NextRequest,max:number){
  const length=Number(req.headers.get("content-length"));
  return length>0&&length<=max;
}
export const PUT=service(async(req,db,hosted)=>{
  const mime=req.headers.get("content-type")??"";
  const bytes=Buffer.from(await req.arrayBuffer());
  const rejection=rejectUpload(bytes.length,hosted,mime);
  if(rejection)return rejection;
  const step=req.nextUrl.searchParams.get("videoPart");
  const prefix=req.headers.get("x-video-prefix");
  if(bytes.length!==Number(req.headers.get("content-length")))return json(null,400);
  if(step!==null||prefix!==null){
    if(mime!=="video/mp4"||bytes.length>videoPartBytes)return json(null,400);
    if(step==="first"&&prefix===null&&bytes.length===videoPartBytes){
      if(bytes.toString("latin1",4,8)!=="ftyp")return json({error:videoFormatMessage},415);
      return json({id:await db.startVideo(bytes)});
    }
    if(step!=="last"||!prefix||!uuid.test(prefix))return json(null,400);
    const first=await db.takeVideo(prefix);
    if(first?.byteLength!==videoPartBytes)return json({error:videoRetryMessage},409);
    return saveVideo(db,Buffer.concat([first,bytes]),hosted);
  }
  if(mime==="video/mp4")return saveVideo(db,bytes,hosted);
  const tag=(i:number,n:number)=>bytes.toString("latin1",i,i+n);
  const valid=mime==="image/jpeg"&&bytes.subarray(0,3).toString("hex")==="ffd8ff" ||
    mime==="image/png"&&bytes.subarray(0,8).toString("hex")==="89504e470d0a1a0a" ||
    mime==="image/webp"&&tag(0,4)==="RIFF"&&tag(8,4)==="WEBP";
  if(!valid)return json(null,415);
  return json({id:await db.upload(mime,bytes)});
});

async function saveVideo(db:DB,bytes:Buffer,hosted:boolean){
  const rejection=rejectUpload(bytes.length,hosted,"video/mp4");
  if(rejection)return rejection;
  const error=mp4Problem(bytes);
  if(error)return json({error},415);
  return json({id:await db.upload("video/mp4",bytes)});
}
