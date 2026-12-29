import {studioMarket} from "../../lib/drops/market";
import {runPin} from "../../lib/pilot/studio-run";
import {headers} from "next/headers";
import {PassesOnly} from "../p1a-preview/market";
import {notFound} from "next/navigation";
import {enabled} from "../../lib/pilot/verify";
import {requirePilot} from "../../lib/pilot/page";
import {MyPasses} from "./passes";
export default async function Passes(){
  await requirePilot("customer");
  if(studioMarket()){
    const pin=runPin(process.env,(await headers()).get("host")??"");
    return pin?<PassesOnly run={"studio-"+pin.id+"-"+pin.revision}/>:<p>No passes available.</p>;
  }
  if(!enabled(process.env))notFound();
  return <MyPasses/>;
}
