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
the reverse) cannot boot. Missing, partial, unknown or contradictory identity is refused
(fail closed). A hosted deployment requires `VERCEL` exactly `1` plus `VERCEL_ENV` and
`VERCEL_TARGET_ENV`, forming exactly one of these permitted combinations (this table
matches `lib/env/guards.ts`):

| `VERCEL_ENV` | `VERCEL_TARGET_ENV` | Where | May run `DEALSPRO_ENV` |
|---|---|---|---|
| `production` | `production` | www.hellodrop.ai, studio.hellodrop.ai | `production` only |
| `preview` | `preview` | staging.hellodrop.ai, preview URLs | `staging` only |
| `development` | `development` | `vercel dev` | `staging` only (never production) |
| any other combination (e.g. `preview`/`development`, `production`/`staging`, `preview`/`staging`), unknown values, or either value missing/empty | — | — | refused |

There is no `preview`/`staging` combination: no custom Vercel environment exists. If one is
created later, the mapping must be re-added deliberately, in code and here.

### Explicit local boundary

Local development is an affirmative boundary, never inferred from absence of identity:
local **only** when `NODE_ENV` is exactly `development` **and** no Vercel signal is present
(`VERCEL`, `VERCEL_ENV`, `VERCEL_TARGET_ENV`, `VERCEL_URL`, `VERCEL_REGION`,
`VERCEL_DEPLOYMENT_ID`, `VERCEL_PROJECT_ID`, `VERCEL_PROJECT_NAME`, `NOW_REGION`, any
`VERCEL_GIT_*`, non-empty). `next dev` is `development`; every built or hosted app,
staging included, is `NODE_ENV=production`. There is no local-dev flag. Any Vercel signal
present means hosted and the identity must be complete. `NODE_ENV` production/test/unset
with no Vercel identity is refused. A local start with production application config is
still subject to every other guard (payment mode, marker, Supabase match, no local
database in production); it is not blessed.

### Vercel system variables - founder/M2 verification step (before real payments)

Vercel documents `VERCEL_ENV` and `VERCEL_TARGET_ENV` as available at build and runtime and
`VERCEL=1` as the sign system variables are exposed. The Vercel connector does not return
the "Automatically expose System Environment Variables" setting for either project, and
the diagnostics endpoints return HTTP 500 today (six secrets unset), so runtime
availability is **not yet independently proven**. The code therefore fails closed when
identity is missing on a hosted deployment. **Founder/M2: verify "Automatically expose
System Environment Variables" is ON in both Vercel projects (`hellodrop` and
`hellodrop-studio`) before any real payment** (setting names only; no values are recorded).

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
| `DEALSPRO_EXPECTED_SUPABASE_REF` | prod ref (optional) | staging ref (optional) | staging ref (optional) |
| `DEALSPRO_ALLOW_SMS` | unset | `true` only if SMS testing is wanted | unset |

`assertStartupSafety` (via `instrumentation.ts`) refuses to boot when these are unset
or mismatched: deployment identity vs `DEALSPRO_ENV`; `NEXT_PUBLIC_DEALSPRO_ENV` set and
different from `DEALSPRO_ENV`; a payment URL that is invalid or in the wrong mode; both
Supabase refs required, valid and distinct, and the URL's project must be this
environment's own. Production may not use a local database. `DEALSPRO_EXPECTED_SUPABASE_REF` is optional: absence
alone never refuses, but if set it must equal this environment's own ref variable and the
URL's project. Refusal messages name the variable and the reason, never the value. An unset payment URL starts
(checkout shows disabled "Opening soon"). `NEXT_PUBLIC_*` values are inlined at build.

## Smoke and verification

`/api/version` returns `{commit, environment, supabaseRef, paymentMode, messaging}` —
no keys or URLs. Smoke always validates the full schema and safety (staging never live
payment, production never test payment, production messaging off); `EXPECTED_ENVIRONMENT`
and `EXPECTED_SUPABASE_REF` only add comparisons. After promotion both
`www.hellodrop.ai` and `studio.hellodrop.ai` are verified with expected `production`.
Smoke stays red until the six secrets are set.

`/api/version` reuses the startup guards: deployment-identity mismatch or missing hosted
identity, public-marker mismatch, Stripe key-mode mismatch and an expected-ref mismatch
report `null`/`invalid` (never a configured-but-unsafe value), so smoke goes red. Smoke
always validates the database identity: a production ref must be a project-ref format
(`[a-z0-9]{8,}`), never local; staging accepts that or exactly `local:localhost` /
`local:127.0.0.1`.

### Expected database ref - independent channels

- Startup: `DEALSPRO_EXPECTED_SUPABASE_REF` (Vercel, per environment; optional-if-set).
- Smoke/promote workflows: GitHub repository variables `EXPECTED_STAGING_SUPABASE_REF` and
  `EXPECTED_PRODUCTION_SUPABASE_REF` (founder/M2 set the values; names only here). They feed
  `EXPECTED_SUPABASE_REF` for staging smoke and both production post-promote smokes. A
  missing or empty value is red, never skipped.

**Residual:** if the staging/production ref variables are swapped AND the expected ref is
swapped consistently in every channel, in-app checks cannot detect it. The GitHub-variable
smoke gate is the independent channel and must be maintained separately from Vercel
environment configuration.

### Checkout readiness

`paymentMode=none` (no payment URL) is infrastructure-safe but is **not** checkout-ready for
the Dec 17 Drop. A separate live-checkout readiness check is required before opening Drop #1.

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
