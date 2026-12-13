# DEPLOY — environments (staging vs production)

**One codebase, two Vercel projects.** Both build this repository; they differ only in the
environment variables set in the Vercel dashboard (Vercel JSON cannot carry per-environment
values, so the matrix is recorded here).

| Vercel project | Serves | Role |
|---|---|---|
| `hellodrop` | `www.hellodrop.ai` (apex `hellodrop.ai`) | public site, production |
| `hellodrop-studio` | `studio.hellodrop.ai` (production), `staging.hellodrop.ai` (staging) | Studio; `vercel.json` in this repo configures it |

- A push to `main` auto-deploys **staging** (`staging.hellodrop.ai`).
- **Production** (`www.hellodrop.ai` and `studio.hellodrop.ai`) changes only by explicit
  promotion of the smoke-tested staging deployment (founder-only `workflow_dispatch`).

## Configuration matrix

| Variable | Production | Preview | Development |
|---|---|---|---|
| `DEALSPRO_ENV` | `production` | `staging` | `staging` |
| `NEXT_PUBLIC_DEALSPRO_ENV` | `production` | `staging` | `staging` |
| `STRIPE_SECRET_KEY` | `sk_live_…` | `sk_test_…` | `sk_test_…` |
| `NEXT_PUBLIC_SUPABASE_URL` | prod project URL | staging project URL | staging project URL |
| `DEALSPRO_STAGING_SUPABASE_REF` | staging ref | staging ref | staging ref |
| `DEALSPRO_PRODUCTION_SUPABASE_REF` | prod ref | prod ref | prod ref |
| `NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL` | `https://buy.stripe.com/<id>` (live) | `https://buy.stripe.com/test_<id>` | unset or test link |
| `DEALSPRO_ALLOW_SMS` | unset (production never sends) | `true` only if SMS testing is wanted | unset |

The six required variables are `DEALSPRO_ENV`, `NEXT_PUBLIC_DEALSPRO_ENV`, `STRIPE_SECRET_KEY`,
`NEXT_PUBLIC_SUPABASE_URL`, `DEALSPRO_STAGING_SUPABASE_REF` and `DEALSPRO_PRODUCTION_SUPABASE_REF`.
**Smoke stays red until all six are set** (the app refuses to boot without them).

`assertStartupSafety` (via `instrumentation.ts`) refuses to boot when:
- the Stripe key mode does not match `DEALSPRO_ENV`;
- either Supabase ref is missing/invalid, the two are equal, or the database URL is not *this*
  environment's own project (production never accepts localhost);
- `NEXT_PUBLIC_DEALSPRO_ENV` is set and differs from `DEALSPRO_ENV`;
- a payment URL is set but is not an approved `https://buy.stripe.com/<id>` link, or its mode
  mismatches (`test_` ids only in staging, live ids only in production).

An unset payment URL is allowed: the site shows a disabled "Opening soon". The Claim button
also renders only when the link's mode matches `NEXT_PUBLIC_DEALSPRO_ENV`.

## Verification

`/api/version` reports `{commit, environment, supabaseRef, paymentMode, messaging}` with no
secrets. `scripts/smoke.ts` reads `EXPECTED_ENVIRONMENT` and `EXPECTED_SUPABASE_REF` and is red
on any mismatch. The promote workflow smokes the resolved staging deployment as `staging`, then
after promotion verifies **both** `www.hellodrop.ai` and `studio.hellodrop.ai` as `production`.

## Rollback

1. In Vercel, open the production project and use **Instant Rollback** to the previous
   production deployment (do this for both `hellodrop` and `hellodrop-studio` if both changed).
2. Re-run the smoke check against the rolled-back URL; it must be green.
3. The promote workflow files an `ALERT: production promotion not verified` Issue on failure.

## Payment-link kill switch

To stop all checkout immediately: unset `NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL` in the
production Vercel project and redeploy (the public value is inlined at build). The Claim
button then shows a disabled "Opening soon". Deactivating the link in Stripe also stops payment.

## Temporary `/d` rewrite

The PR #128 `/d/:id` rewrite in `next.config.mjs` is TEMPORARY: a workaround for the
preview 500. It is to be explicitly reverted at the server-side-store milestone, when
`/d/:id` becomes a real server route for customers' fresh browsers.

## Rule

**No production promotion during a live Drop window.**
