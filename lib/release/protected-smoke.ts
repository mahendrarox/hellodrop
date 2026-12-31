import { isFullCommit, verifyStagingVersions, stagingHosts } from "./version";

type Config = Record<string,string | undefined>;
type Send = (url: string, init?: RequestInit) => Promise<Response>;
const site = "staging-site.hellodrop.ai", studio = "staging-studio.hellodrop.ai";
const targets = stagingHosts;
const strict = () => ({redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)} as const);

export async function protectedSmoke(env:Config, send:Send = fetch) {
  const sha = env.EXPECTED_COMMIT;
  let deployment = env.DEPLOYMENT_ID;
  const project = env.STAGING_PROJECT_ID, team = env.VERCEL_ORG_ID;
  const token = env.STAGING_READ_TOKEN, protection = env.STAGING_AUTOMATION;
  const buyer = env.STAGING_CUSTOMER_SESSION, operator = env.STAGING_STUDIO_SESSION;
  const valid = (s?:string) => s && /^\d{13}\.[a-f0-9]{64}$/.test(s) && Number(s.slice(0,13)) > Date.now();
  if (!isFullCommit(sha) || (!deployment && env.STAGING_RESOLVE_ALIAS!=="1") || (deployment && !/^dpl_[a-zA-Z0-9]+$/.test(deployment)) ||
      !project || !/^prj_[a-zA-Z0-9]+$/.test(project) || !team || !/^team_[a-zA-Z0-9]+$/.test(team) ||
      !token || !protection || !valid(buyer) || !valid(operator) || buyer === operator)
    throw new Error("Missing or invalid staging verification inputs");

  if (!deployment) {
    const result = await send("https://api.vercel.com/v13/deployments/"+site+"?teamId="+team,{...strict(),headers:{Authorization:"Bearer "+token}});
    if (!result.ok || result.redirected) throw new Error("Staging alias lookup failed");
    const d = await result.json();
    if (d.projectId!==project || d.name!=="hellodrop-staging" || !/^dpl_[a-zA-Z0-9]+$/.test(d.id)) throw new Error("Wrong staging alias owner");
    deployment = d.id;
  }
  // Check the immutable deployment and each alias before sending role credentials.
  // Recheck after probing to reject a concurrent move or a delayed event.
  async function pinned() {
    for (const ref of [deployment!, ...targets]) {
      const response = await send("https://api.vercel.com/v13/deployments/"+ref+"?teamId="+team,
        {...strict(),headers:{Authorization:"Bearer "+token}});
      if (response.status!==200 || response.redirected) throw new Error("Deployment lookup failed");
      const d = await response.json();
      if (d.id!==deployment || d.projectId!==project || d.name!=="hellodrop-staging" ||
          d.readyState!=="READY" || !(d.target===null || d.target==="preview") ||
          (d.meta?.githubCommitSha ?? d.gitSource?.sha)!==sha ||
          (d.gitSource?.sha && d.gitSource.sha!==sha)) throw new Error("Stale or wrong staging deployment");
    }
  }
  await pinned();
  const headers = {"x-vercel-protection-bypass":protection};
  // No credentials or redirect following on the provider challenge.
  for (const host of targets) {
  const challenge = await send("https://"+host+"/api/version",{...strict(),redirect:"manual"});
  const location = challenge.headers.get("location") ?? "";
  if (challenge.status !== 401 && !([302,303,307,308].includes(challenge.status) &&
      location.startsWith("https://vercel.com/sso-api")))
    throw new Error("Expected platform protection on staging");
  }
  const anon = await send("https://"+site+"/api/simulation",{...strict(),headers});
  if (anon.status !== 401 || anon.redirected) throw new Error("Anonymous data access was not denied");
  await verifyStagingVersions(sha, (url,opts) => send(String(url),{...opts,headers}));
  for (const [host,role,value,path] of [
    [site,"customer",buyer,"/prosper"],[studio,"studio",operator,"/studio"],
    [studio,"studio",operator,"/studio/discover"],[studio,"studio",operator,"/studio/drops"],
  ]) {
    const url = "https://"+host+path;
    // Synthetic sessions only. Each role must be rejected by the other surface.
    const other = role==="studio" ? "__Host-hd-stage-customer="+buyer : "__Host-hd-stage-studio="+operator;
    const login = '<form action="/access"';
    for (const kind of ["guest","cross-role"]) {
      const denied = await send(url,{...strict(),headers:kind==="guest"?headers:{...headers,Cookie:other}});
      if (denied.status!==200 || denied.redirected || !(await denied.text()).includes(login))
        throw new Error("Expected "+kind+" staging gate on "+path);
    }
    const response = await send(url,{...strict(),headers:{...headers,Cookie:"__Host-hd-stage-"+role+"="+value}});
    const body = await response.text();
    const marker = role==="studio" ? 'data-testid="studio-nav"' : 'data-testid="p1a-shell"';
    if (response.status!==200 || response.redirected || !response.headers.get("content-type")?.includes("text/html") ||
        body.includes(login) || !body.includes(marker) || body.includes("First Drops coming soon"))
      throw new Error("Authenticated staging page check failed on "+path);
  }
  await pinned();
}
