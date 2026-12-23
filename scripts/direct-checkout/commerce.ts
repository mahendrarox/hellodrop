import {randomUUID} from "node:crypto";
import {paymentCandidate, recoverPaymentEvidence} from "../../lib/commerce/payment-pass-candidate";
import {sqlCheckoutCandidate, type SqlCandidateConnection} from "../../lib/commerce/sql-checkout-store-candidate";
import {startTestCheckout, recoverTestCheckout, stripeTestProvider, type HeldClaim} from "../../lib/commerce/test-checkout-candidate";
import {type PrivatePass, privatePassQr, validPassToken} from "../../lib/commerce/private-pass";
import {Refusal, type Offer} from "../../lib/commerce/direct-checkout";
import type {disposableCheckout} from "./database";

type Cluster=Awaited<ReturnType<typeof disposableCheckout>>;
type State={claim:HeldClaim|null;pass:PrivatePass|null;status:string};
export type CheckoutOffer=Offer & {claimWindow?:import("../../lib/feed/window").ClaimWindow;receipt?:{code:string;units:number;qr:string};problem?:boolean;closed?:boolean};

// The candidate adapters use a fixed set of SQL templates. Encode all values
// as hex on stdin, outside psql meta-command syntax, never as shell arguments.
function connection(db:Cluster,login:"test_checkout"|"test_worker"):SqlCandidateConnection{
  return {async query(sql,args=[]){
    const statement=sql.replace(/\$(\d+)/g,(_,i)=>{
      const value=args[Number(i)-1];
      if(value===null)return "NULL";
      if(typeof value==="number"&&Number.isSafeInteger(value))return String(value);
      if(typeof value!=="string")throw Error("Invalid parameter");
      const literal="convert_from(decode('"+Buffer.from(value).toString("hex")+"','hex'),'UTF8')";
      const uuid=(sql.includes("reserve_test_hold")&&(i==="1"||i==="4"))||
        (i==="1"&&/attach_test_session|release_expired_test_session|preview_state|preview_work/.test(sql));
      return literal+(uuid?"::uuid":"");
    });
    const raw=await db.fixtureSql("select coalesce(json_agg(row_to_json(t)), '[]') from ("+statement+") t;",login);
    return {rows:JSON.parse(raw)};
  }};
}

export function commerce(db:Cluster,env:Record<string,string|undefined>,site:string,stopAt:number,request:typeof fetch=fetch){
  const worker=connection(db,"test_worker");
  const store=sqlCheckoutCandidate(connection(db,"test_checkout"),worker);
  const payments=paymentCandidate(worker);
  const provider=stripeTestProvider(env,site,request);
  const state=async(hash:string)=>(await worker.query("select hd_inventory.preview_state($1,$2) value",[db.run,hash])).rows[0].value as State|null;
  const closed=()=>Date.now()+420000>=stopAt;
  async function resolve(claim:HeldClaim){
    const result=await recoverTestCheckout(env,claim,store,provider,Date.now());
    if(result==="paid_pending"){
      // Missing references are reattached by recoverTestCheckout. Read on the
      // next sweep instead of trusting a redirect or a client session ID.
      if(claim.sessionId)await recoverPaymentEvidence(env,claim,claim.sessionId,payments,request);
    }
  }
  const active=new Set<string>();
  async function sweep(){
    const rows=(await worker.query("select hd_inventory.preview_work($1) claim",[db.run])).rows;
    await Promise.all(rows.map(async row=>{
      const claim=row.claim as HeldClaim;
      if(active.has(claim.id)||(!claim.sessionId&&Date.now()-Date.parse(claim.createdAt)<20000))return;
      active.add(claim.id);
      try{await resolve(claim);}catch{console.warn("Retrying test payment verification");}
      finally{active.delete(claim.id);}
    }));
  }
  async function read(hash:string):Promise<CheckoutOffer|null>{
    const current=await state(hash);
    const offer=await db.store.read(hash);
    if(!offer)return null;
    const pass=current?.pass;
    if(pass?.available)return {...offer,own:null,receipt:{code:pass.code,units:pass.units,qr:await privatePassQr(site,pass.token)}};
    return {...offer,claimWindow:{asOf:Date.now(),closesAt:stopAt-420000},closed:closed(),problem:!!current&&current.status!=="held"};
  }
  async function pay(hash:string,input?:{phone:string;units:number}){
    const current=await state(hash);
    if(current){
      const c=current.claim;
      if(!c||Date.parse(c.expiresAt)<=Date.now()||!c.sessionId||input)throw new Refusal("retry");
      const live=await provider.retrieve(c);
      if(live.status!=="open"||live.paymentStatus!=="unpaid"||!live.url||Date.parse(c.expiresAt)<=Date.now())throw new Refusal("retry");
      return live.url;
    }
    if(!input||closed())throw new Refusal("retry");
    return startTestCheckout(env,{runId:db.run,browserHash:hash,requestId:randomUUID(),...input},store,provider);
  }
  async function lookup(token:string){
    if(!validPassToken(token))return null;
    const pass=await payments.pass(token) as PrivatePass|null;
    return pass?.available?pass:null;
  }
  return {read,pay,lookup,sweep};
}
