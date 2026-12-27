import type {NextRequest} from "next/server";
import {studioDatabase,uuid,type Decision,type Offer} from "../../../lib/drops/studio-db";
import {serveMedia} from "../../../lib/drops/serve-media";
import {localPublishing,isFounder} from "../../../lib/drops/local-publication";
import {closeTime,localTime} from "../../../lib/drops/setup";
import {newDropText} from "../../../lib/drops/occasion";
import {previewSlide} from "../../../lib/drops/preview-slide";
import {access,cookieName,privateHeaders,signedIn} from "../../../lib/simulation/access";
import {localDraftRequest} from "../../../lib/simulation/setup-access";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:privateHeaders});

function authorized(req:NextRequest){
  const host=req.headers.get("host")??"";
  const role=req.nextUrl.searchParams.get("role");
  if(role!=="restaurant"&&role!=="customer"&&role!=="studio")return;
  if(!localPublishing(process.env,host)||!localDraftRequest(process.env,host,req.method,req.headers.get("origin")))return;
  const gate=access(host);
  if(typeof gate==="object"&&gate.local&&signedIn(gate,role,req.cookies.get(cookieName(gate,role))?.value))return role;
}

function approvedText(row:Offer){
  return row.sent_at&&row.confirmed_at&&row.approved_at
    ?newDropText(row.draft.name,row.draft.occasion,"[Drop link]"):null;
}
function visible(row:Offer,now:number){
  return row.sent_at&&row.confirmed_at&&row.approved_at&&localTime(row.draft.opens)!<=now&&now<closeTime(row.draft)!;
}

export async function GET(req:NextRequest){
  const role=authorized(req);
  if(!role)return json(null,403);
  try{
    const db=await studioDatabase();
    const offers=await db.offers(process.env.HD_LOCAL_RESTAURANT!);
    const params=req.nextUrl.searchParams;
    if(role==="studio"){
      const row=offers.find(o=>o.id===params.get("id")&&String(o.revision)===params.get("revision"));
      if(!row)return json(null,409);
      // Local synthetic outbox, derived from the same approved current_offer
      // as the feed. No recipients, delivery provider or write to an SMS queue.
      const body=approvedText(row);
      const outbox=body?[{revision:row.revision,body}]:[];
      return json({sent:!!row.sent_at,confirmed:!!row.confirmed_at,published:!!row.approved_at,outbox});
    }
    const now=Date.now();
    if(role==="restaurant"&&!params.has("media")){
      // Approved text stays reviewable outside the ordering window. Media
      // and the customer feed retain their original time and role gates.
      return json(offers.filter(o=>o.sent_at&&(approvedText(o)||now<closeTime(o.draft)!)).map(o=>{
        const preview={id:o.id,revision:o.revision,text:approvedText(o)};
        if(now>=closeTime(o.draft)!)return preview;
        return {...preview,draft:o.draft,confirmed:!!o.confirmed_at,published:!!o.approved_at};
      }));
    }
    const allowed=offers.filter(o=>role==="customer"?visible(o,now):o.sent_at&&now<closeTime(o.draft)!);
    const media=params.get("media");
    if(media!==null){
      if(!uuid.test(media)||!allowed.some(o=>o.draft.poster===media||o.draft.video===media))return json(null,404);
      const item=await db.media(media);
      return item?serveMedia(req,item):json(null,404);
    }
    if(role!=="customer")return json(null,403);
    // Project the public fields server-side. No draft or commercial terms go to the feed.
    return json(allowed.map(row=>{
      const slide=previewSlide(row);
      const {drop,run}=slide.drops[0];
      slide.restaurant.status="active";
      drop.status="active";
      run.approved_at=row.approved_at!.toISOString();
      run.approved_by="founder";
      const path="/api/local-drops?role=customer&media=";
      run.poster_url=path+row.draft.poster;
      run.video_url=row.draft.video?path+row.draft.video:null;
      return slide;
    }));
  }catch{return json(null,503);}
}

export async function POST(req:NextRequest){
  const role=authorized(req);
  if(!role||role==="customer")return json(null,403);
  const length=Number(req.headers.get("content-length"));
  if(req.headers.get("content-type")!=="application/json"||!(length>0&&length<=2048))return json(null,400);
  const input=await req.json().catch(()=>null);
  if(!input||typeof input.id!=="string"||!uuid.test(input.id)||!Number.isSafeInteger(input.revision)||
      input.revision<1||input.revision>2147483647)return json(null,400);
  const action:Decision=input.action;
  if(role==="restaurant"?action!=="confirm":action!=="submit"&&action!=="publish")return json(null,403);
  if(action==="publish"&&!isFounder(process.env,input.code))return json(null,403);
  try{
    const db=await studioDatabase();
    await db.decide(process.env.HD_LOCAL_RESTAURANT!,input.id,input.revision,action);
    return json({ok:true});
  }catch(e){
    if(e instanceof Error&&e.message.includes("This Drop changed"))return json(null,409);
    if(e instanceof Error&&e.message.includes("Missing approval"))return json(null,409);
    if(e instanceof Error&&e.message.includes("Invalid offer"))return json(null,422);
    return json(null,503);
  }
}
