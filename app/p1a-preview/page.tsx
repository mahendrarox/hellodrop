import {exactArea} from "../../lib/drops/private-path";
import {generalCopy} from "../../lib/alerts/placement";
import {alertVisitor} from "../../lib/alerts/staging";
import {distantCity} from "../../lib/alerts/location";
import {dropTitle} from "../../lib/drops/occasion";
import {studioMarket} from "../../lib/drops/market";

import {nearCity,rank,resolveRestaurant} from "../../lib/feed/directory";
import {sampleCards} from "./directory-sample";
import {Market} from "./market";
import {PublicationRefresh} from "./publication-refresh";
import {marketCards} from "../../lib/pilot/publications";
import {connected,feedCard,runPin} from "../../lib/pilot/studio-run";
import {customerRehearsal} from "../../lib/pilot/customer-rehearsal";
import {requireStageRole} from "../../lib/simulation/page-access";
import {simulation} from "../../lib/simulation/config";
import {feedTestAllowed} from "../../lib/rehearsal/schema";
import {startingPlace} from "../../lib/feed/starting-place";
import type { Metadata } from "next";
import { findCity,RANGE_COOKIE } from "../../lib/feed/locations";
import { cookies,headers } from "next/headers";
import { AREA_COOKIE } from "../../lib/feed/sheets";
import { notFound,redirect } from "next/navigation";
import { fixtureKey,readPreview,type PreviewRequest } from "../../lib/feed/fixtures";
import { wholeDollars } from "../../lib/feed/face";
import { previewSettings,stagingPreviewAllowed } from "../../lib/feed/preview";
import { FixtureFeed } from "./face";

// Internal, staging-only target of the root preview rewrite. Never cached or
// indexed as a real offer, and never publishes a payment destination.
export const dynamic="force-dynamic";
type Props={searchParams:Promise<Record<string,string|string[]|undefined>>};
async function getView({searchParams}:Props) {
  if(!stagingPreviewAllowed(process.env))notFound();
  const q=await searchParams;
  let request:PreviewRequest;
  if(q.nearby==="1"){
    const jar=await cookies();
    request={kind:"nearby",place:startingPlace(jar.get(AREA_COOKIE)?.value,jar.get(RANGE_COOKIE)?.value,await headers())};
  }else if(typeof q.area==="string"){
    request={kind:"route",area:q.area,restaurant:typeof q.restaurant==="string"?q.restaurant:undefined,drop:typeof q.drop==="string"?q.drop:undefined};
  }else{
    const selected=q.fixture??q.p1a;
    if(selected==="area-last"){
      const saved=findCity((await cookies()).get(AREA_COOKIE)?.value);
      redirect("/"+(saved?.slug??"frisco"));
    }
    const key=fixtureKey(selected);if(!key)notFound();
    request={kind:"fixture",key};
  }
  const host=(await headers()).get("host")??"";
  const direct=request.kind==="route"&&(request.drop==="biryani-test-tray"||request.restaurant==="studio");
  if(request.kind!=="fixture"&&runPin(process.env,host)){
    await requireStageRole("customer");
    try{
      request.linked=await feedCard(host,direct);
    }catch{if(direct)notFound();}
  }
  if(direct&&request.kind==="route"&&(!request.linked||request.linked.drop.slug!==request.drop||
    (request.restaurant==="studio"&&request.linked.studioSeller?.area.slug!==request.area)))notFound();
  const resolved=readPreview(request);
  if(resolved.kind==="redirect")redirect(resolved.path);
  return {request,view:resolved.view};
}
export async function generateMetadata(props:Props):Promise<Metadata> {
  if(studioMarket())return {title:"HelloDrop",description:generalCopy.description,robots:{index:false,follow:false}};
  const {view}=await getView(props);
  if("nearby" in await props.searchParams)return {title:"Nearby Drops · HelloDrop",robots:{index:false,follow:false}};
  const slide=view.snapshot.slides[view.index];
  if(!slide)return {title:"HelloDrop · "+view.area.name,description:"No Drops near "+view.area.name+" right now",robots:{index:false,follow:false}};
  const {run}=slide.drops.find(d=>d.drop.id===view.selectedDrop)!;
  const title=dropTitle(run)+" at "+slide.restaurant.name;
  const description=wholeDollars(run.price_cents)+". Limited batch.";
  return {title,description,robots:{index:false,follow:false},openGraph:{title,description,images:[{url:run.poster_url.replace(/\.webp$/,"-og.jpg"),width:1200,height:630,alt:run.name}]}};
}
export default async function Preview(props:Props) {
  await requireStageRole("customer");
  if(studioMarket()){
    const q=await props.searchParams;
    const host=(await headers()).get("host")??"";
    if(q.fixture!==undefined||q.p1a!==undefined)notFound();
    const area=findCity(q.area);
    if(q.area!==undefined&&!area&&!(q.area==="other-city"&&q.restaurant==="studio"&&typeof q.drop==="string"&&/^drop-[a-f0-9-]{36}-[1-9]\d{0,8}$/.test(q.drop)))notFound();
    if(!q.area&&!q.restaurant&&!q.drop){
      const preferred=findCity((await cookies()).get(AREA_COOKIE)?.value);
      if(preferred)redirect("/"+preferred.slug);
    }
    if(q.sample!==undefined){
      if(q.sample!=="restaurants"||q.area!=="frisco"||q.drop!==undefined||q.restaurant!==undefined||
        host!=="staging-site.hellodrop.ai"||process.env.VERCEL_ENV!=="preview"||
        process.env.HELLODROP_ENV!=="staging"||process.env.HELLODROP_STAGING!=="1")notFound();
      return <Market sample cards={sampleCards(Date.now())} direct={false} settings={previewSettings(process.env)}/>;
    }
    const {joined,pass:hasPass}=await alertVisitor();
    const h=await headers(),answered=(await cookies()).get("hd-region")?.value==="local";
    const direct=q.restaurant!==undefined||q.drop!==undefined;
    // Shared exact links open the full food page; More info asks for itself.
    const friendly=direct&&q.info!=="1";
    const settings={...previewSettings(process.env),customerRehearsal:true,trial:"simulate" as const};
    const problem=(value:"failed"|"gone")=><Market hasPass={hasPass} joined={joined} cards={[]} settings={settings} direct={direct} problem={value}/>;
    if(process.env.HD_CATALOG_TEST==="1"){
      let cards;

      if(direct&&q.restaurant!=="studio"){
        if(!area||typeof q.restaurant!=="string"||q.drop!==undefined&&typeof q.drop!=="string")return problem("gone");
        try{
          const card=resolveRestaurant(await marketCards(host,area.slug,undefined,true),area.slug,q.restaurant,q.drop);
          if(!card)return <Market problem="gone" browseCity={area.name} hasPass={hasPass} joined={joined} cards={[]} settings={settings} direct/>;
          if(q.drop===undefined&&card.drops.every(d=>!Number.isFinite(rank(d))))return <Market joined={joined} hasPass={hasPass} direct settings={settings} cards={[]} browseCity={area.name} inactive={card.restaurant.name}/>;
          return <Market friendly direct catalog cards={[card]} hasPass={hasPass} joined={joined} settings={settings}/>;
        }catch{return problem("failed");}
      }
      if(direct&&(q.restaurant!=="studio"||typeof q.drop!=="string"||typeof q.area!=="string"))return problem("gone");
      try{cards=await marketCards(host,q.area,q.drop);}
      catch{return problem("failed");}
      if(direct&&!cards.length)return problem("gone");
      if(!direct&&area)cards=cards.filter(c=>nearCity(c,area));
      return <>{!direct&&<PublicationRefresh/>}<Market friendly={friendly} browseCity={area?.name} hasPass={hasPass} joined={joined} city={direct?undefined:distantCity(h,cards.map(c=>c.area.slug),answered)} cards={cards} direct={direct} catalog sourceTag={typeof q.hdsrc==="string"&&/^[a-f0-9]{64}$/.test(q.hdsrc)?q.hdsrc:undefined} settings={{...previewSettings(process.env),customerRehearsal:true,trial:"simulate"}}/></>;
    }
    let card;
    try{if(runPin(process.env,host))card=await (await connected(host)).card(direct,Date.now(),true,false,customerRehearsal(process.env,host));}
    catch{return problem("failed");}
    const pin=card?.studioSeller?[{...card.studioSeller,drops:[{run:card.run,drop:card.drop}]}]:[];
    if(direct&&area&&typeof q.restaurant==="string"&&q.restaurant!=="studio"){
      const match=q.drop===undefined||typeof q.drop==="string"?resolveRestaurant(pin,area.slug,q.restaurant,q.drop):undefined;
      if(!match)return <Market problem="gone" browseCity={area.name} hasPass={hasPass} joined={joined} cards={[]} settings={settings} direct/>;
      if(q.drop===undefined&&match.drops.every(d=>!Number.isFinite(rank(d))))return <Market joined={joined} hasPass={hasPass} direct settings={settings} cards={[]} browseCity={area.name} inactive={match.restaurant.name}/>;
      return <Market friendly direct cards={[match]} hasPass={hasPass} joined={joined} settings={settings}/>;
    }
    if(direct&&(!card?.studioSeller||q.restaurant!=="studio"||!exactArea(q.area,card.studioSeller.area.slug)||q.drop!==card.drop.slug))return problem("gone");
    const cards=direct||!area?pin:pin.filter(c=>nearCity(c,area));
    return <Market friendly={friendly} browseCity={area?.name} hasPass={hasPass} joined={joined} city={direct?undefined:distantCity(h,cards.map(c=>c.area.slug),answered)} cards={cards} direct={direct} settings={{...previewSettings(process.env),customerRehearsal:true,trial:"simulate"}}/>;
  }
  const {request,view}=await getView(props);
  // The browsing market can come from a saved choice or a shared link.
  // Neither tells us where the visitor is standing.
  const viewer=request.kind==="fixture"?undefined:
    request.kind==="nearby"&&request.place.source!=="saved"?request.place:
    startingPlace(null,null,await headers());
  const settings=previewSettings(process.env);
  settings.customerRehearsal=customerRehearsal(process.env,(await headers()).get("host")??"");
  const {via}=await props.searchParams;
  if(request.kind!=="fixture" && simulation(process.env)){
    settings.trial="simulate";
  }else if(request.kind!=="fixture" && process.env.HELLODROP_FEED_HOLD==="stripe-test" &&
    process.env.LIVE_PAYMENTS==="off" && process.env.HELLODROP_ALLOW_SMS==="false" &&
    process.env.CLAIMS_PAUSED==="off" && !process.env.VERCEL && !process.env.VERCEL_ENV){
    settings.trial="hold";
  }else if(request.kind!=="fixture" && feedTestAllowed(process.env)){
    if(via==="marco")settings.trial="marco";
    else if(via===undefined)settings.trial="invite";
  }
  return <FixtureFeed viewer={viewer} key={JSON.stringify(request)} request={request} initial={view} settings={settings}/>;
}
