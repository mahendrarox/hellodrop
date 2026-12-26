import {headers} from "next/headers";
import {localPublishing} from "../../../../lib/drops/local-publication";
import { notFound } from "next/navigation";
import { hostedStudio, setupAllowed } from "../../../../lib/simulation/setup-access";
import { Trial } from "./trial";
import { Setup } from "./setup";

export default async function SetupPage({searchParams}:{searchParams:Promise<{draft?:string;test?:string}>}) {
  if (!await setupAllowed()) notFound();
  const host=(await headers()).get("host")??"";
  // One explicitly selected private exercise. The existing Studio gate runs first.
  const {draft,test}=await searchParams;
  const env=process.env;
  const target=env.HELLODROP_ALLOW_SMS==="false" && !env.HD_STRIPE_TEST && !env.STRIPE_SECRET_KEY &&
    !env.HD_VERIFY_PILOT && !env.HD_TEST_WEBHOOK && (env.CLAIMS_PAUSED??"off")==="off" ? env.HD_STUDIO_TRIAL : undefined;
  if(test!==undefined){
    if(typeof draft!=="string" || typeof test!=="string" || !/^[1-9]\d{0,8}$/.test(test) ||
       target!==draft+":"+test)notFound();
    return <Trial key={target} id={draft} revision={Number(test)}/>;
  }
  return <Setup target={target} hosted={hostedStudio(process.env,host)} publishing={localPublishing(process.env,host)}/>;
}
