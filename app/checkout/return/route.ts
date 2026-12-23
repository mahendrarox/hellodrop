import {simulation} from "../../../lib/simulation/config";
export function GET(req:Request){
  if(simulation(process.env)!=="pilot"||process.env.HD_STRIPE_TEST!=="1"||
    req.headers.get("host")!=="staging-site.hellodrop.ai")return new Response(null,{status:404});
  return new Response(null,{status:303,headers:{Location:"/prosper/saffron-table/biryani#checkout",
    "Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"}});
}
