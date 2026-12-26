import {headers} from "next/headers";
import {notFound} from "next/navigation";
import {requireStageRole} from "../../lib/simulation/page-access";
import {localPublishing} from "../../lib/drops/local-publication";
import {PublishedFeed} from "./published";

export default async function LocalFeed(){
  await requireStageRole("customer");
  if(!localPublishing(process.env,(await headers()).get("host")??""))notFound();
  return <PublishedFeed/>;
}
