import {saveRequest} from "../alerts/staging";
import {referral,referralCookie} from "../alerts/attribution";
import {pickupLookup} from "./pickup-directory";
import {catalogScope,publication,publications} from "./publications";
import {studioMarket} from "../drops/market";
import {timingSafeEqual} from "node:crypto";
import {customerRehearsal,rehearsalOffer} from "./customer-rehearsal";
import {studioTestGateway,gateway,ready,sweep} from "./stripe";
import {NextRequest,NextResponse} from "next/server";
import QRCode from "qrcode";
import {creatorCode,access,buyerCookie,cookieName,privateHeaders,signedIn,type Role} from "../simulation/access";
import {readLaunchSettings} from "../env/launch-settings";
import {isCreator,newId,run,type Input} from "./run";
import {mac,valid} from "./ticket";
import {connected,runPin} from "./studio-run";
import {pilotStore} from "./store";
import {creatorPath,testLinks,validateCampaign} from "./source-links";
import {testStatement} from "./test-statement";

const selection=(id:string,session:string,simulate:boolean,until=Date.now()+120000)=>{
  const data=id+"."+until;
  return data+"."+mac("pickup-selection:"+session+":"+simulate+":"+data);
};
function validSelection(value:unknown,id:unknown,session:string,simulate:boolean){
  if(typeof value!=="string"||typeof id!=="string"||!/^[-a-f0-9]{36}\.\d{13}\.[a-f0-9]{64}$/.test(value))return false;
  const [selected,until,signature]=value.split(".");
  return id===selected&&Number(until)>Date.now()&&Number(until)<=Date.now()+120000&&
    timingSafeEqual(Buffer.from(signature),Buffer.from(selection(id,session,simulate,Number(until)).split(".")[2]));
}
const reply=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:privateHeaders});
export async function pilotRequest(req:NextRequest){
  const g=access(req.headers.get("host")??"");
  if(typeof g==="string"||process.env.HD_PILOT!=="1")return reply({},404);
  if(req.headers.get("origin")!==(g.local?"http://":"https://")+g.host||
     req.headers.get("content-type")!=="application/json")return reply({},403);
  const runs=req.nextUrl.searchParams.getAll("run");
  const studioRun=runs.length===1&&runs[0]==="studio";
  const multi=process.env.HD_CATALOG_TEST==="1";
  const operator=multi?catalogScope(process.env,g.host,true):!!runPin(process.env,g.host,true);
  if(multi&&(!studioRun||!operator&&!catalogScope(process.env,g.host)))return reply({},404);
  if(!multi&&runs.length&&(!studioRun||!operator&&!runPin(process.env,g.host)))return reply({},404);
  const card=multi||process.env.HD_STUDIO_STRIPE_RUN!==undefined;
  if((card||studioMarket()&&process.env.HD_STUDIO_SETUP==="1")&&!studioRun)return reply({},404);
  const text=await req.text();
  if(text.length>1024)return reply({},413);
  let input:Input;
  try{input=JSON.parse(text);}catch{return reply({},400);}
  if(!input||typeof input.action!=="string")return reply({},400);
  const role:Role=input.action==="report"&&isCreator(input.id)?input.id:["staff","check","redeem","confirm","source-links","source-totals"].includes(input.action)||
    input.action==="report"&&input.id==="restaurant"?"restaurant":
    ["offer","hold","complete","visit","reset","customer-cancel"].includes(input.action)?"customer":"studio";
  if(card&&operator!==(role==="studio"))return reply({error:"access"},403);
  const session=req.cookies.get(cookieName(g,role))?.value;
  if(!session||!signedIn(g,role,session))return reply({error:"access"},403);
  if(input.action==="visit"&&(!isCreator(input.creator)||!valid(input.ticket,input.creator,session)))
    return reply({error:"expired"},409);
  const name=buyerCookie(g,studioRun);
  const cookie=req.cookies.get(name)?.value;
  const visitor=cookie&&/^[0-9a-f]{64}$/.test(cookie)?cookie:undefined;
  if(role==="customer"&&!visitor&&!["offer","visit"].includes(input.action))return reply({error:"retry"},409);
  const key=visitor??newId()+newId();
  // Capture the tick on the server even if inventory fails. A checkout
  // redirect must never race a separate browser enrollment request.
  const signup=studioRun&&input.action==="hold"&&input.nextDrop===true&&input.alertRequest
    ?saveRequest(req,{phone:input.phone,version:input.nextDropVersion,id:input.alertRequest,website:input.website}).catch(()=>null)
    :null;
  const purchase=(async()=>{
  try{
    const lookup=!multi?undefined:role==="restaurant"&&input.action==="check"?
      await pickupLookup(await publications(g.host),input):await publication(g.host,input.version,operator);
    if(lookup==="rate"||lookup==="ambiguous")return reply({error:lookup},409);
    const selected=Array.isArray(lookup)?lookup[0]:lookup;
    if(multi&&!selected)return reply({},404);
    const source=selected?.source??(studioRun?await connected(g.host,operator):undefined);
    if(studioMarket()&&source&&!card&&["hold","reset"].includes(input.action)&&!(await source.read()).state.flexible)
      return reply({error:"paused"},409);
    const buyer=mac((studioRun?"studio-buyer:":"buyer:")+key);
    const cancel=input.action==="customer-cancel";
    const customerCancellation=role==="customer"&&studioRun&&!card&&!multi&&!!source&&customerRehearsal(process.env,g.host)&&
      (input.action==="offer"||input.action==="complete"||input.action==="hold"||input.action==="reset"||cancel)&&await source.customerCancellationReady();
    if(cancel&&(!customerCancellation||typeof input.id!=="string"||!/^[-a-f0-9]{36}$/.test(input.id)))return reply({error:"access"},403);
    const store=selected?.store??(source?source.store(!card&&["hold","complete"].includes(input.action),cancel?{buyer,id:input.id!}:undefined):pilotStore());
    const provider=selected?await selected.payments(process.env,fetch):card?await studioTestGateway(store,process.env,fetch):!studioRun&&ready(process.env)?gateway(store,process.env):undefined;
    const rehearsal=card||customerRehearsal(process.env,g.host)&&!provider;
    const selectionSession=studioRun?"studio:"+(selected?.version??"")+session:session;
    const handover=rehearsal&&role==="restaurant"&&input.action==="redeem"&&
      validSelection(input.selection,input.id,selectionSession,input.simulatePickup===true);
    if(rehearsal&&role==="restaurant"&&input.action==="redeem"&&!handover&&(input.method!==undefined||input.selection!==undefined))
      return reply({error:"selection"},409);
    const bootstrap=process.env.HD_CUSTOMER_REHEARSAL_BOOTSTRAP_VERSION;
    const synthetic=studioRun&&!card&&!multi&&source&&rehearsal&&!provider&&customerRehearsal(process.env,g.host);
    if(input.action==="source-links"||input.action==="source-totals"){
      if(!synthetic||!source||role!=="restaurant")return reply({},404);
      const {batch}=await store.load();
      if(!batch.practice||batch.mode||input.version!==batch.version)return reply({},404);
      const {terms}=await source.read();
      const now=Date.now();
      if(input.action==="source-links"){
        if(!batch.opened||batch.opened>now||batch.paused||batch.cancelled||!batch.pickupSlot||
          now>=batch.pickupSlot.start-(batch.leadMinutes??240)*60000||readLaunchSettings(process.env).claimsPaused)
          return reply({links:[]});
        return reply({links:testLinks(batch,terms.city,now,mac).map(link=>{
          const s=link.source;
          return s.kind==="influencer"&&isCreator(s.creatorId)?
            {source:s,path:creatorPath(batch.version,s.creatorId)}:link;
        })});
      }
      // Only aggregates for this authenticated pinned restaurant. Never
      // disclose buyer IDs, order IDs, creator rates or ledger internals.
      const {report}=testStatement(batch,terms,now);
      return reply({simulated:true,report});
    }
    let reportingArrival;
    if(synthetic&&role==="customer"&&input.action==="offer"&&input.sourceToken!==undefined){
      const {batch}=await store.load();
      if(batch.practice&&input.version===batch.version)
        reportingArrival=validateCampaign(batch,input.sourceToken,Date.now(),mac);
    }
    const actor={role,studioRun,buyer,customerCancellation,reportingArrival,
      messagePreview:studioRun&&rehearsal&&process.env.HD_SMS_PREVIEW==="1"&&process.env.HELLODROP_ALLOW_SMS==="false",
      paused:readLaunchSettings(process.env).claimsPaused,stripe:!!provider,rehearsal,handover,
      fixtureBootstrapVersion:rehearsal&&/^[a-f0-9]{32}$/.test(bootstrap??"")?bootstrap:undefined};
    if(provider&&input.action==="complete"){
      if(!input.id||card&&(input.version!==(selected?.version??process.env.HD_STUDIO_STRIPE_RUN)||actor.paused))return reply({error:"input"},400);
      const own=(await store.load()).batch.orders.find(o=>o.id===input.id&&o.buyer===buyer&&!o.paid);
      if(!own)return reply({error:"expired"},409);
      const redirect=await provider.sync(own.id,buyer);
      return redirect?reply({redirect}):reply({error:"retry"},409);
    }
    // A return is a hint only. Only reconcile this signed-in browser's
    // existing session. The gateway still requires provider payment evidence.
    if(card&&provider&&input.action==="offer"&&input.checkReturn===true&&visitor){
      const held=(await store.load()).batch.orders.find(o=>o.buyer===buyer&&!o.paid&&o.stripe?.session);
      if(held){
        try{await provider.sync(held.id,buyer);}catch{/* Keep pending until recovery or signed notice. */}
      }
    }
    if(Array.isArray(lookup)){
      // Revalidate every phone match on its own publication. The signature
      // binds selection to that revision, this staff session and simulation.
      const matches=[];
      let failure;
      for(const entry of lookup){
        const checked=await run(entry.store,actor,{...input,version:entry.version});
        if("error" in checked){
          if(checked.error==="rate")return reply(checked,409);
          failure??=checked;
          continue;
        }
        if("matches" in checked&&checked.matches){
          for(const row of checked.matches){
            if("id" in row&&typeof row.id==="string")matches.push({...row,version:entry.version,
              selection:selection(row.id,"studio:"+entry.version+session,input.simulatePickup===true)});
          }
        }
      }
      return matches.length?reply({matches}):reply(failure??{error:"invalid"},409);
    }
    let result=await run(store,actor,input);
    if("error" in result)return reply(result,409);
    if(!card&&role==="studio"&&input.action==="report"&&input.id==="codes")
      return reply({maya:creatorCode(g.key,"maya"),leo:creatorCode(g.key,"leo")});
    if(provider){
      if(input.action==="hold"&&"own" in result&&result.own){
        const redirect=await provider.sync(result.own.id,buyer);
        if(redirect)return reply({redirect});
        return reply({error:"retry"},409);
      }
      if(card&&role==="studio"&&input.id&&["refund","retry-refund"].includes(input.action)){
        try{await provider.sync(input.id);}catch{/* Keep the obligation visible for reconciliation. */}
        result=await run(store,actor,{action:"report"});
        if("error" in result)return reply(result,409);
      }else if(input.action==="offer"||role==="studio"){
        if(await sweep(store,provider.sync,role==="customer")){
          result=await run(store,actor,role==="studio"?{action:"report"}:{action:"offer"});
          if("error" in result)return reply(result,409);
        }
      }
    }
    if(rehearsal&&role==="restaurant"&&input.action==="check"){
      const sign=<T extends {id:string}>(row:T)=>({...row,...(selected?{version:selected.version}:{}),selection:selection(row.id,selectionSession,input.simulatePickup===true)});
      if("matches" in result&&result.matches)return reply({matches:result.matches.filter(row=>"id" in row&&typeof row.id==="string").map(row=>sign(row as typeof row & {id:string}))});
      if("id" in result&&typeof result.id==="string")return reply(sign(result as typeof result & {id:string}));
    }
    const addQr=async<T extends {code:string;used?:string|null;expired?:boolean}>(receipt:T)=>({...receipt,qr:receipt.used||receipt.expired?"":await QRCode.toDataURL(
      "HD1:"+receipt.code,{width:480,margin:4,errorCorrectionLevel:"H"})});
    const receipt="receipt" in result?result.receipt:null;
    const previous=rehearsal&&"previousPasses" in result&&result.previousPasses?
      await Promise.all(result.previousPasses.filter(row=>row!==null).map(addQr)):undefined;
    const d=source&&previous?(await source.read()).terms:undefined;
    const details=d?{name:d.name,restaurant:d.restaurant,city:d.city,contents:d.contents.split("\n"),
      address:d.address+", "+d.city+", TX (test address)"}:rehearsalOffer;
    const res=reply({...result,...(receipt?{receipt:await addQr(receipt)}:{}),
      ...(previous?{previousPasses:previous,details}:{})});
    if(studioRun&&input.action==="visit"&&isCreator(input.creator)&&"accepted" in result&&result.accepted)
      res.cookies.set(referralCookie(g.local),referral(input.creator,key),{httpOnly:true,sameSite:"lax",secure:!g.local,path:"/",maxAge:86400});
    if(role==="customer"&&!visitor)res.cookies.set(name,key,{httpOnly:true,sameSite:"lax",secure:!g.local,path:"/",maxAge:2592000});
    return res;
  }catch{return reply({error:"retry"},503);}
  })();
  const response=await purchase;
  if(signup){
    // A missing consent migration, timeout or rejected save must not reject a payment.
    let timeout:ReturnType<typeof setTimeout>|undefined;
    const saved=await Promise.race([signup,new Promise<null>(resolve=>{timeout=setTimeout(()=>resolve(null),1800)})]);
    clearTimeout(timeout);
    if(saved?.ok){
      for(const cookie of saved.cookies.getAll())response.cookies.set(cookie);
      response.headers.set("X-HD-Alert","saved");
    }
  }
  return response;
}
