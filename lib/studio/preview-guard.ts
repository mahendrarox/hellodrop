// Vercel Authentication is the outer identity boundary. Restrict this
// operator rehearsal to the single protected staging project and review ref.
type Env=Record<string,string|undefined>;
export function mobileHost(host:string|null,e:Env):boolean{
  return !!host&&/^hellodrop-staging-[a-z0-9-]+-dealspros-projects\.vercel\.app$/.test(host)&&
    [e.VERCEL_URL,e.VERCEL_BRANCH_URL].includes(host)&&
    e.VERCEL_ENV==="preview"&&e.VERCEL_GIT_COMMIT_REF==="review/v9-commerce-through-322"&&
    e.HELLODROP_ENV==="staging"&&(!e.DEALSPRO_ENV||e.DEALSPRO_ENV==="staging")&&
    e.HELLODROP_MOBILE_REVIEW==="rehearsal-v1"&&(!e.LIVE_PAYMENTS||e.LIVE_PAYMENTS==="off")&&
    e.HELLODROP_ALLOW_SMS!=="true"&&e.DEALSPRO_ALLOW_SMS!=="true";
}
export function acceptsBoard(request:Request,e:Env){
  const host=request.headers.get("host");
  return mobileHost(host,e)&&request.method==="POST"&&request.headers.get("origin")==="https://"+host&&
    (!request.headers.has("sec-fetch-site")||request.headers.get("sec-fetch-site")==="same-origin")&&
    request.headers.get("content-type")==="application/json"&&request.headers.get("x-studio-request")==="mobile";
}
