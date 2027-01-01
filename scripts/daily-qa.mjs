// Trusted daily QA driver. Candidate code is tested in a separate, read-only
// job; its artifacts are data, never executable input or free-form comments.
import { readFileSync, statSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const REPO = "mahendrarox/hellodrop";
const ISSUE = 109;
const SHA = /^[0-9a-f]{40}$/;
const GATES = ["install", "typecheck", "unit", "rtm", "build", "browser", "e2e", "rtmReport"];
const OUTCOMES = new Set(["success", "failure", "skipped", "cancelled"]);
const LANES = ["main", "review"];
const HOSTS = { staging: "https://staging-site.hellodrop.ai", production: "https://www.hellodrop.ai" };
const safeCount = n => Number.isSafeInteger(n) && n >= 0 && n <= 100000 ? n : null;
const sha = x => typeof x === "string" && SHA.test(x) ? x : null;
// Treat all downloaded files as untrusted data. Never evaluate or import them.
function readText(path) {
  try {
    const f = statSync(path);
    if (!f.isFile() || f.size > 32 * 1024 * 1024) return "";
    return readFileSync(path, "utf8");
  } catch { return ""; }
}
const decode = text => { try { return JSON.parse(text); } catch { return null; } };
const readJson = path => decode(readText(path));
const output = (k, v) => appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);
const asGate = value => OUTCOMES.has(value) ? value : "unknown";

export function centralDay(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  return ["year","month","day"].map(k => parts.find(p => p.type === k).value).join("-");
}
export function eligibleSchedule(event, cron, date = new Date()) {
  if (event === "workflow_dispatch") return true;
  if (event !== "schedule") return false;
  const offset = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", timeZoneName: "shortOffset" }).formatToParts(date).find(p => p.type === "timeZoneName")?.value;
  return (offset === "GMT-6" && cron === "35 16 * * *") || (offset === "GMT-5" && cron === "35 15 * * *");
}
export function resolveTargets(main, number, pr) {
  if (!sha(main)) throw new Error("Invalid main SHA");
  const targets = [{ lane: "main", sha: main }];
  let note = "No designated open review PR";
  if (/^[1-9]\d{0,8}$/.test(String(number)) && pr?.number === Number(number)) {
    if (pr.state === "open" && pr.head?.repo?.full_name === REPO && /^delivery\/issue-\d+$/.test(pr.head?.ref || "") && sha(pr.head?.sha)) {
      targets.push({ lane: "review", sha: pr.head.sha, pr: pr.number });
      note = "Review candidate resolved to immutable SHA";
    } else note = "Designated PR not open, not same-repository delivery branch, or no valid head";
  } else if (number) note = "Designated PR unavailable or invalid";
  return { targets, note };
}
export function parseUnit(xml) {
  xml = xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  // Node emits both top-level cases and suites. Count each leaf once,
  // including cases in nested suites, without adding their parent totals.
  const root = xml.match(/^\s*(?:<\?xml[^>]*>\s*)?<(testsuites?)\b/)?.[1];
  if (!root || !xml.trimEnd().endsWith(`</${root}>`)) return null;
  if (/<testcase\b/.test(xml)) {
    let active = false, status = "passed", total = 0;
    const counts = { passed: 0, failed: 0, skipped: 0 };
    for (const [tag, closing, name] of xml.matchAll(/<(\/?)(testcase|failure|error|skipped)\b(?:[^"'>]|"[^"]*"|'[^']*')*>/g)) {
      if (name === "testcase") {
        if (Boolean(closing) !== active) return null;
        if (!closing) {
          status = "passed";
          active = true;
          if (!tag.endsWith("/>")) continue;
        }
        if (++total > 100000) return null;
        counts[status]++;
        active = false;
      } else if (!closing) {
        if (!active || status !== "passed") return null;
        status = name === "skipped" ? "skipped" : "failed";
      }
    }
    return !active && total > 0 ? counts : null;
  }
  // Retain support for the aggregate-only report format.
  const suites = [...xml.matchAll(/<testsuite\b([^>]*)>/g)];
  if (!suites.length) return null;
  let tests = 0, failed = 0, skipped = 0;
  for (const [, attrs] of suites) {
    const get = k => { const m = attrs.match(new RegExp('(?:^|\\s)' + k + '="(\\d+)"')); return m ? safeCount(Number(m[1])) : null; };
    const t = get("tests"), f = get("failures"), e = get("errors"), s = get("skipped");
    if ([t,f,e,s].some(v=>v===null) || f + e + s > t) return null;
    tests += t; failed += f + e; skipped += s;
  }
  if (![tests,failed,skipped].every(n=>safeCount(n)!==null)) return null;
  return { passed: tests - failed - skipped, failed, skipped };
}
// Only expose short plain spec basenames in the Markdown report.
const safeSpec = name => typeof name === "string" &&
  /^[a-z0-9][a-z0-9_.-]{0,95}\.spec\.ts$/i.test(name) && !name.includes("..");
export function parseE2e(report) {
  const s = report?.stats;
  const result = { passed: safeCount(s?.expected), failed: safeCount(s?.unexpected), flaky: safeCount(s?.flaky), skipped: safeCount(s?.skipped) };
  if (Object.values(result).some(v => v === null)) return null;
  const files = new Set();
  const visit = suite => {
    for (const spec of Array.isArray(suite?.specs) ? suite.specs : []) {
      if (Array.isArray(spec.tests) && spec.tests.some(t => t.status === "unexpected" || t.status === "flaky")) {
        const path = spec.file || suite.file;
        const name = typeof path === "string" ? path.split(/[\\/]/).at(-1) : null;
        if (safeSpec(name)) files.add(name);
      }
    }
    for (const child of Array.isArray(suite?.suites) ? suite.suites : []) visit(child);
  };
  for (const suite of Array.isArray(report.suites) ? report.suites : []) visit(suite);
  return { ...result, files: [...files].sort().slice(0, 40) };
}
export function parseLegacyRtm(text) {
  const total = text.match(/Cases defined in spec\s*\|\s*\*\*(\d+)\*\*/);
  const verified = text.match(/Acceptance-verified[^\n]*?\|\s*\*\*(\d+)\*\*/);
  const version = text.match(/\*\*V(\d{1,3}(?:\.\d{1,3})?)\*\*/i);
  if (!total || !verified || !version) return null;
  const t=safeCount(Number(total[1])), v=safeCount(Number(verified[1]));
  return t!==null && v!==null && v<=t ? { version: version[1], total: t, verified: v } : null;
}
export function collectEvidence(lane, expectedSha, actualSha, gates, target) {
  if (!LANES.includes(lane) || !sha(expectedSha) || actualSha !== expectedSha) throw new Error("Checkout SHA mismatch");
  const statuses = Object.fromEntries(GATES.map(k=>[k,asGate(gates[k])]));
  return { lane, sha: expectedSha, gates: statuses,
    unit: parseUnit(readText(join(target, "test-reports/unit-junit.xml"))),
    e2e: parseE2e(readJson(join(target, "playwright-results/results.json"))),
    legacyRtm: statuses.rtmReport === "success" ? parseLegacyRtm(readText(join(target,"docs/RTM.md"))) : null };
}
const counts = (obj, names) => {
  if (!obj || names.some(k => safeCount(obj[k]) === null)) return null;
  return Object.fromEntries(names.map(k=>[k,obj[k]]));
};
export function sanitizeEvidence(raw, target) {
  if (!raw || raw.lane !== target.lane || raw.sha !== target.sha || !sha(raw.sha)) return null;
  const gates = Object.fromEntries(GATES.map(k=>[k,asGate(raw.gates?.[k])]));
  const unit = counts(raw.unit, ["passed","failed","skipped"]);
  const e2e = counts(raw.e2e, ["passed","failed","flaky","skipped"]);
  if (e2e) e2e.files = Array.isArray(raw.e2e.files) ? [...new Set(raw.e2e.files.filter(safeSpec))].sort().slice(0,40) : [];
  const rtm = counts(raw.legacyRtm, ["total","verified"]);
  const legacyRtm = rtm && rtm.verified <= rtm.total && /^\d{1,3}(?:\.\d{1,3})?$/.test(raw.legacyRtm.version) && gates.rtmReport === "success" ? { ...rtm, version: raw.legacyRtm.version } : null;
  const green = GATES.every(k=>gates[k]==="success") && !!unit && unit.passed>0 && unit.failed===0 && !!e2e && e2e.passed>0 && e2e.failed===0 && e2e.flaky===0 && !!legacyRtm;
  return { lane: target.lane, sha: target.sha, gates, unit, e2e, legacyRtm, green };
}
export async function observeDeployment(lane, fetcher = fetch) {
  const host = HOSTS[lane];
  if (!host) throw new Error("Unexpected deployment lane");
  const get = path => fetcher(host+path, { method:"GET", redirect:"manual", cache:"no-store", signal:AbortSignal.timeout(12000), headers:{"cache-control":"no-cache"} });
  let version={status:"unreachable",sha:null,http:null}, page={status:"unreachable",http:null,hint:"unknown"};
  try {
    const r = await get("/api/version");
    version.http=r.status;
    version.status = [401,403].includes(r.status) ? "protected" : r.status>=300 && r.status<400 ? "redirect" : !r.ok ? "error" : "unknown";
    if (r.ok && r.headers.get("content-type")?.includes("application/json")) {
      const data=await r.json();
      version.sha=sha(data?.commit); if(version.sha) version.status="observed";
    }
  } catch { /* explicitly unknown/unreachable */ }
  try {
    const r=await get("/d/fuzzys-taco-shop-drop-1");
    page.http=r.status;
    page.status=[401,403].includes(r.status)?"protected":r.status>=300&&r.status<400?"redirect":r.ok?"observed":"error";
    if(r.ok) {
      const reader=r.body?.getReader(); let bytes=0, html="";
      const decoder=new TextDecoder();
      if(reader) { try { while(bytes<1024*1024){const {done,value}=await reader.read();if(done)break;bytes+=value.length;html+=decoder.decode(value,{stream:true});} } finally { await reader.cancel().catch(()=>{}); } }
      page.hint=/This Drop has ended/i.test(html)?"ended-text":/Opening soon|DROP #01.{0,80}UPCOMING/i.test(html)?"upcoming-text":"neither-observed";
    }
  } catch { page.status="unreachable";page.hint="unknown"; }
  return { lane, version, page };
}
export function sanitizeProbe(raw, lane) {
  const allowed = new Set(["observed","protected","redirect","error","unknown","unreachable"]);
  if(typeof lane !== "string" || !Object.hasOwn(HOSTS,lane) || raw?.lane!==lane) return null;
  return {
    lane,
    version: { status: allowed.has(raw.version?.status)?raw.version.status:"unknown", sha:sha(raw.version?.sha), http:safeCount(raw.version?.http) },
    page: { status: allowed.has(raw.page?.status)?raw.page.status:"unknown", http:safeCount(raw.page?.http), hint:["ended-text","upcoming-text","neither-observed","unknown"].includes(raw.page?.hint)?raw.page.hint:"unknown" }
  };
}
const CHECK_IDS = [...LANES.map(lane=>lane+"-regression"), ...Object.keys(HOSTS).map(lane=>lane+"-version")];
export function assessment(targets, evidence, probes) {
  const statuses = {};
  for(const lane of LANES) {
    const target=targets.find(t=>t.lane===lane);
    const e=target?sanitizeEvidence(evidence[lane],target):null;
    statuses[lane+"-regression"]=e?.green?"pass":e&&GATES.some(k=>e.gates[k]==="failure")||e&&(e.unit?.failed>0||e.e2e?.failed>0||e.e2e?.flaky>0)?"fail":"unknown";
  }
  for(const lane of Object.keys(HOSTS)){
    const p=sanitizeProbe(probes[lane],lane);
    statuses[lane+"-version"]=p?.version.status==="observed"&&p.version.sha?"pass":"unknown";
  }
  return statuses;
}
export function priorAssessment(comments, day) {
  const found=comments.filter(c=>c.user?.login==="github-actions[bot]"&&typeof c.body==="string"&&/^<!-- hellodrop-daily-qa:\d{4}-\d{2}-\d{2} -->/.test(c.body)&&c.body.match(/^<!-- hellodrop-daily-qa:(\d{4}-\d{2}-\d{2}) -->/)[1]<day)
    .sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
  // Only the fixed marker IDs and enum values are accepted; never interpret
  // free-form comments or model instructions as evidence.
  for(const c of found){
    const marker=c.body.match(/<!-- hellodrop-qa-assessment:([a-z0-9=;_-]+) -->/);
    if(!marker)continue;
    const parsed=Object.fromEntries(marker[1].split(";").map(pair=>pair.split("=")));
    const result=Object.fromEntries(CHECK_IDS.filter(k=>["pass","fail","unknown"].includes(parsed[k])).map(k=>[k,parsed[k]]));
    if(Object.keys(result).length)return result;
  }
  return {};
}
export function deltas(now, previous) {
  return CHECK_IDS.map(k=>({id:k,state:now[k]||"unknown",delta:now[k]==="fail"?(previous[k]==="fail"?"UNCHANGED":previous[k]==="pass"?"NEW":"BASELINE"):now[k]==="pass"&&previous[k]==="fail"?"FIXED":now[k]==="unknown"?"NOT VERIFIED":previous[k]===now[k]?"UNCHANGED":"OBSERVED"}));
}
export function formatReport({day, targets, note, evidence, probes, runId, previous={}}) {
  const marker=`<!-- hellodrop-daily-qa:${day} -->`;
  const now=assessment(targets,evidence,probes);
  const assessmentMarker="<!-- hellodrop-qa-assessment:"+CHECK_IDS.map(k=>k+"="+now[k]).join(";")+" -->";
  const rows=[marker,assessmentMarker,`## HelloDrop Daily QA — ${day} CT`,"","GitHub-native automated regression report. Not independent Claude review or Gate 3 approval.","","| Code lane | Tested SHA | Install | Typecheck | Unit | RTM check | Build | Browser | E2E | RTM report | Verdict |","|---|---|---|---|---|---|---|---|---|---|---|"];
  for (const t of targets) {
    const e=sanitizeEvidence(evidence[t.lane],t);
    const g=e?.gates||{};
    const gates=GATES.map(k=>g[k]||"missing").join(" | ");
    rows.push(`| ${t.lane}${t.pr?" #"+t.pr:""} | \`${t.sha}\` | ${gates} | ${e?.green?"PASS":"NOT GREEN"} |`);
  }
  if(!targets.some(t=>t.lane==="review")) rows.push("| review | not selected / unavailable | — | — | — | — | — | — | — | — | NOT TESTED |");
  rows.push("", note, "", "### Executed test counts");
  for(const t of targets) {
    const e=sanitizeEvidence(evidence[t.lane],t);
    if(!e){ rows.push(`- ${t.lane}: missing or mismatched SHA-bound evidence.`); continue; }
    const u=e.unit, p=e.e2e, r=e.legacyRtm;
    rows.push(`- ${t.lane}${t.lane==="review"?" (candidate-reported counts)":""}: unit ${u?`${u.passed} passed / ${u.failed} failed / ${u.skipped} skipped`:"unknown"}; E2E ${p?`${p.passed} passed / ${p.failed} failed / ${p.flaky} flaky / ${p.skipped} skipped`:"unknown"}.`);
    if(p?.files.length) rows.push(`  - Failed/flaky spec files: ${p.files.map(f=>"\`"+f+"\`").join(", ")}.`);
    rows.push(`  - ${r && Number.parseInt(r.version,10) >= 9 ? "RTM" : "Legacy RTM"} ${r?`V${r.version} ${r.verified}/${r.total} verified`:"no usable report"}; **not v9 coverage**. V9 remap remains a separate gate.`);
  }
  rows.push("", "### Read-only hosted observations", "| Environment | Served SHA | Relationship | Legacy Drop GET | HTML hint |", "|---|---|---|---|---|");
  for(const lane of Object.keys(HOSTS)){
    const p=sanitizeProbe(probes[lane],lane);
    const v=p?.version; const s=v?.status==="observed"?v.sha:null;
    const match=s?targets.filter(t=>t.sha===s).map(t=>t.lane).join("/")||"other commit":"unknown";
    rows.push(`| ${lane} | ${s?"\`"+s+"\`":v?.status||"missing"} | ${match} | ${p?.page.status||"missing"}${p?.page.http?" ("+p.page.http+")":""} | ${p?.page.hint||"unknown"} |`);
  }
  rows.push("", "### Evidence deltas (not a product-defect triage)", "| Check | State | Delta |", "|---|---|---|");
  for(const d of deltas(now,previous)) rows.push(`| ${d.id} | ${d.state==="fail"?"P1 release gate red":d.state==="unknown"?"Not verified":"Observed/pass"} | ${d.delta} |`);
  rows.push("", "A FIXED delta means the same automated check is now green, not that a specific product defect was independently resolved. UNKNOWN is never fixed.", "");
  rows.push("", "Hosted GET results are observations, not checkout, redemption, auth, consent or release approval. An HTML hint is not a cutoff verdict. Protected pages or unknown version are not passes. No live forms, payment, SMS, data changes, cache purge, deployment or publication were attempted.", "", `[Workflow run](https://github.com/${REPO}/actions/runs/${runId})`);
  return rows.join("\n");
}
export function priorDailyReport(comments, day) {
  const marker=`<!-- hellodrop-daily-qa:${day} -->`;
  return comments.some(c=>c.user?.login==="github-actions[bot]" && typeof c.body==="string" && c.body.startsWith(marker));
}
async function api(path, opts={}) {
  if(process.env.GITHUB_REPOSITORY!==REPO || !process.env.GH_TOKEN) throw new Error("Missing expected GitHub repository/token");
  const r=await fetch("https://api.github.com/"+path,{...opts,redirect:"error",signal:AbortSignal.timeout(20000),headers:{"authorization":"Bearer "+process.env.GH_TOKEN,"accept":"application/vnd.github+json","x-github-api-version":"2022-11-28","content-type":"application/json"}});
  if(!r.ok) throw new Error("GitHub API HTTP "+r.status);
  return r.json();
}
async function run() {
  const cmd=process.argv[2];
  if(cmd==="resolve"){
    const day=centralDay();output("day",day);
    const event=readJson(process.env.GITHUB_EVENT_PATH||"");
    const enabled=process.env.GITHUB_REF==="refs/heads/main" && eligibleSchedule(process.env.GITHUB_EVENT_NAME,event?.schedule);
    output("enabled",String(enabled));if(!enabled)return;
    const prNumber=(process.env.DAILY_QA_REVIEW_PR || "").trim();let pr=null;
    if(/^[1-9]\d{0,8}$/.test(prNumber)) {try{pr=await api(`repos/${REPO}/pulls/${prNumber}`);}catch{/* explicit unavailable */}}
    const {targets,note}=resolveTargets(process.env.GITHUB_SHA,prNumber,pr);
    output("targets",JSON.stringify(targets));output("note",note);
    for (const lane of LANES) output(lane, JSON.stringify(targets.filter(t => t.lane === lane)));
  } else if(cmd==="collect"){
    // Runner-owned outcomes arrive through needs, never via the candidate archive.
    const env = process.env;
    const gates = decode(env.QA_GATES) ?? {};
    const complete = env.QA_RESULT === "success" && env.QA_DOWNLOAD === "success" && /^\d+$/.test(env.QA_ARTIFACT || "");
    const evidence = complete
      ? collectEvidence(env.QA_LANE, env.QA_EXPECTED_SHA, env.QA_ACTUAL_SHA, gates, env.QA_TARGET)
      : { lane: env.QA_LANE, sha: env.QA_EXPECTED_SHA, gates };
    const bounded = sanitizeEvidence(evidence, { lane: env.QA_LANE, sha: env.QA_EXPECTED_SHA });
    output("evidence", JSON.stringify(bounded));
  } else if(cmd==="probe"){
    const results=await Promise.all(Object.keys(HOSTS).map(lane=>observeDeployment(lane)));
    output("probes",JSON.stringify(Object.fromEntries(results.map(p=>[p.lane,sanitizeProbe(p,p.lane)]))));
  } else if(cmd==="publish"){
    if(process.env.GITHUB_REF!=="refs/heads/main")throw new Error("Publisher only runs on main");
    const targets=JSON.parse(process.env.QA_TARGETS||"[]");
    if(!targets.length||targets[0].lane!=="main"||targets[0].sha!==process.env.GITHUB_SHA||targets.length>2||targets.some(t=>!LANES.includes(t.lane)||!sha(t.sha))||targets[1]&&(targets[1].lane!=="review"||!Number.isSafeInteger(targets[1].pr)))throw new Error("Invalid trusted target snapshot");
    const day=process.env.QA_DAY; if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!/^\d+$/.test(process.env.GITHUB_RUN_ID))throw new Error("Invalid run identity");
    const comments=[]; for(let page=1;;page++){const batch=await api(`repos/${REPO}/issues/${ISSUE}/comments?per_page=100&page=${page}`);if(!Array.isArray(batch))throw new Error("Missing issue comment list");comments.push(...batch);if(batch.length<100)break;}
    if(priorDailyReport(comments,day)){console.log("Daily report already exists; no duplicate.");return;}
    const evidence={main:decode(process.env.QA_MAIN),review:decode(process.env.QA_REVIEW)};
    const probes=decode(process.env.QA_PROBES)||{};
    const note=process.env.QA_NOTE || "Review candidate not selected or unavailable.";
    const body=formatReport({day,targets,note,evidence,probes,runId:process.env.GITHUB_RUN_ID,previous:priorAssessment(comments,day)});
    await api(`repos/${REPO}/issues/${ISSUE}/comments`,{method:"POST",body:JSON.stringify({body})});
    console.log("Report delivered to Issue #109.");
    if(!targets.every(t=>sanitizeEvidence(evidence[t.lane],t)?.green))process.exitCode=1;
  } else throw new Error("Unknown daily QA command");
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) run().catch(e=>{console.error(e.message);process.exitCode=1;});
