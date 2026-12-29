import {access,buyerCookie} from "../../lib/simulation/access";
import {studioMarket} from "../../lib/drops/market";
import {runPin} from "../../lib/pilot/studio-run";
import {PickupPass} from "../p1a-preview/reservation";
import {passLibrary} from "../../lib/pilot/pass-library";
import {cookies,headers} from "next/headers";
import {PassesOnly} from "../p1a-preview/market";
import {notFound} from "next/navigation";
import {enabled} from "../../lib/pilot/verify";
import {requirePilot} from "../../lib/pilot/page";
import {MyPasses} from "./passes";
export default async function Passes(){
  await requirePilot("customer");
  if(studioMarket()){
    if(process.env.HD_CATALOG_TEST==="1"){
      let cards;
      const host=(await headers()).get("host")??"";
      try{cards=await passLibrary(host,(await cookies()).get(buyerCookie(access(host),true))?.value);}
      catch{return <p role="alert">Couldn’t load your passes. Reload to try again.</p>;}
      return <main style={{margin:"auto",maxWidth:470,padding:20}}>
        <a href="/prosper">Back to Drops</a><h1>My passes</h1>
        {!cards.length&&<p>No passes on this device.</p>}
        {cards.map(({offer,receipt},i)=><PickupPass key={i} offer={offer} receipt={receipt}/>)}
      </main>;
    }
    const pin=runPin(process.env,(await headers()).get("host")??"");
    return pin?<PassesOnly run={"studio-"+pin.id+"-"+pin.revision}/>:<p>No passes available.</p>;
  }
  if(!enabled(process.env))notFound();
  return <MyPasses/>;
}
