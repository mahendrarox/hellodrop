import {headers} from "next/headers";
import {notFound} from "next/navigation";
import {requireStageRole} from "../../../lib/simulation/page-access";
import {localPublishing} from "../../../lib/drops/local-publication";
import {Review} from "./review";

export default async function ReviewPage(){
  await requireStageRole("restaurant");
  if(!localPublishing(process.env,(await headers()).get("host")??""))notFound();
  return <Review/>;
}
