import type {NextRequest} from "next/server";
import {studioMarket} from "../../../lib/drops/market";
import {saveRequest} from "../../../lib/alerts/staging";

export const dynamic="force-dynamic";
export async function POST(req:NextRequest){
  if(studioMarket())return saveRequest(req);
  if(fixture(req)){
    const v=validateAlert((await req.json().catch(()=>null))??{});
    if(!v.ok)return Response.json(v,{status:400});
    if(!/^\+1[2-9]\d{2}55501\d{2}$/.test(v.phone))return Response.json({ok:false},{status:400});
    samples++;return Response.json({ok:true,area:v.area});
  }
  return new Response(null,{status:404});
}

// Historical UC-255 harness, loopback only. Keep counts, never numbers.
import {validateAlert} from "../../../lib/alerts/alerts";
let samples=0;
function fixture(req:NextRequest){
  return !studioMarket()&&!process.env.VERCEL_ENV&&/^127\.0\.0\.1:\d+$/.test(req.headers.get("host")??"");
}
export function GET(req:NextRequest) {
  return fixture(req)?Response.json({count:samples}):new Response(null,{status:404});
}
