import {maxPriceDollars} from "../drops/limits";
// One operator-pinned private staging offer. Decisions stay outside application logins.
import {settlementTerms} from "../drops/money-preview";
import {privatePath} from "../drops/private-path";
import type {EnvLike} from "../env/guards";
import {simulation} from "../simulation/config";
import {hostedRun,hostedCardOperator} from "../simulation/setup-access";
import {openRunConnection} from "../drops/staging-db";
import {retryable,uuid,type DraftConnection} from "../drops/studio-db";
import {closeTime,instant,readyOffer,localTime,decimal,type Draft} from "../drops/setup";
import {previewSlide} from "../drops/preview-slide";
import {customerRehearsal} from "./customer-rehearsal";
import {initial,type Batch,type Store} from "./run";

export function runPin(env:EnvLike,host:string,operator=false){
  const card=env.HD_STUDIO_STRIPE_RUN!==undefined;
  const allowed=operator?card&&hostedCardOperator(env,host):card?hostedRun(env,host):customerRehearsal(env,host);
  if(!allowed||env.LIVE_PAYMENTS!=="off"||env.HD_STUDIO_SETUP!=="1")return;
  const mode=simulation(env);
  if(mode==="pilot"){
    if(!card&&!hostedRun(env,host))return;
  }else if(mode!=="loopback"||!/^hd-test-[a-zA-Z0-9]{6}$/.test(env.HD_TEST_DIRECTORY??""))return;
  const pin=card?env.HD_STUDIO_STRIPE_RUN:env.HD_STUDIO_RUN;
  const [id,v]=pin?.split(":")??[];
  if(id&&uuid.test(id)&&v&&/^[1-9]\d{0,8}$/.test(v)&&pin===id+":"+v)return {id,revision:Number(v),...(card?{card:true}:{})};
}
type Pin=NonNullable<ReturnType<typeof runPin>>;
type Row={terms:Draft;approved_at:Date;is_current:boolean;generation:number;state:Partial<Batch>&{flexible?:boolean}};
const server=globalThis as typeof globalThis & {hdConnected?:()=>Promise<DraftConnection>};
async function start():Promise<DraftConnection>{
  if(simulation(process.env)==="loopback"){
    const name=process.env.HD_TEST_DIRECTORY!;
    if(!/^hd-test-[a-zA-Z0-9]{6}$/.test(name))throw Error("Test store unavailable");
    const [{PGlite},{tmpdir},{join}]=await Promise.all([
      import("@electric-sql/pglite"),import("node:os"),import("node:path")
    ]);
    const db=new PGlite(join(tmpdir(),name));
    await db.exec("SET ROLE hd_run_app");
    return db;
  }
  return openRunConnection();
}
export function runDatabase(){return (server.hdConnected??=retryable(start))();}
export async function connected(host:string,operator=false){
  const pin=runPin(process.env,host,operator);
  if(!pin)throw Error("Inactive");
  return studioRun(await runDatabase(),pin);
}

function approvedItem(d:Draft){
  if(!readyOffer(d))throw Error("Invalid approved offer");
  const {price,tax}=settlementTerms(d);
  return {price,tax,name:d.name,limit:Number(d.limit),seller:d.restaurant,
    address:d.address+", "+d.city,unit:d.unit,plural:d.plural,feeds:Number(d.feeds),
    contents:d.contents,contains:d.contains,poster:d.poster,video:d.video,occasion:d.occasion,...(d.format==="dine_in"?{dineIn:true as const}:{})};
}
// Old receipts do not depend on today's activation rules, phone format,
// commission, display copy, or media. Never invent a price or pickup time.
// Isolate an unreadable archive without deleting its stored orders.
function archive(h:Batch&{archivedTerms?:Draft}):Batch[]{
  const {archivedTerms:d,...past}=h;
  if(!Object.hasOwn(h,"archivedTerms"))return [past]; // 006/007 snapshots
  if(!d||![d.price,d.tax,d.feeds,d.start,d.end,d.date,d.name,d.restaurant,d.address,d.city,d.contents,d.unit,d.plural].every(
    v=>typeof v==="string"&&v.trim())||!Array.isArray(d.contains)||!d.contains.every(a=>typeof a==="string"))return [];
  const start=instant(d.date,d.start),end=instant(d.date,d.end),price=Number(d.price),rate=decimal(d.tax,100);
  if(start===null||end===null||end<=start||!Number.isInteger(price)||price<5||price>maxPriceDollars||rate===null||
     !["added","included"].includes(d.mode)||!Number.isInteger(+d.feeds)||+d.feeds<1||+d.feeds>999)return [];
  return [{...past,quantity:typeof d.stock==="string"&&Number.isSafeInteger(+d.stock)?+d.stock:0,pickupSlot:{start,end},
    practice:{price:price*100,tax:{rate,mode:d.mode},limit:typeof d.limit==="string"?+d.limit:0,name:d.name,seller:d.restaurant,
      address:d.address+", "+d.city,unit:d.unit,plural:d.plural,feeds:+d.feeds,contents:d.contents,
      contains:d.contains,poster:d.poster,video:d.video,occasion:d.occasion,...(d.format==="dine_in"?{dineIn:true as const}:{})}}];
}
export function studioRun(db:DraftConnection,{id,revision,card}:Pin){
  const args=[id,revision];
  async function read(){
    const row=(await db.query<Row>("SELECT * FROM hd_studio.test_snapshot($1,$2)",args)).rows[0];
    if(!row)throw Error("Unapproved");
    if(!!card!==(row.state.mode==="test")||card&&!row.state.flexible)throw Error("Wrong payment mode");
    const d=row.terms;
    // A general offer must be identified by the operator-only migration, never a client flag.
    if(!readyOffer(d)||row.state.flexible!==true&&(d.restaurant!=="Saffron Table"||d.city!=="Prosper"||
      d.name!=="Biryani Test Tray"||d.price!=="32"||d.mode!=="included"||d.limit!=="2"||d.stock!=="20"))
      throw Error("Unsupported offer");
    return row;
  }
  const store=(purchase:boolean,cancellation?:{buyer:string;id:string}):Store=>({
    async load(){
      const row=await read(),d=row.terms;
      const start=instant(d.date,d.start)!,end=instant(d.date,d.end)!;
      const history=row.state.history?.flatMap(archive);
      const batch:Batch={...initial(),...row.state,history,practice:row.state.flexible?approvedItem(d):undefined,
        messageTerms:{name:d.name,restaurant:d.restaurant,...(d.format==="dine_in"?{dineIn:true}:{})},version:id+":"+revision,quantity:+d.stock,
        confirmed:new Date(row.approved_at).getTime(),opened:localTime(d.opens)!,pickupSlot:{start,end},
        leadMinutes:(start-closeTime(d)!)/60000,paused:!row.is_current};
      return {batch,revision:row.generation};
    },
    async save(batch,expected){
      if(cancellation){
        const order=batch.orders.find(o=>o.id===cancellation.id&&o.buyer===cancellation.buyer);
        const refund=order?.customerRefund;
        if(card||purchase||!refund||order?.refund!==refund.at)throw Error("Invalid cancellation write");
        return (await db.query<{ok:boolean}>("SELECT hd_studio.cancel_test_order($1,$2,$3,$4,$5,$6,$7,$8) AS ok",
          [...args,expected,cancellation.id,cancellation.buyer,refund.at,refund.total,refund.tax])).rows[0].ok;
      }
      const {orders,misses,audit,rehearsalReset}=batch;
      const state=JSON.stringify(batch.mode==="test"?
        {orders,misses,audit,mode:batch.mode,lastCustomerSweep:batch.lastCustomerSweep,cancelled:batch.cancelled}:
        {orders,misses,audit,rehearsalReset,...(batch.practice?{
          sourceVisits:batch.sourceVisits,distribution:batch.distribution,attributionPolicy:batch.attributionPolicy
        }:{})});
      const sql="SELECT hd_studio.save_test($1,$2,$3,$4::text::jsonb,$5::text::boolean) AS ok";
      try{
        return (await db.query<{ok:boolean}>(sql,[...args,expected,state,String(purchase)])).rows[0].ok;
      }catch(error){
        // Both pinned and published offers compete for the same active codes.
        // Retry only that collision. Duplicate orders or payments must fail.
        const cause=error as {code?:string;constraint?:string;constraint_name?:string};
        if(cause?.code==="23505"&&(cause.constraint??cause.constraint_name)==="active_pickup_pkey")
          return false;
        throw error;
      }
    }
  });
  return {read,store,
    async customerCancellationReady(){
      return !card&&(await db.query<{ready:boolean}>("SELECT to_regprocedure('hd_studio.cancel_test_order(uuid,integer,integer,text,text,bigint,integer,integer)') IS NOT NULL AS ready",[])).rows[0]?.ready===true;
    },
    async media(which:string){
      if(!["poster","video"].includes(which))return;
      return (await db.query<{mime:string;bytes:Uint8Array}>("SELECT * FROM hd_studio.test_media($1,$2,$3)",[...args,which])).rows[0];
    },
    async card(direct:boolean,now=Date.now(),publishedOnly=false,catalogPack=false,practiceScheduled=false){
      const r=await read(),draft=r.terms;
      const opensAt=localTime(draft.opens)!,closesAt=closeTime(draft)!;
      const orders=(r.state.orders??[]).filter(o=>!o.refund);
      const taken=(paidOnly:boolean)=>orders.reduce((n,o)=>n+(o.paid||!paidOnly&&(o.stripe||o.expires>now)?o.units:0),0);
      // Explicit synthetic practice opt-in only: never bypass catalog Stripe mode.
      const openingWindow=practiceScheduled&&!card&&publishedOnly&&r.state.flexible&&r.is_current&&
        !r.state.cancelled&&!r.state.paused&&now<opensAt&&opensAt<closesAt&&taken(false)<+draft.stock
          ?{asOf:now,opensAt}:undefined;
      // Catalog grouping reads approved current siblings, including opening
      // and closed packs. It changes discovery only, never checkout eligibility.
      if(catalogPack&&(!card||!r.state.flexible||!r.is_current||r.state.cancelled||r.state.paused))return;
      if(!catalogPack&&publishedOnly&&(!r.state.flexible||!r.is_current||r.state.cancelled||
        now<opensAt&&!openingWindow||now>=instant(draft.date,draft.end)!||
        (!direct&&now>=closeTime(draft)!)))return;
      // Keep the approved card and its original media through pickup, even
      // after edits. The sale window and current revision gate purchases only.
      if(!direct&&(now<opensAt&&!openingWindow||now>=instant(draft.date,draft.end)!))return;
      const initialAvailability=(!r.is_current||r.state.paused)?"stopped":taken(true)>=+draft.stock?"sold_out":
        now<localTime(draft.opens)!||now>=closeTime(draft)!?"closed":taken(false)>=+draft.stock?"held":"open";
      if(!direct&&publishedOnly&&!openingWindow&&["sold_out","closed","stopped"].includes(initialAvailability))return;
      const slide=previewSlide({id,revision,draft});
      const {drop,run}=slide.drops[0];
      const media="/api/simulation?run=studio"+(r.state.flexible?"&version="+id+":"+revision:"")+"&media=";
      delete run.studioPreview;
      if(r.state.flexible){
        const {area,slug}=privatePath(draft.city,id,revision);
        const seller="studio-"+id;
        return {studioSeller:{
            restaurant:{...slide.restaurant,status:"active" as const,id:seller,slug:"studio"},
            area:{...slide.area,slug:area},cuisine:{...slide.cuisine,label:draft.cuisine??""}},
          drop:{...drop,id:slug,slug,restaurant_id:seller,status:"active" as const},
          run:{...run,...(openingWindow?{openingWindow}:{}),initialAvailability,drop_id:slug,id:"studio-"+id+"-"+revision,
            description:run.description+(draft.mode==="added"&&+draft.tax>0?" · Plus tax":" · Tax included"),
            poster_url:media+"poster",video_url:draft.video?media+"video":null,
            approved_at:new Date(r.approved_at).toISOString(),approved_by:"staging"}};
      }
      return {drop:{...drop,id:"biryani-test-tray",slug:"biryani-test-tray",restaurant_id:"saffron-table",status:"active" as const},
        run:{...run,id:"studio-"+id+"-"+revision,short_name:"Test Tray",drop_id:"biryani-test-tray",
          poster_url:media+"poster",video_url:draft.video?media+"video":null,
          approved_at:new Date(r.approved_at).toISOString(),approved_by:"staging"}};
    }
  };
}

// A slow optional lookup must not block unrelated offers. Never cache a card
// or approval. Suppress repeated connection attempts briefly after a failure.
export function optionalLookup(timeout=850,cooldown=10000){
  let retryAfter=0;
  return async function lookup<T>(read:()=>Promise<T>){
    if(Date.now()<retryAfter)return;
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
      return await Promise.race([read(),new Promise<never>((_,reject)=>{
        timer=setTimeout(()=>reject(Error("Feed lookup timeout")),timeout);
      })]);
    }catch{retryAfter=Date.now()+cooldown;return;}
    finally{clearTimeout(timer);}
  };
}
const discover=optionalLookup();
export function feedCard(host:string,direct:boolean){
  const read=async()=>(await connected(host)).card(direct);
  // The dedicated permalink must not silently redirect to a different offer.
  return direct||simulation(process.env)==="loopback"?read():discover(read);
}
