import {revoke} from "../../lib/pilot/verify";
import {pilotStore} from "../../lib/pilot/store";
import {NextRequest,NextResponse} from "next/server";
import {access,accepts,cookieName,destination,home,issue,lifetime,signedIn,permits,privateHeaders,allRoles} from "../../lib/simulation/access";
import {loginPage} from "../../lib/simulation/login";

function reject(status:number){return new NextResponse(null,{status,headers:privateHeaders});}
function redirect(path:string){return new NextResponse(null,{status:303,headers:{...privateHeaders,Location:path}});}
export async function GET(req:NextRequest){
  const gate=access(req.headers.get("host")??"");
  if(typeof gate==="string")return reject(404);
  return loginPage("customer",home(gate),false,true);
}

// Secondary per-instance throttle. Security relies on random 160-bit codes,
// never a short PIN. Bound memory and avoid storing passwords.
const failures=new Map<string,number>();
let reset=0;
export async function POST(req:NextRequest){
  const gate=access(req.headers.get("host")??"");
  if(typeof gate==="string")return reject(404);
  const origin=(gate.local?"http://":"https://")+gate.host;
  if(req.headers.get("origin")!==origin||
    req.headers.get("content-type")?.split(";")[0]!=="application/x-www-form-urlencoded")return reject(403);
  if(Number(req.headers.get("content-length"))>1024)return reject(413);
  const text=await req.text();
  if(text.length>1024)return reject(413);
  const form=new URLSearchParams(text);
  const options={path:"/",secure:!gate.local,httpOnly:true,sameSite:"lax" as const};
  if(form.get("action")==="logout"){
    const session=req.cookies.get(cookieName(gate,"customer"))?.value;
    if(session&&process.env.HD_PILOT==="1"&&gate.host==="staging-site.hellodrop.ai"&&signedIn(gate,"customer",session)){
      try{
        await revoke(pilotStore(),process.env,session);
      }catch{return new NextResponse("Sign-out incomplete. Please retry.",{status:503,headers:privateHeaders});}
    }
    const res=redirect(home(gate));
    for(const role of allRoles)res.cookies.set(cookieName(gate,role),"",{...options,maxAge:0});
    if(!gate.local)for(const name of ["__Host-hd-recovery","__Host-hd-verified"])res.cookies.set(name,"",{...options,maxAge:0});
    res.cookies.set("hd-studio-buyer","",{...options,maxAge:0});
    if(!gate.local)res.cookies.set("__Host-hd-studio-buyer","",{...options,maxAge:0});
    res.cookies.set((gate.local?"":"__Host-")+"hd-pilot-buyer","",{...options,maxAge:0});
    res.cookies.set((gate.local?"hd-":"__Host-hd-")+"buyer","",{...options,maxAge:0});
    return res;
  }
  const next=form.get("next")??"";
  const role=destination(next);
  if(!role||!permits(gate,role))return reject(400);
  const now=Date.now();
  if(now>=reset){failures.clear();reset=now+60000;}
  const source=req.headers.get("x-vercel-forwarded-for")??"local";
  const attempts=failures.get(source)??0;
  if(attempts>=12)return reject(429);
  if(!accepts(gate,role,form.get("password")??"")){
    if(failures.size<2048||attempts)failures.set(source,attempts+1);
    return loginPage(role,next,true);
  }
  const res=redirect(next);
  res.cookies.set(cookieName(gate,role),issue(gate,role),{...options,maxAge:lifetime});
  return res;
}
