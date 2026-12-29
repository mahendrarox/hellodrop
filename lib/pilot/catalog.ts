import {verifyCheckoutSignal} from "../commerce/payment-pass-candidate";
import {uuid,type DraftConnection} from "../drops/studio-db";
import type {EnvLike} from "../env/guards";
import {studioRun} from "./studio-run";
import {ready,studioTestGateway} from "./stripe";
import type {Store} from "./run";

type Published={id:string;version:number;selling:boolean};
// Use only a revision read back from the database. A browser reference
// cannot choose a provider, approve a Drop or override the price.
function resolve(db:DraftConnection,entry:Pick<Published,"id"|"version">){
  if(!uuid.test(entry.id)||!Number.isSafeInteger(entry.version)||entry.version<1)throw Error("Invalid publication");
  const pin={id:entry.id,revision:entry.version,card:true};
  const source=studioRun(db,pin);
  const base=source.store(false);
  const store:Store={load:base.load,async save(batch,expected){
    try{return await base.save(batch,expected);}
    catch(e){
      const cause=e as {code?:string;constraint?:string;constraint_name?:string};
      if(cause.code==="23505"&&(cause.constraint??cause.constraint_name)==="active_pickup_pkey")
        return false; // The hold loop can retry before any call to Stripe.
      throw e;
    }
  }};
  const version=entry.id+":"+entry.version;
  return {version,store,source,payments(env:EnvLike,request:typeof fetch,clock=Date.now){
    requireCatalog(env);
    // Bind the existing single-offer adapter per request. No process-wide changes.
    return studioTestGateway(store,{...env,HD_STUDIO_STRIPE_RUN:version},request,clock);
  }};
}
function requireCatalog(env:EnvLike){
  if(!ready(env)||env.HD_CATALOG_TEST!=="1"||env.HELLODROP_ALLOW_SMS!=="false"||
    ["HD_STUDIO_STRIPE_RUN","HD_STUDIO_RUN","HD_CUSTOMER_REHEARSAL_V2","HD_VERIFY_PILOT","HD_SMS_PREVIEW",
      "HD_CUSTOMER_REHEARSAL_BOOTSTRAP_VERSION"].some(name=>env[name]!==undefined))
    throw Error("Wrong test scope");
}
export async function catalog(db:DraftConnection){
  const list=(await db.query<Published>("select * from hd_studio.market_versions()",[])).rows;
  return list.map(row=>({...resolve(db,row),selling:row.selling}));
}
export async function catalogNotice(db:DraftConnection,env:EnvLike,raw:Buffer,signature:string,request:typeof fetch,clock=Date.now){
  requireCatalog(env);
  const event=verifyCheckoutSignal(env,env.HD_TEST_WEBHOOK!,raw,signature,clock());
  if(!event)return;
  const rows=(await db.query<Pick<Published,"id"|"version">>(
    "select * from hd_studio.checkout_target($1)",[event.sessionId])).rows;
  if(rows.length!==1)throw Error("Unmatched payment");
  const gateway=await resolve(db,rows[0]).payments(env,request,clock);
  await gateway.receive(raw,signature);
}
