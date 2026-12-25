import {NextRequest} from "next/server";
import {openStudio,uuid,type Saved} from "../../../lib/drops/studio-db";
import {isDraft} from "../../../lib/drops/setup";
import {setupAllowed} from "../../../lib/simulation/setup-access";
import {simulation} from "../../../lib/simulation/config";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const server=globalThis as typeof globalThis & {hdLocalDrafts?:ReturnType<typeof openStudio>};
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});

async function authorized(req:NextRequest){
  const host=req.headers.get("host")??"";
  return /^127\.0\.0\.1:\d+$/.test(host) && simulation(process.env)==="loopback" &&
    process.env.LIVE_PAYMENTS==="off" && !process.env.VERCEL_PROJECT_ID &&
    (req.method==="GET" || req.headers.get("origin")==="http://"+host) && await setupAllowed();
}
function database(){return server.hdLocalDrafts??=openStudio();}

export async function GET(req:NextRequest){
  if(!await authorized(req))return json(null,403);
  const db=await database(), params=req.nextUrl.searchParams;
  const media=params.get("media"), id=params.get("id");
  if(media!==null){
    const item=uuid.test(media)&&await db.media(media);
    if(!item)return json(null,404);
    const bytes=new Uint8Array(item.bytes);
    const headers=new Headers({"Content-Type":item.mime,"X-Content-Type-Options":"nosniff",
      "Cache-Control":"private, no-store","Content-Security-Policy":"default-src 'none'","Accept-Ranges":"bytes"});
    const range=req.headers.get("range");
    if(!range)return new Response(bytes,{headers});
    // Mobile video players request a small initial byte range before playback.
    const match=/^bytes=(\d*)-(\d*)$/.exec(range);
    const start=match?.[1]?Number(match[1]):Math.max(0,bytes.length-Number(match?.[2]));
    const end=match?.[1]&&match[2]?Math.min(Number(match[2]),bytes.length-1):bytes.length-1;
    if(!match||start>end||!Number.isSafeInteger(start)){
      headers.set("Content-Range","bytes */"+bytes.length);
      return new Response(null,{status:416,headers});
    }
    headers.set("Content-Range","bytes "+start+"-"+end+"/"+bytes.length);
    return new Response(bytes.slice(start,end+1),{headers,status:206});
  }
  if(id===null)return json(await db.list());
  const row=uuid.test(id)&&await db.read(id);
  return row?json(row):json(null,404);
}

export async function POST(req:NextRequest){
  if(!await authorized(req))return json(null,403);
  if(req.headers.get("content-type")!=="application/json" || !bounded(req,32768))return json(null,400);
  const data:Saved|null=await req.json().catch(()=>null);
  if(!data||typeof data.id!=="string"||!uuid.test(data.id)||!Number.isSafeInteger(data.revision)||
    data.revision<0 || data.revision>=2147483647 || !isDraft(data.draft))return json(null,400);
  const db=await database();
  for(const key of ["poster","video"] as const) {
    const id=data.draft[key];
    if(!id)continue;
    const item=await db.media(id);
    if(!item||!item.mime.startsWith(key==="poster"?"image/":"video/"))return json(null,400);
  }
  try{return json(await db.save(data));}
  catch(e){
    if(e instanceof Error && e.message.includes("This Drop changed"))return json(null,409);
    return json(null,500);
  }
}

function bounded(req:NextRequest,max:number){
  const length=Number(req.headers.get("content-length"));
  return length>0&&length<=max;
}
export async function PUT(req:NextRequest){
  if(!await authorized(req))return json(null,403);
  if(!bounded(req,12*1024*1024))return json(null,413);
  const mime=req.headers.get("content-type")??"";
  const bytes=Buffer.from(await req.arrayBuffer());
  const tag=(i:number,n:number)=>bytes.toString("latin1",i,i+n);
  const valid=mime==="image/jpeg"&&bytes.subarray(0,3).toString("hex")==="ffd8ff" ||
    mime==="image/png"&&bytes.subarray(0,8).toString("hex")==="89504e470d0a1a0a" ||
    mime==="image/webp"&&tag(0,4)==="RIFF"&&tag(8,4)==="WEBP" ||
    mime==="video/mp4"&&tag(4,4)==="ftyp";
  if(!valid)return json(null,415);
  return json({id:await (await database()).upload(mime,bytes)});
}
