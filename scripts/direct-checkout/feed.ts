// #389. The staging sandbox serves only the approved Next feed and test API.
// #391. Server-only Stripe test provider. The return bridge has no payment authority.
import {commerce} from "./commerce";
import {pickupLabel} from "../../lib/commerce/private-pass";
import {createServer} from "node:http";
import {randomBytes,createHash} from "node:crypto";
import next from "next";
import {buyerApi} from "../../lib/commerce/direct-checkout";
import {assertStartupSafety} from "../../lib/env/guards";
import {disposableCheckout} from "./database";

const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
const gate='<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>HelloDrop preview</title><p>Opening HelloDrop…</p><script src="/access.js"></script>';
const access=`(async()=>{
 const key=location.hash.slice(1);
 history.replaceState(null,"","/open");
 try{
  if(/^[a-f0-9]{48}$/.test(key)&&(await fetch("/access",{method:"POST",headers:{"X-Preview":key}})).ok){
   location.replace("/prosper");return;
  }
 }catch{}
 document.querySelector("p").textContent="Reopen the full private preview link in Safari.";
})();`;

export async function start(mock?:typeof fetch){
  const env=process.env;
  const safety=assertStartupSafety(env);
  if(safety.environment!=="staging"||safety.supabaseRef!=="local:127.0.0.1"||env.VERCEL||env.VERCEL_ENV||
    env.HELLODROP_FEED_HOLD!=="stripe-test"||env.LIVE_PAYMENTS!=="on"||env.CLAIMS_PAUSED!=="off"||
    env.HELLODROP_ALLOW_SMS!=="false"||!env.STRIPE_SECRET_KEY)throw Error("Isolated staging only");
  const site=new URL(env.SITE!);
  const local=site.protocol==="http:"&&site.hostname==="127.0.0.1"&&!!site.port;
  const port=local?Number(site.port):3000;
  if(!local&&!/^https:\/\/sb-[a-z0-9-]+\.vercel\.run$/.test(site.origin))throw Error("Unknown host");
  if(local!==!!mock)throw Error("Local tests must use an injected test transport");
  const stopAt=local?Date.now()+3600000:Number(env.PREVIEW_END);
  if(!Number.isSafeInteger(stopAt)||stopAt<Date.now()+420000||stopAt>Date.now()+3600000)throw Error("Missing preview deadline");
  const providerEnv={HELLODROP_FEED_HOLD:env.HELLODROP_FEED_HOLD,NEXT_PUBLIC_SUPABASE_URL:env.NEXT_PUBLIC_SUPABASE_URL,
    HELLODROP_ALLOW_SMS:env.HELLODROP_ALLOW_SMS,HELLODROP_ENV:env.HELLODROP_ENV,STRIPE_SECRET_KEY:env.STRIPE_SECRET_KEY,LIVE_PAYMENTS:env.LIVE_PAYMENTS,CLAIMS_PAUSED:env.CLAIMS_PAUSED};
  delete env.STRIPE_SECRET_KEY;
  // The Next renderer remains read-only and keyless.
  env.LIVE_PAYMENTS="off";
  const tickets=[env.QA_HASH,env.PHONE_HASH];
  if(!local&&(new Set(tickets).size!==2||tickets.some(t=>!t||!/^[a-f0-9]{64}$/.test(t))))throw Error("Missing access settings");
  const app=next({dev:false,hostname:site.hostname,port});
  await app.prepare();
  const render=app.getRequestHandler();
  const stores=await Promise.all((local?[0]:[0,1]).map(()=>disposableCheckout(true,true)));
  const services=stores.map(db=>commerce(db,providerEnv,local?"https://test.invalid":site.origin,stopAt,mock));
  const apis=services.map(service=>buyerApi(service));
  const timer=setInterval(()=>{
    for(const service of services)void service.sweep().catch(()=>console.warn("Checkout worker retry scheduled"));
  },4000);
  const sessions=new Map<string,number>();
  const server=createServer({maxHeaderSize:16384},(req,res)=>{
    res.setHeader("Cache-Control","private, no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Referrer-Policy","no-referrer");
    res.setHeader("X-Robots-Tag","noindex, nofollow");
    res.setHeader("Content-Security-Policy","frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'");
    const deny=()=>res.writeHead(403).end();
    if(req.headers.host!==site.host||(!local&&req.headers["x-forwarded-proto"]!=="https"))return deny();
    if(req.method==="POST"&&req.headers.origin!==site.origin)return deny();
    const url=req.url??"";
    // A top-level document on this origin restores Strict cookies after the
    // cross-site return. No payment parameters are accepted from the browser.
    if(req.method==="GET"&&(url==="/checkout/return"||url==="/checkout/return?cancelled=1")){
      return res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"}).end(
        '<!doctype html><meta name="viewport" content="width=device-width"><title>HelloDrop</title><script>location.replace("/prosper#checkout")</script><a href="/prosper#checkout">Return to HelloDrop</a>');
    }
    const passPath=/^\/pass\/([a-f0-9]{64})$/.exec(url);
    if(req.method==="GET"&&passPath){
      // The unguessable pass is itself the capability. A scan only displays it.
      res.setHeader("Content-Security-Policy","default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
      const escape=(s:string)=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
      void Promise.all(services.map(s=>s.lookup(passPath[1]))).then(results=>{
        const p=results.find(Boolean);
        if(!p)return res.writeHead(404).end();
        res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"}).end(
          '<!doctype html><meta name="viewport" content="width=device-width"><title>HelloDrop test pass</title><h1>HelloDrop · Test pass</h1><h2>'+
          escape(p.restaurant)+"</h2><p>"+p.units+" × "+escape(p.drop)+"</p><p>Restaurant pickup · "+escape(pickupLabel(p))+" CT</p><strong>"+
          escape(p.code)+"</strong><p>Test payment only · No real pickup</p>");
      }).catch(()=>res.writeHead(503).end());
      return;
    }
    let who=0;
    if(!local){
      if(req.method==="GET"&&url==="/open")return res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"}).end(gate);
      if(req.method==="GET"&&url==="/access.js")return res.writeHead(200,{"Content-Type":"text/javascript"}).end(access);
      if(req.method==="POST"&&url==="/access"){
        const token=req.headers["x-preview"];
        if(typeof token!=="string"||!/^[a-f0-9]{48}$/.test(token))return deny();
        const id=tickets.indexOf(hash(token));
        if(id<0||sessions.size>=250)return deny();
        const s=randomBytes(32).toString("hex");
        sessions.set(hash(s),id);
        res.setHeader("Set-Cookie","__Host-feed="+s+"; Secure; HttpOnly; Path=/; SameSite=Strict");
        return res.writeHead(204).end();
      }
      const cookie=/(?:^|; *)__Host-feed=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie??"");
      const id=cookie?sessions.get(hash(cookie[1])):undefined;
      if(id===undefined)return deny();
      who=id;
    }
    if(url==="/offer"||url==="/pay"||url==="/resume"){
      if(!local){
        const set=res.setHeader.bind(res);
        res.setHeader=((key,value)=>set(key,key.toLowerCase()==="set-cookie"?String(value)+"; Secure":value)) as typeof res.setHeader;
      }
      return void apis[who](req,res,site.origin).catch(()=>res.destroy());
    }
    const path=url.split("?")[0];
    const feed=/^\/(?:nearby|prosper|frisco|mckinney|plano|celina|little-elm|allen|dallas|fort-worth|arlington|austin|round-rock|cedar-park|houston|katy|sugar-land|san-antonio|new-braunfels)(?:\/[a-z0-9-]+\/[a-z0-9-]+)?$/.test(url);
    const asset=/^\/(?:_next\/static|feed-preview|p1a-fixtures)\/[a-zA-Z0-9_./~-]+$/.test(path)&&!path.includes("..");
    if(!(req.method==="GET"&&(feed||asset||["/terms","/privacy","/for-restaurants"].includes(url)))&&
      !(req.method==="POST"&&url==="/p1a-preview/area"&&!req.headers["next-action"]))return deny();
    // Do not pass authentication, forwarded location or internal routing headers into Next.
    for(const key of Object.keys(req.headers)){
      if(!["host","accept","accept-encoding","user-agent","cookie","content-type","content-length","range","origin"].includes(key))delete req.headers[key];
    }
    req.headers.cookie=(req.headers.cookie??"").split(/;\s*/).filter(c=>/^p1a_/.test(c)).join("; ");
    void render(req,res).catch(()=>res.destroy());
  });
  server.headersTimeout=10000;server.requestTimeout=15000;
  server.listen(port,local?"127.0.0.1":"0.0.0.0",()=>console.log("Feed ready"));
  const stop=()=>{clearInterval(timer);server.close();for(const db of stores)db.close();process.exit(0);};
  process.once("SIGTERM",stop);process.once("SIGINT",stop);
}
if(process.argv[1]?.endsWith("/direct-checkout/feed.ts"))void start().catch(()=>{console.error("Checkout startup failed");process.exit(1);});
