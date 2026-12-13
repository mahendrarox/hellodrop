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
| `development` / `development` | `vercel dev` | `staging` only |
| any other combination (e.g. `preview`/`development`, `production`/`preview`, `preview`/`staging`), unknown values, or `VERCEL` not exactly `1` | — | refused |
| no Vercel signal and `NODE_ENV` not exactly `development` | unidentified hosted/unknown | refused |

Only the three combinations above are permitted. There is no custom-environment combination
today; if one is ever created it must be added to code, tests and this table together.

### Explicit local boundary

Local development is an affirmative condition, never an absence: `NODE_ENV` is exactly
`development` AND none of `VERCEL`, `VERCEL_ENV`, `VERCEL_TARGET_ENV`, `VERCEL_URL`,
`VERCEL_REGION`, `VERCEL_DEPLOYMENT_ID`, `VERCEL_PROJECT_ID`, `VERCEL_PROJECT_NAME`,
`VERCEL_GIT_*`, `NOW_REGION` is set. There is no local-dev flag (`next dev` is
`NODE_ENV=development`; every built or hosted app, staging included, is `NODE_ENV=production`).
Any Vercel signal means hosted: identity must be complete and permitted or startup refuses.
A local start with production application config is still subject to every other guard
(Stripe key mode, Supabase exact match, payment link, marker); local is not a blessing.

### Vercel system variables must be exposed (founder / M2 launch step)

Vercel documents `VERCEL_ENV` and `VERCEL_TARGET_ENV` as available at build and runtime when
"Automatically expose System Environment Variables" is on. The Vercel connector does not
return that setting for `hellodrop` or `hellodrop-studio`, and staging/www/studio
`/api/version` currently return HTTP 500 (six secrets unset), so runtime availability is
NOT yet independently proven. Code fails closed if identity is missing. Before real
payments, verify the setting is ON in BOTH Vercel projects (`hellodrop` and `hellodrop-studio`).

### Expected database ref (independent channels)

- `DEALSPRO_EXPECTED_SUPABASE_REF` (Vercel, per environment): optional. If set it must equal
  this environment's own ref variable and the URL's project ref. Its absence alone does not
  refuse startup (same-channel config).
- GitHub repository variables `EXPECTED_STAGING_SUPABASE_REF` and
  `EXPECTED_PRODUCTION_SUPABASE_REF` feed `EXPECTED_SUPABASE_REF` in the staging smoke and
  both post-promote production smokes. Missing or empty is red. Founder sets the values.
- Residual: if the expected ref is ALSO swapped consistently in every channel, in-app checks
  cannot detect it. The GitHub-variable smoke gate is the independent channel and must be
  maintained separately from Vercel environment configuration.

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

## Smoke and verification

`/api/version` returns `{commit, environment, supabaseRef, paymentMode, messaging}` —
no keys or URLs. Smoke always validates the full schema and safety (staging never live
payment, production never test payment, production messaging off); `EXPECTED_ENVIRONMENT`
and `EXPECTED_SUPABASE_REF` only add comparisons. After promotion both
`www.hellodrop.ai` and `studio.hellodrop.ai` are verified with expected `production`.
Smoke stays red until the six secrets are set.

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

## Payment mode `none`

`paymentMode=none` (no payment link configured) is infrastructure-safe (Opening soon) but is
NOT checkout-ready. A separate live-checkout readiness check is required before opening Drop #1.
