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
the reverse) cannot boot. Unknown, missing, partial or contradictory identity is refused
(fail closed). This table matches `lib/env/guards.ts` exactly:

| Vercel identity (`VERCEL_ENV` / `VERCEL_TARGET_ENV`) | Where | May run `DEALSPRO_ENV` |
|---|---|---|
| `production` / `production` | www.hellodrop.ai, studio.hellodrop.ai | `production` only |
| `preview` / `preview` | staging.hellodrop.ai, preview URLs | `staging` only |
| `development` / `development` | `vercel dev` | `staging` only (staging-class, never production) |
| any other combination, any unknown value, or either variable missing/empty | — | refused |

No `(preview, staging)` custom-environment combination exists today, so none is permitted;
re-add it only if such an environment is created. A hosted deployment also needs
`VERCEL` exactly `1`.

### Explicit local boundary

Absence of evidence is never proof of local development. Local handling applies **only**
when `NODE_ENV` is exactly `development` (what `next dev` sets) **and** no Vercel signal is
present (`VERCEL`, `VERCEL_ENV`, `VERCEL_TARGET_ENV`, `VERCEL_URL`, `VERCEL_PROJECT_ID`,
`VERCEL_PROJECT_NAME`, `VERCEL_REGION`, `VERCEL_DEPLOYMENT_ID`, `NOW_REGION`, any
`VERCEL_GIT_*`). There is no local-dev flag. Any non-empty Vercel signal means
hosted, and hosted identity must be fully established. `NODE_ENV` of `production`, `test`
or unset with no Vercel identity is refused (every built app, staging included, is
`NODE_ENV=production`). Local is not a blessing: a local start with a production app
config is still subject to every other guard (key mode, marker, Supabase refs, payment link;
production may not use a local database).

### Vercel system variables — founder / M2 launch step

Runtime availability of the identity variables in these two projects is **not yet
independently proven**. Vercel documentation (system environment variables) states
`VERCEL_ENV` and `VERCEL_TARGET_ENV` are available at build and runtime and that `VERCEL=1`
indicates system variables are exposed, but the Vercel connector's project settings do not
return the "auto-expose system env vars" setting, and staging/www/studio `/api/version`
return HTTP 500 today (six secrets unset), so live diagnostics cannot prove it either.
Before real payments, the founder/M2 must verify
"Automatically expose System Environment Variables" is ON in both Vercel projects (`hellodrop` and `hellodrop-studio`; settings
names only). The code fails closed if identity is missing on a hosted deployment, so a
wrong setting stops the app rather than letting it run unidentified.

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
environment's own; if `DEALSPRO_EXPECTED_SUPABASE_REF` is set it must equal this
environment's own ref and the URL's project (absence alone does not refuse). Production may
not use a local database. Refusal messages name the variable and reason, never the value. An unset payment URL starts
(checkout shows disabled "Opening soon"). `NEXT_PUBLIC_*` values are inlined at build.

## Smoke and verification

`/api/version` returns `{commit, environment, supabaseRef, paymentMode, messaging}` —
no keys or URLs. It reuses the startup guards: a deployment-identity mismatch or missing
hosted identity, a public-marker mismatch, a Stripe key-mode mismatch or a swapped /
expected-ref mismatch is reported as `null` / `invalid`, never as a healthy value.
Smoke always validates the full schema, safety and database-identity format (staging never
live payment, production never test payment, production messaging off, production
`supabaseRef` a project-ref and never local; staging also accepts exactly `local:localhost`
and `local:127.0.0.1`). `EXPECTED_ENVIRONMENT` and `EXPECTED_SUPABASE_REF` add comparisons.
After promotion both `www.hellodrop.ai` and `studio.hellodrop.ai` are verified with expected
`production`. Smoke stays red until the six secrets are set.

### Expected database ref — independent channels

| Channel | Where it is set | Used by |
|---|---|---|
| `DEALSPRO_EXPECTED_SUPABASE_REF` | each Vercel environment (founder/M2), optional | startup guard (checked only if set) |
| `EXPECTED_STAGING_SUPABASE_REF` | GitHub repository variable | staging smoke and the pre-promote smoke gate |
| `EXPECTED_PRODUCTION_SUPABASE_REF` | GitHub repository variable | both production post-promote smokes |

The workflows set `REQUIRE_EXPECTED_SUPABASE_REF`, so a missing or empty GitHub variable is
red, never skipped. Residual risk, stated honestly: if the staging/production ref mapping is
swapped consistently in every channel that lives in Vercel config (including the optional
expected ref), the in-app checks cannot detect it. The GitHub-variable smoke gate is the
independent channel and must be maintained separately from Vercel environment config.

### Not checkout-ready

`paymentMode=none` is infrastructure-safe (checkout stays "Opening soon") but is
**not checkout-ready** for Dec 17: a separate live-checkout readiness check is required before
opening Drop #1.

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
