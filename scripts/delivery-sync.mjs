// Delivery Sync: evidence-driven, read-only by default. No code from PRs is executed.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const statuses = ["backlog","ready","building","review","merged","staging-verified","live-verified","blocked"];
export const priorities = ["now","next","backlog"];
const lifecycle = statuses.map(s => "delivery:" + s);
const exception = "delivery:exception";
const names = i => (i.labels ?? []).map(x => typeof x === "string" ? x : x.name);
const sha = s => typeof s === "string" && /^[a-f0-9]{40}$/.test(s);
const positive = n => Number.isSafeInteger(n) && n > 0;
const unique = a => [...new Set(a)];
const owner = repo => repo.split("/")[0];
function trustedAuthor(p, repo) {
  return p.head?.repo?.full_name === repo &&
    (p.user?.login === owner(repo) || ["github-actions[bot]", "claude[bot]"].includes(p.user?.login));
}
// Reconciliation and promotion still require main. A stack is eligible only
// for reviewing the evidence, never as proof of a merge.
export function trustedPR(p, repo) {
  return p.base?.ref === "main" && trustedAuthor(p, repo);
}
function traceablePR(p, repo) {
  return trustedPR(p, repo) || (trustedAuthor(p, repo) &&
    p.base?.repo?.full_name === repo &&
    /^(delivery\/issue-[1-9]\d*|claude\/issue-[1-9]\d*-run-\d+-\d+)$/.test(p.base.ref));
}
// Deliberately do not turn incidental references or test tags into ownership.
export function primaryIssue(p) {
  const body = p.body ?? "";
  const candidates = [
    ...[...body.matchAll(/^(?:- )?(?:Delivery issue|Issue): #(\d+)\s*$/gmi)].map(m => Number(m[1])),
    ...[...(p.title ?? "").matchAll(/\((?:Issue )?#(\d+)\)\s*$/gi)].map(m => Number(m[1])),
    ...[...(p.head?.ref ?? "").matchAll(/^(?:claude\/issue-(\d+)-run-\d+-\d+|delivery\/issue-(\d+))$/g)].map(m => Number(m[1] ?? m[2])),
  ];
  const ids = unique(candidates.filter(positive));
  return ids.length === 1 ? ids[0] : null;
}
export function criteria(issue) {
  return unique([...(issue.body ?? "").matchAll(/^\s*[-*]\s*(RD-\d+)\s*:/gm)].map(m => m[1]));
}
export function ownerRoute(comments, issue, repo) {
  const own=comments.filter(c=>c.user?.login===owner(repo));
  for(const c of own.reverse()) {
    const route=/^Delivery builder: ([a-z][a-z0-9-]*)$/m.exec(c.body??"");
    if(!route) continue;
    if(["none","claude"].includes(route[1])) return null;
    if(!(c.body??"").split(/\r?\n/).includes("Delivery claim: delivery/issue-"+issue)) return null;
    return {builder:route[1],at:c.updated_at??c.created_at??""};
  }
  return null;
}
export function checkTrace(pr, issue, openPRs, repo, comments = []) {
  const errors = [];
  if (!traceablePR(pr, repo)) errors.push("untrusted implementation PR or unsupported base branch");
  if (!issue || issue.pull_request || primaryIssue(pr) !== issue.number) errors.push("missing or ambiguous primary Issue");
  else {
    if (issue.state !== "open") errors.push("primary Issue is not open");
    const rd = criteria(issue);
    if (!rd.length) errors.push("Issue needs explicit RD acceptance criteria");
    for (const id of rd) if (!(pr.body ?? "").includes("[#" + issue.number + " " + id + "]")) errors.push("missing PR evidence mapping " + id);
    if (openPRs.some(p => p.number !== pr.number && primaryIssue(p) === issue.number && traceablePR(p, repo))) errors.push("another open PR owns this Issue");
    if (pr.head?.ref?.startsWith("claude/")) {
      if (!names(issue).includes("approved-task")) errors.push("Claude task lacks founder authorization label");
    } else {
      if (pr.head?.ref !== "delivery/issue-" + issue.number) errors.push("non-Claude builder must claim canonical issue branch");
      if (!(pr.body??"").split(/\r?\n/).includes("Delivery issue: #"+issue.number)) errors.push("missing explicit Delivery issue line");
      if (names(issue).includes("approved-task")) errors.push("Claude authorization already present; non-Claude route refused");
      const route=ownerRoute(comments,issue.number,repo);
      if (!route) errors.push("missing founder-recorded non-Claude builder route");
      else if (/^Delivery builder:/m.test(pr.body??"") && !(pr.body??"").split(/\r?\n/).includes("Delivery builder: "+route.builder))
        errors.push("PR builder does not match founder assignment");
    }
  }
  return errors;
}
// A deployment success or CI success is not feature acceptance. Only an exact
// owner-attested receipt corroborated by the independent acceptance workflow,
// its non-expired artifact, and CURRENT deployment can advance this stage.
// The receipt producer is intentionally not part of this pilot; until available
// no issue is auto-promoted beyond Merged. No generic smoke is substituted.
export function verifyReceipt(receipt, {issue, merge, deployment, status, run, artifact, ancestors, repo}) {
  return !!receipt && receipt.author === owner(repo) &&
    receipt.issue === issue.number && ["staging","production"].includes(receipt.environment) &&
    sha(receipt.commit) && sha(merge) && ancestors.has(merge) && ancestors.has(receipt.commit) &&
    deployment?.id === receipt.deployment && deployment.sha === receipt.commit &&
    deployment.environment === receipt.environment && status?.state === "success" &&
    run?.id === receipt.run && run.path === ".github/workflows/delivery-acceptance.yml" &&
    run.head_sha === receipt.commit && run.conclusion === "success" &&
    run.head_repository?.full_name === repo && run.head_branch === "main" &&
    artifact?.id === receipt.artifact && artifact.expired === false &&
    artifact.workflow_run?.id === run.id &&
    artifact.name === ["delivery-acceptance",issue.number,receipt.environment,receipt.commit].join("-");
}
export function externalClaimState({issue,branch,prs,ancestors,route,commit,repo,now}) {
  const ls=names(issue);
  if(ls.includes("approved-task")||ls.includes("building")) return "conflict";
  const settled=prs.some(p=>trustedPR(p,repo)&&primaryIssue(p)===issue.number&&p.merged_at&&
    ancestors.has(p.merge_commit_sha)&&p.head?.ref===branch.name&&p.head?.sha===branch.commit.sha);
  if(settled) return "settled";
  const age=now-Math.max(Date.parse(route.at)||0,Date.parse(commit.commit?.committer?.date)||0);
  return age>48*3600000?"ended":"active";
}
export function reconcile({issues, prs, ancestors, runs = [], receipts = new Map(), builds = new Map(), routes = new Map(), repo}) {
  const byIssue = new Map();
  const unlinked = [];
  for (const p of prs) {
    const n = primaryIssue(p);
    if (!trustedPR(p,repo) || !n || !issues.some(i=>i.number===n)) { unlinked.push(p.number); continue; }
    if (!byIssue.has(n)) byIssue.set(n,[]);
    byIssue.get(n).push(p);
  }
  const superseded = new Map();
  for (const i of issues) if (i.user?.login === owner(repo)) {
    for (const m of (i.body ?? "").matchAll(/^Supersedes: #(\d+)\s*$/gmi)) {
      const n=Number(m[1]); if(n!==i.number && positive(n)) superseded.set(n,i.number);
    }
  }
  const rows = issues.map(i => {
    const ls=names(i), flags=[];
    const linked=byIssue.get(i.number) ?? [];
    const active=linked.filter(p=>p.state==="open");
    const merged=linked.filter(p=>p.merged_at && sha(p.merge_commit_sha) && ancestors.has(p.merge_commit_sha))
      .sort((a,b)=>String(b.merged_at).localeCompare(String(a.merged_at)));
    if (linked.some(p=>p.merged_at && !merged.includes(p))) flags.push("merge not proven on main");
    const merge=merged[0];
    const relevant=active.length===1?active[0]:merge;
    const exactRuns=relevant?runs.filter(r=>r.head_sha===relevant.head.sha).sort((a,b)=>Number(b.id)-Number(a.id)):[];
    const ci=exactRuns[0]?.conclusion==="success"?exactRuns[0]:null;
    if(exactRuns[0]?.conclusion==="failure") flags.push("latest exact-head CI failed");
    if(merge&&!ci) flags.push("exact-head CI evidence unavailable");
    const priority=priorities.filter(p=>ls.includes("priority:"+p));
    if(priority.length>1) flags.push("conflicting priorities");
    if(active.length>1) flags.push("multiple open implementation PRs");
    if(ls.includes("building") && ls.includes("ready-for-review")) flags.push("conflicting legacy labels");
    const build=builds.get(i.number);
    if(build==="conflict") flags.push("conflicting Claude and external claims");
    if(routes.has(i.number) && build==="ended" && !active.length && !merge) flags.push("external claim inactive; owner must inspect");
    if(ls.includes("approved-task") && !active.length && !merge && !ls.includes("building") && !ls.includes("blocked") && !ls.includes("ready-for-review")) flags.push("approved but no observed build; check queued/dropped task");
    if(ls.includes("building") && build!=="active") flags.push(build==="ended"?"abandoned build":"build ownership unverified");
    if(ls.includes("ready-for-review") && !active.length) flags.push(merge?"legacy review label after merge":"review label without open PR");
    if(superseded.has(i.number)) flags.push("superseded by #"+superseded.get(i.number)+"; confirm before closing");
    if(i.state==="closed" && !merge) flags.push("closed without primary merged evidence (may be intentional)");
    if(i.state==="closed" && active.length) flags.push("closed with open PR");
    let stage="backlog";
    if(active.length>1 || build==="conflict" || ((ls.includes("building") || routes.has(i.number)) && build==="ended" && !active.length && !merge) || (ls.includes("building") && !build && !active.length && !merge)) stage="blocked";
    else if(active.length) stage=exactRuns[0]?.conclusion==="failure"?"blocked":"review";
    else if(build==="active" && (ls.includes("building") || routes.has(i.number))) stage="building";
    else if(merge) {
      stage="merged";
      const accepted=receipts.get(i.number) ?? [];
      if(accepted.includes("production")) stage="live-verified";
      else if(accepted.includes("staging")) stage="staging-verified";
    } else if(ls.includes("blocked") || ls.includes("ready-for-review") || superseded.has(i.number)) stage="blocked";
    else if(ls.includes("approved-task") || routes.has(i.number)) stage="ready";
    // Closed issues are audited but never mutated; no bulk close/reopen.
    return {number:i.number,state:i.state,priority:priority.length===1?priority[0]:"unassigned",stage,
      prs:linked.map(p=>p.number),merge:merge?.merge_commit_sha ?? null,head:merge?.head.sha ?? null,
      ciRun:ci?.id ?? null,flags,labels:ls};
  });
  return {rows,unlinked};
}
export function labelPlan(row) {
  if(row.state!=="open") return {add:[],remove:[]};
  const desired=["delivery:"+row.stage,...(row.flags.length?[exception]:[])];
  return {add:desired.filter(l=>!row.labels.includes(l)),
    remove:row.labels.filter(l=>(lifecycle.includes(l)||l===exception)&&!desired.includes(l))};
}
// Own labels only; never set/remove approved-task or legacy terminal guards.
export async function applyPlan(api,row) {
  const plan=labelPlan(row);
  if(plan.add.length) await api("POST","/issues/"+row.number+"/labels",{labels:plan.add});
  for(const label of plan.remove) await api("DELETE","/issues/"+row.number+"/labels/"+encodeURIComponent(label));
}
export function report(snapshot,main) {
  const lines=["# HelloDrop Delivery Sync","Main: "+main,
    "Merged = commit on main; CI run = test pipeline evidence only. Feature-level deployment evidence is separate.",
    "Unassigned priority requires founder decision. No issues closed by this workflow.",
    "| Issue | Priority | Lifecycle | PRs | Merge SHA | Successful exact-head CI run | Exceptions |",
    "|---|---|---|---|---|---|---|"];
  for(const r of snapshot.rows) lines.push("| #"+r.number+" ("+r.state+") | "+r.priority+" | "+r.stage+" | "+r.prs.join(", ")+" | "+(r.merge??"unknown")+" | "+(r.ciRun??"unverified")+" | "+r.flags.join("; ")+" |");
  lines.push("","Unlinked/untrusted/ambiguous PRs: "+snapshot.unlinked.join(", "));
  return lines.join("\n")+"\n";
}
// Owner-attested, feature-specific receipt. Incidental links never count.
export function parseReceipt(comment,issue,repo) {
  if(comment.user?.login!==owner(repo)) return null;
  const m=/^Delivery verified: (staging|production) ([a-f0-9]{40}) deployment=(\d+) run=(\d+) artifact=(\d+)$/m.exec(comment.body??"");
  if(!m) return null;
  const [deployment,run,artifact]=m.slice(3).map(Number);
  if(![deployment,run,artifact].every(positive)) return null;
  return {author:comment.user.login,issue,environment:m[1],commit:m[2],deployment,run,artifact};
}
export async function pages(api,path) {
  const out=[];
  for(let p=1;p<=100;p++) {
    const sep=path.includes("?")?"&":"?";
    const result=await api("GET",path+sep+"per_page=100&page="+p);
    if(!Array.isArray(result)) throw Error("expected paginated list");
    out.push(...result);
    if(result.length<100) return out;
  }
  throw Error("pagination incomplete; refusing to reconcile");
}
function client(repo,token) {
  if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo??"")||!token) throw Error("repository/token missing");
  return async (method,path,body)=>{
    const res=await fetch("https://api.github.com/repos/"+repo+path,{method,
      headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json"},
      body:body===undefined?undefined:JSON.stringify(body)});
    if(!res.ok) throw Error("GitHub API "+method+" failed ("+res.status+")");
    return res.status===204?null:res.json();
  };
}
async function run() {
  const repo=process.env.GITHUB_REPOSITORY, api=client(repo,process.env.GH_TOKEN);
  if(process.argv.includes("--trace")) {
    const n=Number(process.env.DELIVERY_PR);
    if(!positive(n)) throw Error("missing PR number");
    const pr=await api("GET","/pulls/"+n), id=primaryIssue(pr);
    if(!id) throw Error("missing or ambiguous primary Issue");
    const issue=await api("GET","/issues/"+id), open=await pages(api,"/pulls?state=open");
    const comments=await pages(api,"/issues/"+id+"/comments");
    const errors=checkTrace(pr,issue,open,repo,comments);
    if(!sha(pr.head.sha)||pr.head.sha!==process.env.DELIVERY_HEAD) throw Error("PR head changed; re-run");
    if(pr.base.ref!==process.env.DELIVERY_BASE || pr.base.sha!==process.env.DELIVERY_BASE_SHA)
      throw Error("PR base changed; re-run");
    if(issue.number!==id||issue.pull_request) throw Error("expected a linked Issue");
    // Still render test coverage when assignment or PR mappings are missing.
    // This step fails independently and cannot be rescued by a green table.
    writeFileSync(process.env.DELIVERY_ISSUE_FILE,issue.body??"");
    writeFileSync(process.env.GITHUB_OUTPUT,"issue="+id+"\n",{flag:"a"});
    if(errors.length) throw Error(errors.join("; "));
    return;
  }
  const main=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
  const ancestors=new Set(execFileSync("git",["log","--format=%H",main],{encoding:"utf8",maxBuffer:16*1024*1024}).trim().split("\n"));
  const issues=(await pages(api,"/issues?state=all")).filter(i=>!i.pull_request);
  const prs=await pages(api,"/pulls?state=all");
  const runs=await pages(async(method,path)=> (await api(method,path)).workflow_runs,"/actions/workflows/ci.yml/runs");
  const builds=new Map(), routes=new Map();
  const branches=await pages(api,"/branches");
  for(const b of branches) {
    const m=/^delivery\/issue-(\d+)$/.exec(b.name??"");
    if(!m) continue;
    const i=issues.find(i=>i.number===Number(m[1])&&i.state==="open");
    if(!i) continue;
    const comments=await pages(api,"/issues/"+i.number+"/comments");
    const route=ownerRoute(comments,i.number,repo);
    if(!route) continue;
    routes.set(i.number,route);
    const commit=await api("GET","/commits/"+b.commit.sha);
    builds.set(i.number,externalClaimState({issue:i,branch:b,prs,ancestors,route,commit,repo,now:Date.now()}));
  }
  // Existing Claude claim marker, read only from the GitHub Actions bot.
  for(const i of issues.filter(i=>names(i).includes("building"))) {
    const comments=await pages(api,"/issues/"+i.number+"/comments");
    const ids=comments.filter(c=>c.user?.login==="github-actions[bot]").flatMap(c=>[...(c.body??"").matchAll(/<!-- claude-task run=(\d+)\b/g)].map(m=>Number(m[1])));
    if(ids.length) {
      const r=await api("GET","/actions/runs/"+ids.at(-1));
      if(r.path===".github/workflows/claude-task.yml"&&!routes.has(i.number)) builds.set(i.number,r.status==="completed"?"ended":"active");
    }
  }
  // A separate feature-specific acceptance workflow must exist before any
  // verified receipt can be recognized. Current smoke/CI are not that proof.
  const initial=reconcile({issues,prs,ancestors,runs,builds,routes,repo});
  const receipts=new Map();
  const candidates=initial.rows.filter(r=>r.merge && r.state==="open");
  // Read receipt comments as data only. A missing or expired artifact never
  // advances a state. Check the most recent deployment, not any historical one.
  for(const row of candidates) {
    const issue=issues.find(i=>i.number===row.number);
    const comments=await pages(api,"/issues/"+row.number+"/comments");
    for(const comment of comments) {
      const receipt=parseReceipt(comment,row.number,repo);
      if(!receipt || !ancestors.has(receipt.commit)) continue;
      try {
        execFileSync("git",["merge-base","--is-ancestor",row.merge,receipt.commit],{stdio:"ignore"});
        const deployments=await pages(api,"/deployments?environment="+receipt.environment);
        const deployment=deployments[0];
        if(deployment?.id!==receipt.deployment) continue;
        const status=(await pages(api,"/deployments/"+receipt.deployment+"/statuses"))[0];
        const run=await api("GET","/actions/runs/"+receipt.run);
        const artifact=await api("GET","/actions/artifacts/"+receipt.artifact);
        if(verifyReceipt(receipt,{issue,merge:row.merge,deployment,status,run,artifact,ancestors,repo})) {
          receipts.set(row.number,[...(receipts.get(row.number)??[]),receipt.environment]);
        }
      } catch { /* Missing/deleted evidence is not acceptance. */ }
    }
  }
  const result=reconcile({issues,prs,ancestors,runs,builds,routes,receipts,repo});
  const md=report(result,main);
  writeFileSync("delivery-sync-report.md",md);
  if(process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY,
    "# Delivery Sync\nIssues: "+issues.length+"; PRs: "+prs.length+"; exceptions: "+result.rows.filter(r=>r.flags.length).length+
    ". See delivery-sync-report artifact for full evidence.\n",{flag:"a"});
  if(!process.argv.includes("--apply")) return;
  if((await api("GET","/branches/main")).commit.sha!==main) throw Error("main advanced during audit; no writes");
  const labels=await pages(api,"/labels");
  for(const name of [...lifecycle,exception,...priorities.map(p=>"priority:"+p)]) {
    if(!labels.some(l=>l.name===name)) await api("POST","/labels",{name,color:"64748b",description:name.startsWith("priority:")?"Founder priority; sync never changes assignment":"Delivery Sync evidence classification"});
  }
  for(const row of result.rows) {
    if(row.state!=="open" || (!labelPlan(row).add.length && !labelPlan(row).remove.length)) continue;
    // Re-read before label writes; if ownership/state changed, defer to next run.
    const live=await api("GET","/issues/"+row.number);
    if(live.state!==row.state || JSON.stringify(names(live).sort())!==JSON.stringify([...row.labels].sort())) continue;
    await applyPlan(api,row);
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  run().catch(e=>{console.error("Delivery Sync refused: "+e.message);process.exitCode=1;});
}
