import {catalogNotice} from "../../../lib/pilot/catalog";
import {catalogScope} from "../../../lib/pilot/publications";
import {runDatabase,connected} from "../../../lib/pilot/studio-run";
import {gateway,studioTestGateway,ready} from "../../../lib/pilot/stripe";
import {pilotStore} from "../../../lib/pilot/store";
import {simulation} from "../../../lib/simulation/config";
export async function POST(req:Request){
  if(!ready(process.env)||simulation(process.env)!=="pilot"||req.headers.get("host")!=="staging-site.hellodrop.ai")
    return new Response(null,{status:404});
  const signature=req.headers.get("stripe-signature");
  if(!signature||!req.body||Number(req.headers.get("content-length"))>1000000)
    return new Response(null,{status:400});
  try{
    const bytes:Uint8Array[]=[];
    let size=0;
    const reader=req.body.getReader();
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      if((size+=value.byteLength)>1000000){await reader.cancel();return new Response(null,{status:413});}
      bytes.push(value);
    }
    if(process.env.HD_CATALOG_TEST==="1"){
      if(!catalogScope(process.env,req.headers.get("host")!))return new Response(null,{status:404});
      await catalogNotice(await runDatabase(),process.env,Buffer.concat(bytes),signature,fetch);
      return new Response(null,{status:200});
    }
    const provider=process.env.HD_STUDIO_STRIPE_RUN===undefined?gateway(pilotStore(),process.env):
      await studioTestGateway((await connected(req.headers.get("host")!)).store(false),process.env,fetch);
    await provider.receive(Buffer.concat(bytes),signature);
    return new Response(null,{status:200});
  }catch{return new Response(null,{status:400});}
}
