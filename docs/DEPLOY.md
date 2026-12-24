# DEPLOY — environments (staging vs production)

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
