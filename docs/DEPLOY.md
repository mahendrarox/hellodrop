# DEPLOY — environments (staging vs production)

Two Vercel projects. `vercel.json` (this repo) configures the Studio project; Vercel
JSON cannot carry per-environment env vars, so the variable mapping lives in the
dashboard and is recorded here.

## Current truth — one codebase, two Vercel projects

| Vercel project | Production domain | Notes |
|---|---|---|
| `hellodrop` | `www.hellodrop.ai` | public website (this codebase) |
| `hellodrop-studio` | `studio.hellodrop.ai` | studio; `vercel.json` here configures it |
| `hellodrop-studio` (main branch, preview environment) | `staging.hellodrop.ai` | follows `main` automatically |

A push to `main` auto-deploys **staging**. **Production** deploys only by explicit
promotion (`promote-production`, founder-only `workflow_dispatch`). Vercel JSON cannot
carry per-environment env vars, so the variable mapping lives in the dashboard and is
recorded here.

## Deployment identity (independent of application config)

Startup compares the platform's own identity with `DEALSPRO_ENV` and refuses on any
mismatch, so a complete production config pasted into a preview/staging deployment (or
the reverse) cannot boot. Unknown or contradictory identity is refused (fail closed).

| Vercel identity (`VERCEL_ENV` / `VERCEL_TARGET_ENV`) | Where | May run `DEALSPRO_ENV` |
|---|---|---|
| `production` / `production` | www.hellodrop.ai, studio.hellodrop.ai | `production` only |
| `preview` / `preview` | staging.hellodrop.ai, preview URLs | `staging` only |
| `development` / `development` | `vercel dev` | `staging` only (never production) |
| any other combination (e.g. `preview`/`development`, `production`/`preview`, `preview`/`staging`, unknown or empty values) | — | refused |

Hosted also requires `VERCEL` to be exactly `1`. No custom Vercel environment exists, so
no `(preview, staging)` combination is permitted; re-add it only if one is created.

### Explicit local boundary

Local development is **`NODE_ENV` exactly `development` AND zero Vercel signals**
(`VERCEL`, `VERCEL_ENV`, `VERCEL_TARGET_ENV`, `VERCEL_URL`, `VERCEL_REGION`,
`VERCEL_DEPLOYMENT_ID`, `VERCEL_PROJECT_ID`, `VERCEL_PROJECT_NAME`, any `VERCEL_GIT_*`,
`NOW_REGION`). There is no local-dev flag: `next dev` is `development`; every built or
hosted app, staging included, is `NODE_ENV=production`. Any Vercel signal present means
hosted, so identity must be fully established or startup refuses. Missing identity with
`NODE_ENV` of production, test or unset is refused — absence of evidence is never proof
of local development. A local start with a production app config is still subject to
every other guard; it is not blessed.

### Vercel system variables — founder / M2 launch step

Vercel documents `VERCEL_ENV` and `VERCEL_TARGET_ENV` as available at build and runtime,
and `VERCEL=1` as meaning system variables are exposed. The connector `get_project` does
not return the "Automatically expose System Environment Variables" setting for
`hellodrop` or `hellodrop-studio`, and staging/www/studio `/api/version` return HTTP 500
today (six secrets unset), so runtime availability is **not yet independently proven**.
Code fails closed if identity is missing. Before real payments the founder must verify
"Automatically expose System Environment Variables" is **ON in both Vercel projects**
(`hellodrop` and `hellodrop-studio`).

## Config matrix (dashboard, per Vercel environment)

| Variable | Production | Preview | Development |
|---|---|---|---|
| `DEALSPRO_ENV` | `production` | `staging` | `staging` |
| `NEXT_PUBLIC_DEALSPRO_ENV` | `production` | `staging` | `staging` |
| `STRIPE_SECRET_KEY` | `sk_live_…` | `sk_test_…` | `sk_test_…` |
| `NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL` | live `https://buy.stripe.com/<id>` or unset | test `https://buy.stripe.com/test_<id>` or unset | test link or unset |
| `NEXT_PUBLIC_SUPABASE_URL` | prod project URL | staging project URL | staging project URL |
| `DEALSPRO_STAGING_SUPABASE_REF` | staging ref | staging ref | staging ref |
| `DEALSPRO_PRODUCTION_SUPABASE_REF` | prod ref | prod ref | prod ref |
| `DEALSPRO_EXPECTED_SUPABASE_REF` (optional) | prod ref | staging ref | staging ref |
| `DEALSPRO_ALLOW_SMS` | unset | `true` only if SMS testing is wanted | unset |

`assertStartupSafety` (via `instrumentation.ts`) refuses to boot when these are unset
or mismatched: deployment identity vs `DEALSPRO_ENV`; `NEXT_PUBLIC_DEALSPRO_ENV` set and
different from `DEALSPRO_ENV`; a payment URL that is invalid or in the wrong mode; both
Supabase refs required, valid and distinct, and the URL's project must be this
environment's own. Production may not use a local database. An unset payment URL starts
(checkout shows disabled "Opening soon"). `NEXT_PUBLIC_*` values are inlined at build.

## Expected database ref — independent channels

A consistently swapped mapping (staging ref variable holding the production ref and the
reverse, URL pointing at production) passes the mapping checks, which are same-channel
config. Two channels bind identity outside the mapping:

1. `DEALSPRO_EXPECTED_SUPABASE_REF` — optional at startup, set per Vercel environment.
   Absence alone does not refuse; if set it must equal this environment's own ref
   variable and the URL's project ref, otherwise startup refuses.
2. GitHub repository variables `EXPECTED_STAGING_SUPABASE_REF` and
   `EXPECTED_PRODUCTION_SUPABASE_REF` feed `EXPECTED_SUPABASE_REF` in the staging smoke,
   the pre-promote smoke and both post-promote production smokes. Missing is red.
   Maintain them separately from Vercel env config.

**Residual:** if the expected ref is also swapped consistently in every channel, in-app
checks cannot detect it; the GitHub-variable smoke gate is the independent channel.

## Smoke and verification

`/api/version` returns `{commit, environment, supabaseRef, paymentMode, messaging}` —
no keys or URLs. Smoke always validates the full schema and safety (staging never live
payment, production never test payment, production messaging off); `EXPECTED_ENVIRONMENT`
and `EXPECTED_SUPABASE_REF` only add comparisons. After promotion both
`www.hellodrop.ai` and `studio.hellodrop.ai` are verified with expected `production`.
Smoke also validates database-identity format and legality with no expectations
(production: project-ref format, never local; staging: project-ref format or exactly
`local:localhost` / `local:127.0.0.1`). `/api/version` reports `null`/`invalid` for any
value the startup guards would refuse (deployment-identity, marker, Stripe-mode or
expected-ref mismatch). Smoke stays red until the six secrets are set.

`paymentMode=none` is infrastructure-safe but **not** checkout-ready: a separate
live-checkout readiness check is required before opening Drop #1 (Dec 17).

## Rollback

Instant rollback: in the Vercel dashboard, open the project's previous production
deployment and choose "Promote"/"Instant Rollback" (or `vercel rollback`), for both
projects if both were promoted. Then re-run smoke with `EXPECTED_ENVIRONMENT=production`.

## Payment-link kill switch

Unset `NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL` in the affected Vercel environment and
redeploy: every Claim button becomes disabled "Opening soon" and startup still passes.

## hellodrop.ai (marketing site)

Served by the `hellodrop` project from this same codebase; same variable table above.

## Temporary `/d` rewrite

The PR #128 `/d/:id` rewrite in `next.config.mjs` is TEMPORARY: a workaround for the
preview 500. It is to be explicitly reverted at the server-side-store milestone, when
`/d/:id` becomes a real server route for customers' fresh browsers.

## Rule

**No production promotion during a live Drop window.**
