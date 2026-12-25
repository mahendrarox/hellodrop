import { isFullCommit, verifyStagingVersions } from "./version";

type Config = Record<string,string | undefined>;
type Send = (url: string, init?: RequestInit) => Promise<Response>;
const site = "staging-site.hellodrop.ai", studio = "staging-studio.hellodrop.ai";
const targets = ["staging.hellodrop.ai", site, studio];
const strict = () => ({redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)} as const);

export async function protectedSmoke(env:Config, send:Send = fetch) {
  const sha = env.EXPECTED_COMMIT, deployment = env.DEPLOYMENT_ID;
  const project = env.STAGING_PROJECT_ID, team = env.VERCEL_ORG_ID;
  const token = env.STAGING_READ_TOKEN, protection = env.STAGING_AUTOMATION;
  const buyer = env.STAGING_CUSTOMER_SESSION, operator = env.STAGING_STUDIO_SESSION;
  const valid = (s?:string) => s && /^\d{13}\.[a-f0-9]{64}$/.test(s) && Number(s.slice(0,13)) > Date.now();
  if (!isFullCommit(sha) || !deployment || !/^dpl_[a-zA-Z0-9]+$/.test(deployment) ||
      !project || !/^prj_[a-zA-Z0-9]+$/.test(project) || !team || !/^team_[a-zA-Z0-9]+$/.test(team) ||
      !token || !protection || !valid(buyer) || !valid(operator) || buyer === operator)
    throw new Error("Missing or invalid staging verification inputs");

  // Check the immutable deployment and each alias before sending role credentials.
  // Recheck after probing to reject a concurrent move or a delayed event.
  async function pinned() {
    for (const ref of [deployment!, ...targets]) {
      const response = await send("https://api.vercel.com/v13/deployments/"+ref+"?teamId="+team,
        {...strict(),headers:{Authorization:"Bearer "+token}});
      if (response.status!==200 || response.redirected) throw new Error("Deployment lookup failed");
      const d = await response.json();
      if (d.id!==deployment || d.projectId!==project || d.name!=="hellodrop-staging" ||
          d.readyState!=="READY" || d.target==="production" ||
          (d.meta?.githubCommitSha ?? d.gitSource?.sha)!==sha ||
          (d.gitSource?.sha && d.gitSource.sha!==sha)) throw new Error("Stale or wrong staging deployment");
    }
  }
  await pinned();
  const headers = {"x-vercel-protection-bypass":protection};
  await verifyStagingVersions(sha, (url,opts) => send(String(url),{...opts,headers}));
  for (const [host,role,value,path] of [
    [site,"customer",buyer,"/prosper"],[studio,"studio",operator,"/studio"],
    [studio,"studio",operator,"/studio/discover"],[studio,"studio",operator,"/studio/drops"],
  ]) {
    const url = "https://"+host+path;
    const guest = await send(url,{...strict(),headers});
    const login = '<form action="/access"';
    if (guest.status!==200 || guest.redirected || !(await guest.text()).includes(login))
      throw new Error("Expected private staging gate on "+path);
    const response = await send(url,{...strict(),headers:{...headers,Cookie:"__Host-hd-stage-"+role+"="+value}});
    const body = await response.text();
    if (response.status!==200 || response.redirected || !response.headers.get("content-type")?.includes("text/html") ||
        body.includes(login) || !body.includes("HelloDrop") || body.includes("First Drops coming soon"))
      throw new Error("Authenticated staging page check failed on "+path);
  }
  await pinned();
}
