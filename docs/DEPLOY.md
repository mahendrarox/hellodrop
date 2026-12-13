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
the reverse) cannot boot. **Absence of evidence is never proof of local development:**
a missing, empty, suppressed or partial identity on a hosted deployment is refused.

A deployment is hosted when any of `VERCEL`, `VERCEL_ENV`, `VERCEL_TARGET_ENV`,
`VERCEL_URL`, `VERCEL_PROJECT_ID`, `VERCEL_PROJECT_NAME`, any `VERCEL_*` (including
`VERCEL_GIT_*`), or `NOW_REGION` is present and non-empty. Hosted requires `VERCEL`
exactly `1` plus one of the permitted pairs below. This table matches the code
(`PERMITTED_IDENTITIES` in `lib/env/guards.ts`) exactly:

| `VERCEL_ENV` | `VERCEL_TARGET_ENV` | May run `DEALSPRO_ENV` |
|---|---|---|
| `production` | `production` | production |
| `preview` | `preview` | staging |
| `preview` | `staging` | staging |
| `development` | `development` | staging |

Notes: `preview`/`staging` is the custom staging environment; `development` is
`vercel dev` and is staging-class, never production. Every other combination
(for example `preview`/`development`, `development`/`preview`, `development`/`staging`,
`production`/`preview`, `production`/`staging`, unknown or empty values) is refused.

### Explicit local boundary

Local development is an affirmative boundary, never inferred: `NODE_ENV` exactly
`development` AND `DEALSPRO_LOCAL_DEV` exactly `true` AND no Vercel signal present.
Any Vercel signal makes the deployment hosted, and `DEALSPRO_LOCAL_DEV` set on a hosted
deployment is itself refused. `NODE_ENV` of `production`, `test` or unset with no Vercel
identity and no explicit local boundary is refused (hosted/unknown, never local).
Rule: local development with production app config (`DEALSPRO_ENV=production`) is not
silently blessed — it is still subject to every other guard (live Stripe key, live
payment link, production refs, no local database), and it must never be set in Vercel.

### Verify Vercel system variables (founder / M2 launch step, before real payments)

Vercel documentation (system environment variables) states `VERCEL_ENV` and
`VERCEL_TARGET_ENV` are available at build and runtime, and `VERCEL=1` indicates system
variables are exposed. Limits of that evidence: the Vercel connector `get_project` for
both projects does not return the auto-expose setting, so runtime availability in
`hellodrop` and `hellodrop-studio` is **not yet independently proven**, and
staging/www/studio `/api/version` return HTTP 500 today (six secrets unset), so live
diagnostics cannot prove it either. The code therefore fails closed when identity is
missing. Before any real payment, the founder/M2 must confirm that
**Automatically expose System Environment Variables** is ON in both Vercel projects (`hellodrop` and
`hellodrop-studio`) — names and settings only, never values.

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
| `DEALSPRO_EXPECTED_SUPABASE_REF` | prod ref | staging ref | staging ref |
| `DEALSPRO_ALLOW_SMS` | unset | `true` only if SMS testing is wanted | unset |

`assertStartupSafety` (via `instrumentation.ts`) refuses to boot when these are unset
or mismatched: deployment identity vs `DEALSPRO_ENV`; `NEXT_PUBLIC_DEALSPRO_ENV` set and
different from `DEALSPRO_ENV`; a payment URL that is invalid or in the wrong mode; both
Supabase refs required, valid and distinct, and the URL's project must be this
environment's own. `DEALSPRO_EXPECTED_SUPABASE_REF` is required on every hosted
deployment and must equal this environment's own ref variable and the URL's ref.
Production may not use a local database; a local database is only legal under the
explicit local boundary. Refusal messages name the variable and the reason, never the value. An unset payment URL starts
(checkout shows disabled "Opening soon"). `NEXT_PUBLIC_*` values are inlined at build.

## Expected database ref — independent channels

Two channels bind the database identity outside the mapping being validated:

1. **Startup:** `DEALSPRO_EXPECTED_SUPABASE_REF`, set independently per Vercel
   environment by founder/M2. A mapping where the staging and production ref variables
   are swapped (or the URL names the other project) is refused, because the expected ref
   will not agree with it.
2. **Smoke workflows:** the GitHub repository variables
   `EXPECTED_STAGING_SUPABASE_REF` and `EXPECTED_PRODUCTION_SUPABASE_REF` (founder sets
   the values; only names appear in code and docs) feed `EXPECTED_SUPABASE_REF` for
   staging smoke and both production post-promote smokes. A missing or empty value is
   red, never skipped.

Residual, stated honestly: if the expected ref is *also* swapped consistently in every
channel, in-app checks cannot detect it. The GitHub-variable smoke gate is the
independent channel and must be maintained separately from Vercel env config.

## Smoke and verification

`/api/version` returns `{commit, environment, supabaseRef, paymentMode, messaging}` —
no keys or URLs. Smoke always validates the full schema and safety (staging never live
payment, production never test payment, production messaging off); `EXPECTED_ENVIRONMENT`
and `EXPECTED_SUPABASE_REF` only add comparisons. After promotion both
`www.hellodrop.ai` and `studio.hellodrop.ai` are verified with expected `production`.
Smoke also validates database-identity legality with no expectations: production
requires a project-ref-format ref (never `local:*`); staging accepts a project ref or
exactly `local:localhost` / `local:127.0.0.1`. `/api/version` reports `null`/`invalid`
(never a green-compatible value) on deployment-identity or marker mismatch, Stripe key
mode mismatch, or expected-ref mismatch. Smoke stays red until the six secrets are set.

**`paymentMode=none` is infrastructure-safe but not checkout-ready.** It means no
payment link is configured (Claim shows "Opening soon"). A separate live-checkout
readiness check is required before Drop #1 opens (Dec 17); this document does not
claim readiness.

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
