// #324 local pilot. No browser-provided creator ID, phone or timestamp can
// choose attribution. Only the trusted landing adapter can mint a proof.
import {createHash,createHmac,randomUUID,timingSafeEqual} from "node:crypto";
import {createCheckoutStore,type CheckoutClaim,type CheckoutStore} from "./checkout-store";
type Query=<T>(sql:string,values:unknown[])=>Promise<{rows:T[]}>;
export type Visitor={browser:string;session?:string};
type Navigation={path:string;channel:"instagram"|"facebook"|"tiktok"|"youtube"|"other";
  kind:"external-click"|"reload"|"internal"|"preview"|"prefetch"|"direct";userInitiated:boolean};
const hash=(session?:string)=>session?createHash("sha256").update(session).digest("hex"):null;
const route=/^\/@([a-z][a-z0-9_]{1,29})(?:\/([a-z0-9]+(?:-[a-z0-9]+)*))?$/;
export function creatorPilot(query:Query,key:Buffer,now=Date.now){
  if(key.length<32)throw Error("Missing navigation key");
  const sign=(value:string)=>createHmac("sha256",key).update(value).digest();
  // Server-only classification. A client JSON flag alone is never proof.
  function issue(visitor:Visitor,n:Navigation){
    if(n.kind!=="external-click"||!n.userInitiated||!route.test(n.path))return null;
    const encoded=Buffer.from(JSON.stringify({browser:visitor.browser,nonce:randomUUID(),path:n.path,channel:n.channel,at:now()})).toString("base64url");
    return encoded+"."+sign(encoded).toString("base64url");
  }
  async function arrive(visitor:Visitor,proof:string|null){
    if(!proof||proof.length>2048)return null;
    const [value,mac,...rest]=proof.split(".");
    if(!value||!mac||rest.length)return null;
    const given=Buffer.from(mac,"base64url");
    if(given.length!==32||!timingSafeEqual(sign(value),given))return null;
    const data=JSON.parse(Buffer.from(value,"base64url").toString("utf8"));
    const match=route.exec(data.path),age=now()-data.at;
    if(!match||age<0||age>=60000||visitor.browser!==data.browser)return null;
    const visit=(await query<{id:string|null}>("select hd_inventory.qualify_visit($1,$2,$3,$4,$5,$6) id",
      [visitor.browser,hash(visitor.session),data.nonce,match[1],match[2]??null,data.channel])).rows[0]?.id;
    if(!visit)return null;
    const attrs="; Path=/; HttpOnly; Secure; SameSite=Lax";
    return {visit,cookies:["__Host-hd-visitor="+visitor.browser+attrs+"; Max-Age=31536000",
      "__Host-hd-visit="+visit+attrs+"; Max-Age=86400"]};
  }
  function checkout(visitor:Visitor):CheckoutStore{
    return {...createCheckoutStore(query),async hold(r){
      if(r.browserId!==visitor.browser)throw Error("Visitor mismatch");
      const result=await query<CheckoutClaim>("select * from hd_inventory.take_pilot_hold($1,$2,$3,$4,$5,$6)",
        [r.runId,r.offerVersion,r.phone,visitor.browser,r.units,hash(visitor.session)]);
      if(result.rows.length!==1)throw Error("Missing checkout");
      return result.rows[0];
    }};
  }
  return {issue,arrive,checkout,
    async report(visitor:Visitor){
      return (await query<{report:CreatorReport}>("select hd_inventory.creator_report($1,$2) report",
        [visitor.browser,hash(visitor.session)])).rows[0].report;
    },
    async tag(visitor:Visitor,run:string,remove=false){
      return (await query<{tag:string|null}>("select hd_inventory.tag_drop($1,$2,$3,$4) tag",
        [visitor.browser,hash(visitor.session),run,remove])).rows[0].tag;
    }
  };
}
export type CreatorReport={opens:number;adjustments_cents:number;
  sources:{slug:string|null;channel:string;opens:number}[];
  earnings:{slug:string;name:string;area:string;state:string;claims:number;pickups:number;first_orders:number;cents:number}[];
  payments:{week_of:string;amount_cents:number}[]};
