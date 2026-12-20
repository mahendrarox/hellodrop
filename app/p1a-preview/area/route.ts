import {NextResponse} from "next/server";
import {AREA_COOKIE,areaKey} from "../../../lib/feed/sheets";
import {RANGE_COOKIE,ranges,findCity} from "../../../lib/feed/locations";
import {stagingPreviewAllowed} from "../../../lib/feed/preview";

// Remember an explicit market preference only. Coordinates stay off the wire.
export async function POST(request:Request){
  if(!stagingPreviewAllowed(process.env))return new Response(null,{status:404});
  const form=await request.formData().catch(()=>null);
  const slug=form?.get("area"), range=form?.get("range");
  const reset=form?.get("mode")==="auto";
  const city=findCity(slug);
  const radius=ranges.find(r=>r===range);
  // Keep auto-detection active across range changes. No origin coordinates
  // or inferred ZIP codes are posted to this endpoint.
  if(form?.get("mode")==="follow"&&radius){
    const response=new NextResponse(null,{status:204,headers:{"Cache-Control":"no-store"}});
    const options={httpOnly:true,secure:true,sameSite:"lax",path:"/"} as const;
    response.cookies.set(AREA_COOKIE,"",{...options,maxAge:0});
    response.cookies.set(RANGE_COOKIE,radius,{...options,maxAge:31536000});
    return response;
  }
  if(!reset&&(!city||(range!==null?!radius:!areaKey(slug))))return new Response(null,{status:400});
  const browse=form?.get("mode")==="browse"&&!!radius&&!reset;
  const destination=reset||radius?"/nearby":"/"+city!.slug;
  const response=browse?new NextResponse(null,{status:204,headers:{"Cache-Control":"no-store"}}):new NextResponse(null,{status:303,headers:{Location:destination,"Cache-Control":"no-store"}});
  const options={httpOnly:true,secure:true,sameSite:"lax",path:"/",maxAge:31536000} as const;
  response.cookies.set(AREA_COOKIE,reset?"":city!.slug,{...options,maxAge:reset?0:options.maxAge});
  response.cookies.set(RANGE_COOKIE,reset?"":radius??"10",{...options,maxAge:reset?0:options.maxAge});
  return response;
}
