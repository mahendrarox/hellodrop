import {findCity} from "../feed/locations";
import {createHash, createHmac, timingSafeEqual} from "node:crypto";
import type {EnvLike} from "../env/guards";
import {simulation} from "./config";

export const roles=["customer","restaurant","studio"] as const;
export type Role=typeof roles[number]|"maya"|"leo";
export const allRoles=[...roles,"maya","leo"] as const;
export const lifetime=30*24*60*60;
const site="staging-site.hellodrop.ai", studio="staging-studio.hellodrop.ai";
type Gate={host:string;local:boolean;key:string;digests:string[]};
export type Access=Gate|"off"|"closed";

// Gate both permanent aliases AND the delivery build, even with missing secrets.
// Unrelated builds do not acquire staging authentication or a working login.
export function access(host:string,env:EnvLike=process.env):Access {
  const permanent=[site,studio,"staging.hellodrop.ai"].includes(host.toLowerCase().split(":")[0].replace(/\.$/,""));
  // Only an explicitly local rehearsal can run without the role gate.
  const rehearsal = env.HELLODROP_LOCAL_REHEARSAL === "1" && /^127\.0\.0\.1:\d+$/.test(host);
  if (!permanent && rehearsal && !env.VERCEL && !env.VERCEL_ENV && !env.VERCEL_URL && !env.VERCEL_PROJECT_ID &&
      env.HD_ACCESS_DIGESTS === undefined && (env.HELLODROP_ENV ?? env.DEALSPRO_ENV) === "staging" &&
      env.HELLODROP_STAGING === "1" && (env.LIVE_PAYMENTS ?? "off") === "off") return "off";
  const mode=simulation(env);
  const local=mode==="loopback"&&/^127\.0\.0\.1:\d+$/.test(host);
  const hosted=(mode==="blob"||mode==="pilot")&&(host===site||host===studio||host==="staging.hellodrop.ai"||host===env.VERCEL_URL);
  const digests=env.HD_ACCESS_DIGESTS?.split(".")??[];
  if(!(hosted||local)||digests.length!==roles.length||new Set(digests).size!==roles.length||
    digests.some(d=>!/^[a-f0-9]{64}$/.test(d)))return "closed";
  const key=env.HD_REHEARSAL_KEY!;
  if(env.HD_PILOT==="1"&&(mode==="pilot"||local))
    for(const creator of ["maya","leo"])digests.push(createHash("sha256").update(creatorCode(key,creator)).digest("hex"));
  return {host,local,key,digests};
}
export function creatorCode(key:string,name:string){
  return createHmac("sha256",key).update("synthetic-creator:"+name).digest("base64url").slice(0,27);
}
export function permits(g:Gate,role:Role){
  if(!g.digests[allRoles.indexOf(role)])return false;
  if(g.host===studio)return role==="studio";
  if(g.host===site||g.host==="staging.hellodrop.ai")return role!=="studio";
  return true;
}
// Keep the browser name identical in server renders and checkout.
export function buyerCookie(g:Access,studio:boolean){
  return (typeof g==="object"&&g.local?"":"__Host-")+(studio?"hd-studio-buyer":"hd-pilot-buyer");
}
export function cookieName(g:Gate,role:Role){
  return (g.local?"":"__Host-")+"hd-stage-"+role;
}
// Only high-entropy generated access codes are provisioned, never user passwords.
export function accepts(g:Gate,role:Role,code:string){
  const hash=createHash("sha256").update(code).digest();
  return permits(g,role)&&timingSafeEqual(hash,Buffer.from(g.digests[allRoles.indexOf(role)],"hex"));
}
function signature(g:Gate,role:Role,time:string){
  return createHmac("sha256",g.key).update(["staging-v1",g.host,role,g.digests[allRoles.indexOf(role)],time].join("|")).digest("hex");
}
export function issue(g:Gate,role:Role,now=Date.now()){
  const until=String(now+lifetime*1000);
  return until+"."+signature(g,role,until);
}
export function signedIn(g:Gate,role:Role,value?:string,now=Date.now()){
  if(!permits(g,role)||!value||!/^\d{13}\.[a-f0-9]{64}$/.test(value))return false;
  const [time,mac]=value.split(".");
  return Number(time)>now&&Number(time)<=now+lifetime*1000&&
    timingSafeEqual(Buffer.from(mac),Buffer.from(signature(g,role,time)));
}
export function destination(path:string):Role|undefined {
  if(/^\/r\/[a-z0-9]{1,64}$/.test(path))return "customer";
  if(/^\/other-city\/studio\/drop-[a-f0-9-]{36}-[1-9]\d{0,8}(?:\?hdsrc=[a-f0-9]{64})?$/.test(path))return "customer";
  if(path==="/creator/maya")return "maya";
  if(path==="/creator/leo")return "leo";
  if(/^\/@(?:maya|leo)\/drop-[a-f0-9-]{36}-[1-9]\d{0,8}$/.test(path))return "customer";
  if(path==="/local-feed")return "customer";
  if(/^\/[a-z][a-z0-9-]*\/studio\/drop-[a-f0-9-]{36}-[1-9]\d{0,8}\?hdsrc=[a-f0-9]{64}$/.test(path)&&findCity(path.split("/")[1]))return "customer";
  if(path==="/pickup/review")return "restaurant";
  if(path==="/passes"||path==="/alerts")return "customer";
  if(path==="/pickup/offer")return "restaurant";
  if(path==="/from/maya"||path==="/from/leo")return "customer";
  if(path==="/studio/pilot"||path==="/studio/drops/setup")return "studio";
  if(/^\/studio(?:\/discover|\/drops)?$/.test(path))return "studio";
  if(/^\/d\/[a-zA-Z0-9_-]{1,128}$/.test(path)||
    /^\/confirm\?drop=[a-zA-Z0-9_-]{1,128}&v=[a-f0-9]{16}$/.test(path))return "studio";
  if(path==="/pickup"||path==="/pickup/approvals")return "restaurant";
  if(path==="/nearby"||findCity(path.split("/")[1])&&/^\/[a-z][a-z0-9-]*(?:\/[a-z0-9-]+){0,2}$/.test(path))return "customer";
}
export function home(g:Gate){return g.host===studio?"/studio":"/prosper";}
export const privateHeaders={
  "Cache-Control":"private, no-store, max-age=0",
  "X-Robots-Tag":"noindex, nofollow, noarchive",
  "Referrer-Policy":"same-origin"
};
