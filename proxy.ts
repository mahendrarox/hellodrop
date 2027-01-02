import {findCity} from "./lib/feed/locations";
import {AREA_COOKIE} from "./lib/feed/sheets";
import {sampleRoute,studioMarket} from "./lib/drops/market";
import {NextRequest,NextResponse} from "next/server";
import {access,cookieName,destination,home,permits,privateHeaders,allRoles,signedIn,type Role} from "./lib/simulation/access";
import {loginPage} from "./lib/simulation/login";

export function proxy(req:NextRequest){
  const gate=access(req.headers.get("host")??"");
  if(gate==="off")return NextResponse.next();
  const deny=(status:number)=>new NextResponse(null,{status,headers:privateHeaders});
  if(gate==="closed")return deny(503);
  const path=req.nextUrl.pathname;
  const go=(target:string)=>NextResponse.redirect(new URL(target,(gate.local?"http://":"https://")+gate.host),{status:307,headers:privateHeaders});
  const read=req.method==="GET"||req.method==="HEAD";
  const allowed=(role:Role)=>signedIn(gate,role,req.cookies.get(cookieName(gate,role))?.value);
  const pass=()=>NextResponse.next({headers:privateHeaders});
  if(process.env.HD_STRIPE_TEST==="1"&&gate.host==="staging-site.hellodrop.ai"&&
     path==="/api/pilot-stripe"&&req.method==="POST")
    return req.headers.get("stripe-signature")?.trim() ? pass() : deny(401);
  if(path==="/checkout/return"&&read&&gate.host==="staging-site.hellodrop.ai")
    return process.env.HD_STRIPE_TEST==="1" && allowed("customer") ? pass() : deny(401);
  if(studioMarket()){
    if(read&&path==="/alerts"&&permits(gate,"customer"))return allowed("customer")?pass():loginPage("customer",path);
    if(path==="/api/alerts"&&req.method==="POST")return allowed("customer")?pass():deny(401);
    if(read&&["/terms","/privacy","/for-restaurants"].includes(path)&&allowed("customer"))return pass();
    // This route has a dedicated, empty shell. Its POST verifies a
    // pass capability or authenticated ownership before returning any order.
    if(path==="/saved-pass"&&permits(gate,"customer")&&(read||req.method==="POST"))
      return NextResponse.next({headers:{...privateHeaders,"Referrer-Policy":"no-referrer"}});
    if(sampleRoute(path)||path==="/studio/pilot"&&!process.env.HD_STUDIO_STRIPE_RUN&&process.env.HD_CATALOG_TEST!=="1")return deny(404);
    if(read&&(path==="/studio"||path==="/studio/discover")&&permits(gate,"studio"))
      return go("/studio/drops");
  }
  // The existing hyphenated restaurant storefront and public traffic stay untouched.
  if(path==="/api/creator-link")return read&&allowed("customer")?pass():deny(404);
  const short=/^\/r\/([a-zA-Z0-9]{1,64})\/?$/.exec(path);
  if(short&&read&&permits(gate,"customer")&&studioMarket()){
    if(process.env.HD_CUSTOMER_REHEARSAL_V2!=="1")return go("/");
    const next="/r/"+short[1].toLowerCase();
    if(!allowed("customer"))return loginPage("customer",next);
    return go("/api/creator-link?name="+short[1].toLowerCase());
  }
  const campaign=/^\/@(maya|leo)\/drop-([a-f0-9-]{36})-([1-9]\d{0,8})$/.exec(path);
  if(campaign){
    const version=campaign[2]+":"+campaign[3];
    if(!read||!permits(gate,"customer")||!studioMarket()||process.env.HD_STUDIO_RUN!==version||
      process.env.HD_STUDIO_STRIPE_RUN!==undefined||process.env.HD_CATALOG_TEST==="1")return deny(404);
    if(!allowed("customer"))return loginPage("customer",path);
    return go("/api/simulation?run=studio&version="+version+"&campaign="+campaign[1]);
  }
  if(path==="/api/local-drops")return ["studio","restaurant","customer"].some(role=>allowed(role as Role))?pass():deny(401);
  if(path==="/api/publish-drop"||path==="/pickup/approvals"){
    if(process.env.HD_CATALOG_TEST!=="1")return deny(404);
    if(path==="/api/publish-drop")return allowed("studio")||allowed("restaurant")?pass():deny(401);
  }
  if(path==="/api/studio-drafts")return allowed("studio")?pass():deny(401);
  if(path==="/api/verify-pilot")return allowed("customer")?pass():deny(401);
  if(path==="/access")return pass();
  if(read&&(path==="/feed-preview/hellodrop.png"||path==="/hellodrop.svg"||path==="/icon.svg"))return NextResponse.next();
  if(path==="/"){
    const saved=studioMarket()&&permits(gate,"customer")&&allowed("customer")&&findCity(req.cookies.get(AREA_COOKIE)?.value);
    return go(saved?"/"+saved.slug:home(gate));
  }
  if(path==="/api/simulation")return (allowed("customer")||allowed("restaurant")||process.env.HD_PILOT==="1"&&allRoles.some(allowed))?pass():deny(401);
  if(path==="/p1a-preview/area")return allowed("customer")?pass():deny(401);
  if(!read)return deny(405);
  if(path.startsWith("/_next/static/")||path==="/apple-icon.png")
    return allRoles.some(allowed)?NextResponse.next():deny(401);
  if(path==="/approved-video/haleem.webm")return allowed("studio")?pass():deny(401);
  if(/^\/(feed-preview|p1a-fixtures)\/[a-zA-Z0-9_.-]+$/.test(path))
    return allowed("customer")?NextResponse.next():deny(401);
  if(path==="/api/version")return pass(); // Read-only, two allowlisted build identity fields.
  const tag=req.nextUrl.search;
  const next=path==="/confirm"||(/^\?hdsrc=[a-f0-9]{64}$/.test(tag)&&destination(path+tag)==="customer")
    ?path+tag:path;
  const role=destination(next);
  if(!role||!permits(gate,role))return deny(404);
  return allowed(role)?pass():loginPage(role,next);
}
