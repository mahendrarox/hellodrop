import {get,put,BlobPreconditionFailedError} from "@vercel/blob";
import {acceptsBoard} from "../../../../lib/studio/preview-guard";
import {applyPractice,emptyPractice,projectBoard,type Practice} from "../../../../lib/studio/review";
import {PlannerError} from "../../../../lib/studio/planner";

const path="studio/mobile-v1.json";
function reply(body:object,status=200){
  return Response.json(body,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
}
export async function POST(req:Request){
  if(!acceptsBoard(req,process.env))return reply({},404);
  const n=Number(req.headers.get("content-length"));
  if(!Number.isSafeInteger(n)||n<1||n>12288)return reply({error:"Invalid request length."},400);
  const raw=await req.text();
  if(raw.length>12288)return reply({},413);
  let message;
  try{message=JSON.parse(raw)}catch{return reply({},400)}
  const {op,input}=message??{};
  if(!["board","save","simulate","decide","remove"].includes(op))return reply({},400);
  const now=new Date().toISOString();
  // If the private store hasn't been connected, explicitly signal device
  // mode. A failed network write can NEVER switch silently to local mode.
  if(!process.env.BLOB_STORE_ID&&!process.env.BLOB_READ_WRITE_TOKEN)
    return op==="board"?reply({device:true,now}):reply({error:"Shared storage unavailable."},503);
  try{
    const blob=await get(path,{access:"private",useCache:false});
    if(blob&&blob.statusCode!==200)throw Error("Invalid snapshot");
    const previous:Practice=blob?await new Response(blob.stream).json():emptyPractice();
    const next=op==="board"?previous:applyPractice(previous,op,input,now);
    if(next!==previous){
      try{
        await put(path,JSON.stringify(next),{access:"private",contentType:"application/json",addRandomSuffix:false,
          ...(blob?{ifMatch:blob.blob.etag}:{allowOverwrite:false})});
      }catch(e){
        if(e instanceof BlobPreconditionFailedError||!blob)return reply({error:"Save not confirmed. Refresh and check the latest draft."},409);
        throw e;
      }
    }
    return reply(projectBoard(next,now));
  }catch(e){
    if(e instanceof PlannerError)return reply({error:e.message},409);
    return reply({error:"Shared drafts unavailable. Retry before making changes."},503);
  }
}
