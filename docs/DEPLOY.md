# HelloDrop deployment map

## Slice 0 baseline, December 23, 2026 (Central)

Authenticated Vercel alias/deployment inventory; this snapshot is evidence, not authority to move an alias.

| Host | Vercel project | Git source | Commit | Deployment |
| --- | --- | --- | --- | --- |
| staging.hellodrop.ai | hellodrop-studio | delivery/issue-415 | 6461e2320eb05b9a406af4248e1c103b0ffcee8b | dpl_6ufUKTzULMGyXB6JrAE9h49Cet3x |
| staging-site.hellodrop.ai | hellodrop-staging | delivery/issue-423 | cfeb740d8fcb0611c9bdb3f2c1d4688a28706a5b | dpl_5SprgijEe5PN1LfEqT2LuJ2WrzHF |
| staging-studio.hellodrop.ai | hellodrop-staging | delivery/issue-423 | cfeb740d8fcb0611c9bdb3f2c1d4688a28706a5b | dpl_5SprgijEe5PN1LfEqT2LuJ2WrzHF |
| www.hellodrop.ai | hellodrop-studio | main | e166b455ccf2c0264a6ea25a05c552fac07a4a61 | dpl_9ef2xjdcvcgRJmwvAbvV1HKnaDrc |
| studio.hellodrop.ai | hellodrop-studio | main | e166b455ccf2c0264a6ea25a05c552fac07a4a61 | dpl_9ef2xjdcvcgRJmwvAbvV1HKnaDrc |

All five resolved to preview-target deployments at inspection. In particular, the two public hosts are production regardless of Vercel target. Refresh this snapshot immediately before requesting any merge or deployment. Preserve both production assignments. The connected project metadata did not expose Git auto-deploy settings; verify them independently before any merge. Never assume a main push is harmless. Database pins and environment scopes still require cross-checking before the gate migration.

Customer/pilot #424 is 42 commits ahead of main; marketing #416 is five ahead with the same merge base. Files modified in both relative to main are `vercel.json` and `tests/e2e/uc374-static-homepage.spec.ts`. Preserve deployment exclusions and both route-specific behaviors. #386/#388 remain open until their unique hold/expiry/race coverage is mapped and retained.

### Source inventory before changing gates

Tracked TypeScript import paths (including type imports). Current application surfaces transitively importing pilot/verification/access/provider gates:

- `app/access/route.ts`
- `app/api/pilot-stripe/route.ts`
- `app/api/simulation/route.ts`
- `app/api/verify-pilot/route.ts`
- `app/checkout/return/route.ts`
- `app/creator/[creator]/page.tsx`
- `app/from/[creator]/page.tsx`
- `app/p1a-preview/page.tsx`
- `app/passes/page.tsx`
- `app/pickup/offer/page.tsx`
- `app/pickup/page.tsx`
- `app/pilot-panel.tsx`
- `app/studio/layout.tsx`
- `app/studio/pilot/page.tsx`
- `proxy.ts`

Server modules: `lib/pilot/page.ts`, `lib/pilot/route.ts`, `lib/pilot/run.ts`, `lib/pilot/store.ts`, `lib/pilot/stripe.ts`, `lib/pilot/ticket.ts`, `lib/pilot/verify.ts`, `lib/simulation/access.ts`, `lib/simulation/config.ts`, `lib/simulation/login.ts`, `lib/simulation/page-access.ts`.
Tests asserting old branch behavior: `tests/unit/pilot-stripe.test.ts`, `tests/unit/pilot-verify.test.ts`, `tests/unit/staging-access.test.ts`, `tests/unit/simulation.test.ts`.

### Version preflight

After a separately authorized deployment, check the exact expected deployment SHA using `EXPECTED_COMMIT=<full-sha> node --import tsx scripts/smoke.ts --versions`. The read-only check requires all three staging hosts to answer directly. An unverified build can return null identity fields for local readiness, but cannot pass verification. The private proxy still denies access for a misconfigured gate. Checking build identity does not prove user authentication, provider mode, or a successful customer journey.

The existing staging-smoke workflow still resolves main HEAD. Its status is advisory until Slice 0 replaces both its success and failure publishers. A read-only GitHub Actions audit (run 51517391267) found an active workflow with zero runs and zero GitHub Deployments, including both staging tips. No successful deployment_status event is recorded for either tip to start the workflow. The provider-side reason was not established.

## Historical deployment notes (not a current host or configuration inventory)


Two Vercel projects. `vercel.json` (this repo) configures the Studio project; Vercel
JSON cannot carry per-environment env vars, so the variable mapping lives in the
dashboard and is recorded here.

## hellodrop-studio (this repo, `vercel.json`)

Git deployment is enabled for `main`. In Vercel's deployment history, recent main merges produced READY preview builds (target null), including `ef6b0fed` / `dpl_2bdL9zd7BMED2a5q6jSCEH6yq5tt`. Treat every merge to main as a deployment decision.

### Main merge impact (Vercel read-only snapshot, December 24, 2026)

| Host | Project-domain configuration | Current deployment | Impact of a successful main push |
|---|---|---|---|
| staging.hellodrop.ai | Verified domain bound to Git branch main | `dpl_6ufUKTzULMGyXB6JrAE9h49Cet3x`, commit `6461e232` from delivery/issue-415 | Can be reassigned automatically to the new main preview, including when a different branch currently serves the alias. |
| studio.hellodrop.ai | Verified project domain, no Git branch binding | `dpl_9ef2xjdcvcgRJmwvAbvV1HKnaDrc`, commit `e166b455` | Recent main previews did not advance this alias. A production deployment, promotion or alias reassignment can move it. |
| www.hellodrop.ai | Active alias on this project; project-domain lookup returned 404 | Same deployment and commit as Studio | Recent main previews did not advance this alias. Its automatic assignment policy was not exposed; verify before approving a merge. |

All three aliases resolved to project `prj_bgt4LIMKrpa4KdBgKeg8mI4Aq5fh`. Both public names serve a deployment with target null. A preview target alone does not establish that an alias is private. The project summary did not expose the configured production branch. The historical behavior above is evidence, not a guarantee of future routing.

**Before every merge to main**, refresh the Vercel production branch/build settings, Git deployment settings, project-domain branch bindings and all three alias-to-deployment IDs. Record the source SHA, expected deployment and alias impact, and current rollback IDs in the PR. Resolve any ambiguous public routing before asking for approval. Obtain founder approval covering the merge and resulting deployment before pushing. Domain reassignment or promotion requires its own approval. After an approved merge, compare all three aliases with the recorded expectations.

| Variable | Production | Preview | Development |
|---|---|---|---|
| `DEALSPRO_ENV` | `production` | `staging` | `staging` |
| `STRIPE_SECRET_KEY` | `sk_live_…` | `sk_test_…` | `sk_test_…` |
| `NEXT_PUBLIC_SUPABASE_URL` | prod project URL | staging project URL | staging project URL |
| `DEALSPRO_STAGING_SUPABASE_REF` | staging ref | staging ref | staging ref |
| `DEALSPRO_PRODUCTION_SUPABASE_REF` | prod ref | prod ref | prod ref |
| `DEALSPRO_ALLOW_SMS` | unset | `true` only if SMS testing is wanted | unset |

`assertStartupSafety` (via `instrumentation.ts`) refuses to boot when these are unset
or mismatched, so every environment must have them.

## hellodrop.ai (marketing site, separate Vercel project)

Its files live outside this repo, so it has no `vercel.json` here. Its dashboard
config uses the same variable table above, per environment.

## Temporary `/d` rewrite

The PR #128 `/d/:id` rewrite in `next.config.mjs` is TEMPORARY: a workaround for the
preview 500. It is to be explicitly reverted at the server-side-store milestone, when
`/d/:id` becomes a real server route for customers' fresh browsers.

## Rule

**No production promotion during a live Drop window.**

## Consolidated staging candidate

Git-triggered Vercel deployments are disabled for this candidate, including main.
Only an approved explicit deployment and alias assignment can release it.
Set HELLODROP_STAGING to 1 only on the designated staging project with
HELLODROP_ENV=staging. Missing or inconsistent settings compile the public
surface in production mode. Test payments, identity and access still require
their own existing project, provider and role checks. No branch name enables them.

The public website and studio aliases use the public build. Before an approved
release, check the candidate against both hosts, confirm the previous deployment
and staging fixture URLs require access, and record the deployment IDs for both
production aliases and the unchanged staging alias. Prefer a corrected public
candidate or separately approved access-protected holding deployment during
an incident. Restoring the old build would re-expose the listing and Studio.
