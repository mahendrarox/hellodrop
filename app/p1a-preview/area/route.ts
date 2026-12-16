import {NextResponse} from "next/server";
import {AREA_COOKIE,areaKey} from "../../../lib/feed/sheets";
import {stagingPreviewAllowed} from "../../../lib/feed/preview";

/** Only a non-sensitive fixture area preference is stored. Never a payment,
 * identity or marketing setting. N-9 applies even to the preview cookie. */
export async function POST(request:Request){
  if(!stagingPreviewAllowed(process.env))return new Response(null,{status:404});
  const form=await request.formData().catch(()=>null);
  const slug=form?.get("area");
  const key=areaKey(slug);
  if(!key||typeof slug!=="string")return new Response(null,{status:400});
  const response=new NextResponse(null,{status:303,headers:{Location:"/?p1a="+key,"Cache-Control":"no-store"}});
  response.cookies.set(AREA_COOKIE,slug,{httpOnly:true,secure:true,sameSite:"lax",path:"/",maxAge:31536000});
  return response;
}
