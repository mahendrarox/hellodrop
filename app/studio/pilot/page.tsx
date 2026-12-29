import {headers} from "next/headers";
import {notFound} from "next/navigation";
import {connected,runPin} from "../../../lib/pilot/studio-run";
import {Panel} from "../../pilot-panel";
import {requirePilot} from "../../../lib/pilot/page";
export default async function StudioPilot(){
  await requirePilot("studio");
  if(process.env.HD_STUDIO_STRIPE_RUN!==undefined){
    const host=(await headers()).get("host")??"";
    if(!runPin(process.env,host,true)?.card)notFound();
    const {terms}=await (await connected(host,true)).read();
    return <Panel role="studio" card={{name:terms.name,seller:terms.restaurant,version:process.env.HD_STUDIO_STRIPE_RUN}}/>;
  }
  return <Panel role="studio"/>;
}
