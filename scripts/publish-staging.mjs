// #531: standalone, dependency-free publisher. No provider request unless explicitly enabled.
import {readFileSync,appendFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
const repo="mahendrarox/hellodrop", projectName="hellodrop-staging";
export const hosts=["staging-site.hellodrop.ai","staging-studio.hellodrop.ai"];
const projectPin="d0162abffce693e3baf68b7ab0dc28f59c43d82866e6a7d783a5dda6bb5b9dc1";
const shaOK=s=>typeof s==="string"&&/^[a-f0-9]{40}$/.test(s);
const idOK=s=>typeof s==="string"&&/^dpl_[a-zA-Z0-9]+$/.test(s);
const require=(ok,reason)=>{if(!ok)throw Error(reason);};
const gates=["Typecheck · unit · RTM","Fast feedback · affected mobile Playwright","Public loopback · startup and content","Playwright E2E (mobile-first)","Secret scan (gitleaks)",...Array.from({length:4},(_,i)=>"Playwright shard "+(i+1)+"/4 (mobile and desktop)")];
/** @param {any} env
 * @param {any} event
 * @param {(url: string, init?: RequestInit) => Promise<Response>} [send]
 */
export async function publishStaging(env,event,send=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),pin=projectPin){
  const names=["STAGING_DEPLOY_TOKEN","STAGING_READ_TOKEN","STAGING_AUTOMATION","STAGING_CUSTOMER_SESSION","STAGING_STUDIO_SESSION","STAGING_PROJECT_ID","VERCEL_ORG_ID","GH_TOKEN"];
  if(env.STAGING_AUTO_DEPLOY!=="true")return {skipped:true};
  require(names.every(k=>typeof env[k]==="string"&&env[k].trim().length>0),"Missing enabled staging configuration");
  const project=env.STAGING_PROJECT_ID,team=env.VERCEL_ORG_ID,run=event?.workflow_run;
  require(env.GITHUB_REPOSITORY===repo&&env.GITHUB_REF==="refs/heads/main"&&env.GITHUB_EVENT_NAME==="workflow_run"&&
    event?.action==="completed"&&run?.event==="push"&&run?.conclusion==="success"&&run?.head_branch==="main"&&
    run?.head_repository?.full_name===repo&&run?.repository?.full_name===repo&&shaOK(run.head_sha)&&Number.isSafeInteger(run.id),"Untrusted CI event");
  require(/^prj_[a-zA-Z0-9]+$/.test(project)&&/^team_[a-zA-Z0-9]+$/.test(team)&&createHash("sha256").update(project).digest("hex")===pin,"Wrong staging project pin");
  const validSession=v=>/^\d{13}\.[a-f0-9]{64}$/.test(v)&&Number(v.slice(0,13))>Date.now();
  require(validSession(env.STAGING_CUSTOMER_SESSION)&&validSession(env.STAGING_STUDIO_SESSION)&&env.STAGING_CUSTOMER_SESSION!==env.STAGING_STUDIO_SESSION,"Invalid synthetic sessions");
  const sha=run.head_sha;
  const request=(url,token,method="GET",body)=>send(url,{method,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(20000),headers:{Authorization:"Bearer "+token,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const data=async response=>{require(response.ok&&!response.redirected,"Metadata request refused");return response.json();};
  const gh=path=>request("https://api.github.com/repos/"+repo+path,env.GH_TOKEN).then(data);
  const api=(path,token=env.STAGING_DEPLOY_TOKEN,method="GET",body)=>request("https://api.vercel.com"+path+(path.includes("?")?"&":"?")+"teamId="+team,token,method,body);
  const current=async()=>{const r=await gh("/git/ref/heads/main");return r?.object?.sha===sha;};
  if(!await current())return {skipped:true};
  const ci=await gh("/actions/runs/"+run.id);
  require(ci.path===".github/workflows/ci.yml"&&ci.head_sha===sha&&ci.event==="push"&&ci.head_branch==="main"&&ci.conclusion==="success"&&ci.repository?.full_name===repo&&ci.head_repository?.full_name===repo,"CI proof mismatch");
  const jobs=(await gh("/actions/runs/"+run.id+"/jobs?filter=latest&per_page=100")).jobs;
  require(Array.isArray(jobs)&&gates.every(n=>jobs.filter(j=>j.name===n&&j.conclusion==="success").length===1),"Missing successful CI gate");
  // Positive pin plus negative scope probes for BOTH public projects. A 404 can
  // hide a forbidden project; any unexpected status or broad list fails closed.
  async function scope(token){
    const p=await api("/v9/projects/"+project,token).then(data);
    require(p.id===project&&p.name===projectName&&p.link?.type==="github"&&String(p.link.repoId)===env.GITHUB_REPOSITORY_ID&&
      typeof p.link.productionBranch==="string"&&p.link.productionBranch.length>0&&p.link.productionBranch!=="main","Staging source or production branch not isolated");
    for(const other of ["hellodrop","hellodrop-studio"]){
      const response=await api("/v9/projects/"+other,token);
      require([403,404].includes(response.status)&&!response.redirected,"Credential reaches a public project");
    }
    const list=await api("/v9/projects?limit=100",token);
    if(list.ok){const body=await data(list);require(Array.isArray(body.projects)&&body.projects.length===1&&body.projects[0].id===project&&!body.pagination?.next,"Credential scope is broad");}
    else require([403,404].includes(list.status),"Unknown credential scope");
    return p;
  }
  async function configured(){
    const d=await api("/v9/projects/"+project+"/domains?limit=100").then(data);
    // Provider-generated aliases are not custom role aliases. Accept only project-owned
    // vercel.app names; never assign or forward protection credentials to those aliases here.
    require(Array.isArray(d.domains)&&!d.pagination?.next&&
      d.domains.every(x=>x?.projectId===project&&(hosts.includes(x.name)||(typeof x.name==="string"&&/^[a-z0-9-]+\.vercel\.app$/.test(x.name))))&&
      hosts.every(host=>d.domains.filter(x=>x.name===host&&x.verified===true&&!x.gitBranch&&!x.redirect&&!x.customEnvironmentId).length===1)&&
      hosts.every(host=>d.domains.filter(x=>x.name===host).length===1),"Unexpected staging domain configuration");
  }
  const lookup=ref=>api("/v13/deployments/"+ref+"?withGitRepoInfo=true",env.STAGING_READ_TOKEN).then(data);
  function preview(d){return d?.projectId===project&&d.name===projectName&&(d.target===null||d.target==="preview")&&idOK(d.id);}
  const exact=d=>preview(d)&&d.readyState==="READY"&&d.gitSource?.sha===sha&&(d.gitSource?.ref??d.meta?.githubCommitRef)==="main"&&(!d.meta?.githubCommitSha||d.meta.githubCommitSha===sha);
  await scope(env.STAGING_DEPLOY_TOKEN);await scope(env.STAGING_READ_TOKEN);await configured();
  const old=await Promise.all(hosts.map(lookup));
  require(old.every(d=>preview(d)&&d.readyState==="READY")&&old[0].id===old[1].id,"Staging aliases not on one safe rollback preview");
  if(!await current())return {skipped:true};
  // The documented omitted target is Preview. Never use a production target,
  // automatic aliases, projectSettings, a branch-only hook, or a fallback.
  const created=await api("/v13/deployments",env.STAGING_DEPLOY_TOKEN,"POST",{name:projectName,project,gitSource:{type:"github",repoId:Number(env.GITHUB_REPOSITORY_ID),ref:"main",sha}}).then(data);
  require(idOK(created.id),"No immutable deployment identity");
  let candidate;
  for(let n=0;n<90;n++){
    candidate=await lookup(created.id);
    require(preview(candidate)&&candidate.id===created.id,"Wrong candidate project or target");
    if(candidate.readyState==="READY")break;
    require(["QUEUED","BUILDING","INITIALIZING"].includes(candidate.readyState),"Candidate build failed");
    await pause(10000);
  }
  require(exact(candidate)&&/^[a-z0-9-]+\.vercel\.app$/.test(candidate.url),"Candidate source or readiness mismatch");
  const versionURL="https://"+candidate.url+"/api/version";
  const probe=await send(versionURL,{redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(10000)});
  require(probe.status===401||([302,303,307,308].includes(probe.status)&&(probe.headers.get("location")??"").startsWith("https://vercel.com/sso-api")),"Candidate not protected");
  const version=await send(versionURL,{headers:{"x-vercel-protection-bypass":env.STAGING_AUTOMATION},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)}).then(data);
  require(version.environment==="staging"&&version.commit===sha&&Object.keys(version).length===2,"Candidate did not serve staging SHA");
  for(let i=0;i<hosts.length;i++){
    require(await current(),"Main advanced before alias assignment");
    await configured();
    require(exact(await lookup(created.id)),"Candidate drift");
    for(let j=0;j<hosts.length;j++)require((await lookup(hosts[j])).id===(j<i?created.id:old[j].id),"Alias drift before write");
    require(await current(),"Main advanced immediately before alias assignment");
    await api("/v2/deployments/"+created.id+"/aliases",env.STAGING_DEPLOY_TOKEN,"POST",{alias:hosts[i]}).then(data);
    require(exact(await lookup(hosts[i])),"Alias assignment failed; stop and recover manually");
  }
  require(await current()&&(await Promise.all(hosts.map(lookup))).every(exact),"Final staging identity mismatch");
  return {deployment:created.id,sha};
}
async function main(){
  try{
    const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,"utf8"));
    const result=await publishStaging(process.env,event);
    appendFileSync(process.env.GITHUB_OUTPUT,result.skipped?"skipped=true\n":"skipped=false\ndeployment="+result.deployment+"\nsha="+result.sha+"\n");
    console.log(result.skipped?"Staging publish skipped: disabled or superseded CI.":"Staging aliases assigned; protected smoke must pass.");
  }catch{console.error("Staging publish refused/failed. Check configuration and immutable alias bindings; no automatic recovery.");process.exitCode=1;}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)void main();
