import {publication} from "../../../lib/pilot/publications";
import {simulation} from "../../../lib/simulation/config";
import {connected,runPin} from "../../../lib/pilot/studio-run";
import {privatePath} from "../../../lib/drops/private-path";
export async function GET(req:Request){
  if(simulation(process.env)!=="pilot"||process.env.HD_STRIPE_TEST!=="1"||
    req.headers.get("host")!=="staging-site.hellodrop.ai")return new Response(null,{status:404});
  let path="/prosper/saffron-table/biryani";
  if(process.env.HD_CATALOG_TEST==="1"){
    const targets=new URL(req.url).searchParams.getAll("drop");
    if(targets.length!==1)return new Response(null,{status:404});
    try{
      const selected=await publication(req.headers.get("host")!,targets[0]);
      if(!selected)return new Response(null,{status:404});
      const [id,v]=selected.version.split(":");
      const {terms}=await selected.source.read();
      path=privatePath(terms.city,id,Number(v)).path;
    }catch{return new Response(null,{status:503});}
  }else if(process.env.HD_STUDIO_STRIPE_RUN!==undefined){
    const host=req.headers.get("host")!,pin=runPin(process.env,host);
    if(!pin?.card)return new Response(null,{status:404});
    try{
      const {terms}=await (await connected(host)).read();
      path=privatePath(terms.city,pin.id,pin.revision).path;
    }catch{return new Response(null,{status:503});}
  }
  return new Response(null,{status:303,headers:{Location:path+"#checkout",
    "Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"}});
}
