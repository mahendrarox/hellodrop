import {studioMarket} from "../../../../lib/drops/market";
import {cookies,headers} from "next/headers";
import {localPublishing} from "../../../../lib/drops/local-publication";
import { notFound } from "next/navigation";
import { canPracticeSavedDraft, hostedStudio, setupAllowed } from "../../../../lib/simulation/setup-access";
import {trialTarget,selectedTrial,practiceSelection} from "../../../../lib/drops/studio-trial";
import { Trial } from "./trial";
import { Setup } from "./setup";

export default async function SetupPage({searchParams}:{searchParams:Promise<{draft?:string|string[];test?:string|string[];layout?:string|string[]}>}) {
  if (!await setupAllowed()) notFound();
  const host=(await headers()).get("host")??"";
  // Hosted practice requires the exact private Studio host and signed role.
  // Preserve the explicitly pinned loopback test, without a hosted fallback.
  const {draft,test,layout}=await searchParams;
  const jar=await cookies();
  const hosted=hostedStudio(process.env,host);
  const practice=canPracticeSavedDraft(process.env,host,name=>jar.get(name)?.value);
  const target=hosted||studioMarket()?undefined:trialTarget(process.env);
  if(test!==undefined){
    const selected=practice?practiceSelection(draft,test):selectedTrial(target,draft,test);
    if(!selected)notFound();
    // The existing authenticated, pinned loopback fixture can exercise the
    // same UI. This never changes selection or grants access to a draft.
    const pinnedLayout=!!target&&layout==="practice"&&process.env.HD_LOOPBACK_TEST==="1"&&
      !process.env.VERCEL_ENV&&/^127\.0\.0\.1:\d+$/.test(host);
    return <Trial key={selected.id+":"+selected.revision} {...selected} practice={practice||pinnedLayout}/>;
  }
  return <Setup target={target} practice={practice} hosted={hosted||process.env.HD_MARKET_TEST==="1"&&process.env.HD_LOOPBACK_TEST==="1"} publishing={localPublishing(process.env,host)}/>;
}
