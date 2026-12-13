# DEPLOY — environments (staging vs production)

Two Vercel projects. `vercel.json` (this repo) configures the Studio project; Vercel
JSON cannot carry per-environment env vars, so the variable mapping lives in the
dashboard and is recorded here.

## Topology (current truth)

One codebase, two Vercel projects:

| Project | Production domain | Notes |
|---|---|---|
| `hellodrop` | `www.hellodrop.ai` | marketing site; production deploys by promotion |
| `hellodrop-studio` | `studio.hellodrop.ai` | a push to `main` auto-deploys **staging** (`staging.hellodrop.ai`, a preview deployment following main); production deploys only by explicit promotion |

`vercel.json` (this repo) configures the Studio project; Vercel JSON cannot carry
per-environment env vars, so the variable mapping lives in the dashboard and is recorded here.

## Config matrix

| Variable | Production | Preview | Development |
|---|---|---|---|
| `DEALSPRO_ENV` | `production` | `staging` | `staging` |
| `NEXT_PUBLIC_DEALSPRO_ENV` | `production` | `staging` | `staging` |
| `STRIPE_SECRET_KEY` | `sk_live_…` | `sk_test_…` | `sk_test_…` |
| `NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL` | `https://buy.stripe.com/<id>` (live) | `https://buy.stripe.com/test_<id>` | `https://buy.stripe.com/test_<id>` |
| `NEXT_PUBLIC_SUPABASE_URL` | prod project URL | staging project URL | staging project URL |
| `DEALSPRO_STAGING_SUPABASE_REF` | staging ref | staging ref | staging ref |
| `DEALSPRO_PRODUCTION_SUPABASE_REF` | prod ref | prod ref | prod ref |
| `DEALSPRO_ALLOW_SMS` | unset | `true` only if SMS testing is wanted | unset |

Both Supabase refs are required in every environment, valid and distinct, and
`NEXT_PUBLIC_SUPABASE_URL` must name this environment's own ref. The payment URL
may be unset (the site shows a disabled "Opening soon"); when set it must be an
approved `buy.stripe.com` link whose mode fits the environment.
`NEXT_PUBLIC_DEALSPRO_ENV` is baked in at build and must equal `DEALSPRO_ENV`.

`assertStartupSafety` (via `instrumentation.ts`) refuses to boot when these are unset
or mismatched, so every environment must have them.

## Deployment-identity mapping

Startup also checks the identity Vercel itself provides, independent of application config:

| `VERCEL_ENV` | `VERCEL_TARGET_ENV` | Deployment is | Application `DEALSPRO_ENV` must be |
|---|---|---|---|
| `production` | unset or `production` | production (www and studio) | `production` |
| `preview` | unset, `preview` or `staging` | staging / preview (incl. `staging.hellodrop.ai`) | `staging` |
| `development` | unset or `development` | development | `staging` |
| no `VERCEL*` variable at all | – | local development | `staging` only |
| anything else, or `VERCEL_ENV` and `VERCEL_TARGET_ENV` disagreeing, or an unmapped custom environment | | unknown | **refuse to boot** |

Production config on a preview/staging deployment refuses, staging config on a
production deployment refuses, and production config never runs locally. Any
`VERCEL*` variable means "on Vercel", so local handling cannot be reached there.
Both projects' production deployments map to production; project identity is not
needed to tell staging from production, because staging is always a preview deployment.

## Smoke checks

`/api/version` returns `{commit, environment, supabaseRef, paymentMode, messaging}` and
no secret or URL. Smoke validates that whole schema every run (staging must not report a
live payment mode, production must not report test mode or live messaging) and compares
against `EXPECTED_ENVIRONMENT` / `EXPECTED_SUPABASE_REF` when supplied. Smoke stays red
until the six deployment secrets are set. Promotion verifies both `www.hellodrop.ai` and
`studio.hellodrop.ai` as production.

## Rollback

Use Vercel instant rollback (`vercel rollback` or the dashboard's "Instant Rollback") to
the previous production deployment, then re-run the production smoke. Do not redeploy
main to roll back.

## Payment-link kill switch

To stop sales immediately, unset `NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL` in the
affected Vercel environment and redeploy: the site renders a disabled "Opening soon"
and startup still passes.

## hellodrop.ai (marketing site)

Same codebase, separate Vercel project; its dashboard config uses the same variable
table above, per environment.

## Temporary `/d` rewrite

The PR #128 `/d/:id` rewrite in `next.config.mjs` is TEMPORARY: a workaround for the
preview 500. It is to be explicitly reverted at the server-side-store milestone, when
`/d/:id` becomes a real server route for customers' fresh browsers.

## Rule

**No production promotion during a live Drop window.**
