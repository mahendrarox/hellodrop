import {headers} from "next/headers";
import {localPublishing} from "../../../../lib/drops/local-publication";
import { notFound } from "next/navigation";
import { hostedStudio, setupAllowed } from "../../../../lib/simulation/setup-access";
import { Setup } from "./setup";

export default async function SetupPage() {
  if (!await setupAllowed()) notFound();
  const host=(await headers()).get("host")??"";
  return <Setup hosted={hostedStudio(process.env,host)} publishing={localPublishing(process.env,host)}/>;
}
