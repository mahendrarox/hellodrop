import {NextRequest,NextResponse} from "next/server";
import {access,cookieName,privateHeaders,signedIn} from "../../../lib/simulation/access";
import {connected,runPin} from "../../../lib/pilot/studio-run";
import {customerRehearsal} from "../../../lib/pilot/customer-rehearsal";
import {creatorChoice} from "../../../lib/pilot/creator-choice";
import {creatorListPage} from "../../../lib/pilot/creator-list-page";
import {mac} from "../../../lib/pilot/ticket";
import {readLaunchSettings} from "../../../lib/env/launch-settings";

export async function GET(req:NextRequest){
  const host=req.headers.get("host")??"",gate=access(host);
  if(typeof gate==="string"||!customerRehearsal(process.env,host)||
    !signedIn(gate,"customer",req.cookies.get(cookieName(gate,"customer"))?.value))
    return new NextResponse(null,{status:404,headers:privateHeaders});
  const back=(path:string)=>NextResponse.redirect(new URL(path,(gate.local?"http://":"https://")+gate.host),
    {status:307,headers:{...privateHeaders,"Referrer-Policy":"no-referrer"}});
  try{
    const pin=runPin(process.env,host),names=req.nextUrl.searchParams.getAll("name");
    if(!pin||pin.card||names.length!==1||process.env.HD_CATALOG_TEST==="1"||readLaunchSettings(process.env).claimsPaused)return back("/");
    const source=await connected(host);
    const {terms}=await source.read();
    const {batch}=await source.store(false).load();
    const choice=creatorChoice(names[0],[{batch,city:terms.city}],Date.now(),mac);
    if(choice.kind==="redirect")return back(choice.path);
    const body=creatorListPage(choice.items);
    if(!body)return back("/");
    return new NextResponse(body,{status:200,headers:{...privateHeaders,
      "Content-Type":"text/html; charset=utf-8","Referrer-Policy":"no-referrer",
      "Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});

  }catch{return back("/");}
}
