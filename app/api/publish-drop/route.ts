import type {NextRequest} from "next/server";
import {publicationRequest,publicationSession} from "../../../lib/drops/publication";
import {openStagingConnection} from "../../../lib/drops/staging-db";
import {retryable} from "../../../lib/drops/studio-db";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const founder=retryable(()=>openStagingConnection("hd_studio_app"));
const owner=retryable(()=>openStagingConnection("hd_run_app"));
async function handle(req:NextRequest){
  const session=publicationSession(process.env,req,key=>req.cookies.get(key)?.value);
  const unavailable=(status:number)=>new Response(null,{status,headers:{"Cache-Control":"private, no-store"}});
  if(!session||process.env.VERCEL_ENV!=="preview")return unavailable(403);
  try{return await publicationRequest(await (session.role==="studio"?founder():owner()),req,session);}
  catch{return unavailable(503);}
}
export {handle as GET,handle as POST};
