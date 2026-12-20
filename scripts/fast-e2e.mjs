/** N-13 early signal only. Never substitutes for the unfiltered release suite. */
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const specPath = /^tests\/e2e\/(?:[a-zA-Z0-9_-]+\/)*uc\d{3}[a-zA-Z0-9_.-]*\.spec\.ts$/;
const sha = /^[a-f0-9]{40}$/i;
const usableSha = value => typeof value === "string" && sha.test(value) && !/^0{40}$/.test(value);
const fallbackIds = ["uc285-", "uc295-", "uc302-"];
const rules = [
  { path: /^(?:app\/p1a-preview\/|lib\/feed\/|public\/p1a-fixtures\/|tests\/fixtures\/p1[ab]-references\/|next\.config\.mjs$)/, ids: ["uc302-", "uc305-", "uc306-"] },
  { path: /^(?:app\/(?:remind-me\.tsx$|api\/reminders\/)|lib\/alerts\/reminders|tests\/e2e\/reminder-phone\.ts$)/, ids: ["uc260-", "uc266-"] },
  { path: /^(?:lib\/alerts\/|app\/api\/(?:alerts|droplist)\/|app\/(?:drop-alerts|droplist)[^/]*\.tsx$)/, ids: ["uc255-", "uc258-", "uc260-", "uc266-", "uc272-"] },
  { path: /^(?:lib\/(?:release|env)\/|app\/api\/legacy-claim\/|app\/d\/|app\/r\/)/, ids: ["uc261-", "uc288-", "uc295-"] },
  { path: /^(?:app\/studio\/|lib\/studio\/)/, ids: ["uc000-", "uc011-", "uc070-"] },
  { path: /^(?:app\/(?:page\.tsx|layout\.tsx|globals\.css)$|next\.config\.mjs$|package(?:-lock)?\.json$|tests\/e2e\/playwright\.config\.ts$)/, ids: fallbackIds },
];

export function listSpecs(cwd = process.cwd()) {
  const walk = dir => readdirSync(resolve(cwd, dir), { withFileTypes: true }).flatMap(entry => {
    const path = dir + "/" + entry.name;
    return entry.isDirectory() ? walk(path) : entry.isFile() && specPath.test(path) ? [path] : [];
  });
  return walk("tests/e2e").sort();
}

export function selectFastSpecs(changedPaths, availableSpecs) {
  const available = [...new Set(availableSpecs.filter(path => specPath.test(path)))].sort();
  const direct = new Set(changedPaths);
  const names = new Set(rules.filter(rule => changedPaths.some(path => rule.path.test(path))).flatMap(rule => rule.ids));
  const matches = available.filter(path => direct.has(path) || [...names].some(id => path.split("/").pop().startsWith(id)));
  if (matches.length) return { specs: matches, reason: "changed specs / mapped surfaces" };
  const smoke = available.filter(path => fallbackIds.some(id => path.split("/").pop().startsWith(id)));
  // Never report a green empty run. Future repos with renamed tests get
  // one available file as an explicit fallback, not a fabricated pass.
  if (smoke.length) return { specs: smoke, reason: "critical mobile smoke fallback" };
  if (available.length) return { specs: available.slice(0, 1), reason: "first existing mobile spec fallback" };
  throw new Error("Fast feedback requires at least one existing Playwright spec");
}

function git(cwd, args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 8 * 1024 * 1024, shell: false });
  if (result.error || result.status !== 0) return null;
  return result.stdout;
}

/** Diff the actual checkout, including PR merge commits. On first branch push
 * (zero before SHA), use its merge base with main. No interpolated shell. */
export function changedFiles(event, cwd = process.cwd()) {
  const candidate = event?.pull_request?.base?.sha ?? event?.before;
  let base = usableSha(candidate) && git(cwd, ["rev-parse", "--verify", candidate + "^{commit}"])?.trim();
  let source = event?.pull_request ? "PR base" : "push before";
  if (!usableSha(base)) {
    base = git(cwd, ["merge-base", "HEAD", "refs/remotes/origin/main"])?.trim();
    source = "merge base with main";
  }
  if (!usableSha(base)) return { paths: [], source: "no available base; smoke fallback" };
  const diff = git(cwd, ["diff", "--name-only", "-z", "--diff-filter=ACDMRT", base, "HEAD", "--"]);
  if (diff === null) return { paths: [], source: "diff unavailable; smoke fallback" };
  return { paths: diff.split("\0").filter(Boolean), source };
}

const quoteRegex = path => path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function playwrightArgs(specs) {
  if (!specs.length || specs.some(path => !specPath.test(path))) throw new Error("Invalid or empty fast-feedback spec selection");
  return ["run", "test:e2e", "--", "--project=mobile-chromium", ...specs.map(path => quoteRegex(path) + "$")];
}

export function executeFast(specs, cwd = process.cwd(), runner = spawnSync) {
  const result = runner("npm", playwrightArgs(specs), { cwd, stdio: "inherit", shell: false });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

export function makePlan(event, cwd = process.cwd()) {
  const change = changedFiles(event, cwd);
  return { ...selectFastSpecs(change.paths, listSpecs(cwd)), source: change.source };
}

function main() {
  const event = process.env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")) : {};
  const plan = makePlan(event);
  const summary = ["### Fast feedback (mobile; supplemental only)", "Selection: " + plan.source + " — " + plan.reason, ...plan.specs.map(path => "- `" + path + "`"), "", "Full regression and RD evidence remain mandatory.\n"].join("\n");
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
  process.exitCode = executeFast(plan.specs);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
