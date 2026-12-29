import type {EnvLike} from "../env/guards";

// The sample browser is a loopback test harness only. A missing pin on
// a hosted preview must never fall through to that harness.
export function studioMarket(env:EnvLike=process.env){
  return !!env.VERCEL_ENV||!!env.VERCEL||env.HD_MARKET_TEST==="1";
}
export function sampleRoute(path:string){
  return /^\/(?:from|creator|d|confirm|local-feed|p1a-fixtures|approved-video)(?:\/|$)/.test(path)||
    /^\/pickup\/(offer|review)$/.test(path)||path==="/api/local-drops"||
    path.startsWith("/feed-preview/")&&path!=="/feed-preview/hellodrop.jpg";
}
