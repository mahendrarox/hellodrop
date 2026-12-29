import {headers} from "next/headers";
import {notFound} from "next/navigation";
import {publication} from "../../../lib/pilot/publications";
import {connected,runPin} from "../../../lib/pilot/studio-run";
import {Panel} from "../../pilot-panel";
import {requirePilot} from "../../../lib/pilot/page";
export default async function StudioPilot({searchParams}:{searchParams:Promise<{drop?:string|string[]}>}){
  await requirePilot("studio");
  if(process.env.HD_CATALOG_TEST==="1"){
    const entry=await publication((await headers()).get("host")??"",(await searchParams).drop,true);
    if(!entry)notFound();
    const {terms}=await entry.source.read();
    return <Panel key={entry.version} role="studio" card={{name:terms.name,seller:terms.restaurant,version:entry.version}}/>;
  }
  if(process.env.HD_STUDIO_STRIPE_RUN!==undefined){
    const host=(await headers()).get("host")??"";
    if(!runPin(process.env,host,true)?.card)notFound();
    const {terms}=await (await connected(host,true)).read();
    return <Panel role="studio" card={{name:terms.name,seller:terms.restaurant,version:process.env.HD_STUDIO_STRIPE_RUN}}/>;
  }
  return <Panel role="studio"/>;
}
