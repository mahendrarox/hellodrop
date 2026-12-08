# DEPLOY — environments (staging vs production)

One page. Issue #129 (D1). Guards live in `lib/env/guards.ts` and run at
server boot from `instrumentation.ts`; they refuse to boot on a bad config.

## Mapping — Studio project (`hellodrop-studio`)

| Git / action | Environment | URL | `DEALSPRO_ENV` |
|---|---|---|---|
| push to `main` | staging | `staging.hellodrop.ai` | `staging` |
| pull request branch | Preview | preview URL | `staging` |
| explicit promotion by the owner | production | `studio.hellodrop.ai` | `production` |

Production deploys only by explicit promotion; `main` never auto-deploys
production. `vercel.json` stops the stale `staging` branch from deploying;
the promotion-only setting itself is a dashboard setting (owner half).

## Mapping — marketing project (`hellodrop.ai`)

`hellodrop.ai` is a separate Vercel project whose files live outside this
repo, so its mapping cannot be a `vercel.json` here. It uses the same
per-environment variables in its own dashboard: Production = `production`,
Preview and Development = `staging`.

## Env vars per Vercel environment (both projects)

| Variable | Production | Preview | Development |
|---|---|---|---|
| `DEALSPRO_ENV` | `production` | `staging` | `staging` |
| `STRIPE_SECRET_KEY` | `sk_live_…` | `sk_test_…` | `sk_test_…` |
| `NEXT_PUBLIC_SUPABASE_URL` | prod project URL | staging project URL | staging project URL |
| `DEALSPRO_STAGING_SUPABASE_REF` | staging ref | staging ref | staging ref |
| `DEALSPRO_PRODUCTION_SUPABASE_REF` | prod ref | prod ref | prod ref |
| `DEALSPRO_ALLOW_SMS` | unset | `true` only for SMS testing | unset |

With these unset, every server-function route refuses to boot.

## TEMPORARY: the `/d` rewrite

The PR #128 rewrite of `/d/:id` to the static `/d` shell in
`next.config.mjs` is a TEMPORARY workaround for the preview 500. It must be
explicitly reverted at the server-side-store milestone, when `/d/:id`
becomes a real server route for customers' fresh browsers.

## Rule: no production promotion during a live Drop window

Never promote to production while a Drop is live.
