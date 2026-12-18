import {randomUUID,randomBytes,createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {creatorPilot,type Visitor} from "../../lib/commerce/creator";
import {createPassStore,createMockPassAuth} from "../../lib/commerce/private-pass";
import {fixture} from "./cashier";
type Query=<T=Record<string,unknown>>(s:string,p?:unknown[])=>Promise<{rows:T[]}>;
export type Buyer=Visitor&{phone:string};
export type Partner=Buyer&{id:string;handle:string};
export type Run={id:string;version:string};
export const digest=(v:Visitor)=>createHash("sha256").update(v.session!).digest("hex");
export function creatorFixture(q:Query,exec:(sql:string)=>Promise<unknown>){
  const f=fixture(q,exec);
  const outbox=new Map<string,{phone:string;code:string}>();
  const auth=createMockPassAuth(createPassStore(q),randomBytes(32),outbox);
  const pilot=creatorPilot(q,randomBytes(32));
  let phoneSeq=2000;
  const rawBuyer=()=>({browser:randomUUID(),phone:"+1214555"+String(++phoneSeq)});
  async function verified(b:Buyer=rawBuyer()):Promise<Buyer>{
    await q("insert into hd_inventory.customers(phone) values($1) on conflict do nothing",[b.phone]);
    const id=await auth.begin(b.browser,b.phone);
    const session=await auth.verify(id,b.browser,outbox.get(id)!.code);
    if(!session)throw Error("Synthetic sign-in failed");
    return {...b,session};
  }
  async function partner(handle:string,active=true){
    const b=await verified();
    const id=(await q<{id:string}>("select hd_inventory.creator_apply($1,$2,$3,$3,$3,true,'pilot-v1') id",
      [b.browser,digest(b),handle])).rows[0].id;
    if(active)await q("select hd_inventory.review_creator($1,$2,'active',array['dfw'])",[f.admin,id]);
    return {...b,handle,id};
  }
  async function offer(owner=f.seller,quantity=20){
    const r=await f.run(quantity,owner);
    await q("select hd_inventory.publish_creator_rates($1,$2,125)",[f.admin,r.id]);
    return r;
  }
  const click=async(b:Visitor,p:Partner,r?:Run)=>pilot.arrive(b,pilot.issue(b,{path:"/@"+p.handle+(r?"/demo-"+r.id:""),
    kind:"external-click",userInitiated:true,channel:"instagram"}));
  const hold=(b:Buyer,r:Run,n=1)=>pilot.checkout(b).hold({browserId:b.browser,phone:b.phone,runId:r.id,offerVersion:r.version,units:n});
  const review=(id:string,action="reconcile")=>q("select hd_inventory.review_earning($1,$2,$3,'synthetic evidence')",[f.admin,id,action]);
  const init=async()=>{
    await f.init();
    await exec("begin;"+readFileSync("db/candidates/005_creator_pilot.sql","utf8")+"commit;");
    await exec(`insert into hd_inventory.areas(slug,name,time_zone) values('frisco','Frisco','America/Chicago');
      insert into hd_inventory.creator_markets select id,'dfw' from hd_inventory.areas;
      update hd_inventory.restaurants set area_id=(select id from hd_inventory.areas where slug='frisco') where id='${f.other}';`);
  };
  return {...f,init,pilot,partner,offer,verified,rawBuyer,click,hold,review};
}
