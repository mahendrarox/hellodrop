import {studioMarket} from "../../../../lib/drops/market";
import {headers} from "next/headers";
import {localPublishing} from "../../../../lib/drops/local-publication";
import { notFound } from "next/navigation";
import { hostedStudio, setupAllowed } from "../../../../lib/simulation/setup-access";
import {trialTarget,selectedTrial} from "../../../../lib/drops/studio-trial";
import { Trial } from "./trial";
import { Setup } from "./setup";

export default async function SetupPage({searchParams}:{searchParams:Promise<{draft?:string|string[];test?:string|string[]}>}) {
  if (!await setupAllowed()) notFound();
  const host=(await headers()).get("host")??"";
  // One explicitly selected private exercise. The existing Studio gate runs first.
  const {draft,test}=await searchParams;
  const target=studioMarket()?undefined:trialTarget(process.env);
  if(test!==undefined){
    const selected=selectedTrial(target,draft,test);
    if(!selected)notFound();
    return <Trial key={target} {...selected}/>;
  }
  return <Setup target={target} hosted={hostedStudio(process.env,host)||process.env.HD_MARKET_TEST==="1"&&process.env.HD_LOOPBACK_TEST==="1"} publishing={localPublishing(process.env,host)}/>;
}
