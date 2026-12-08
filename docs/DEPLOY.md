# DEPLOY — environments (D1)

One page. `lib/env/guards.ts` refuses to boot a server function when the
variables below are wrong or missing, so the Vercel dashboard must match.

## Mapping

| Vercel project | Repo | `main` push deploys | Production |
|---|---|---|---|
| `hellodrop-studio` | this repo (`vercel.json`) | **staging** (`staging.hellodrop.ai`) | `studio.hellodrop.ai`, only by explicit promotion |
| `hellodrop.ai` (marketing site) | outside this repo — no `vercel.json` here | its own mapping, set in its dashboard | promotion only, same rule |

The marketing site's files live outside this repo, so its half is
dashboard configuration only. Set the same per-environment variables on it
as below.

`vercel.json` enables deployments from `main`. Which deployment is
"production" is a dashboard setting (Settings -> Git: production deploys
by promotion only; `staging.hellodrop.ai` is assigned to `main`).

## Environment variables (both projects, per Vercel environment)

| Variable | Production | Preview | Development |
|---|---|---|---|
| `DEALSPRO_ENV` | `production` | `staging` | `staging` |
| `STRIPE_SECRET_KEY` | `sk_live_...` | `sk_test_...` | `sk_test_...` |
| `NEXT_PUBLIC_SUPABASE_URL` | prod project URL | staging project URL | staging project URL |
| `DEALSPRO_STAGING_SUPABASE_REF` | staging ref | staging ref | staging ref |
| `DEALSPRO_PRODUCTION_SUPABASE_REF` | prod ref | prod ref | prod ref |
| `DEALSPRO_ALLOW_SMS` | unset | `true` only if SMS testing is wanted | unset |

Never put values in the repo. A healthy staging boot logs
`[dealspro] startup guards passed`.

## Temporary: the `/d` rewrite

The PR #128 rewrite of `/d/:id` to the static shell at `/d`
(`next.config.mjs`) is **TEMPORARY**. It works around the customer-page 500.
It must be explicitly reverted at the server-side-store milestone, when
`/d/:id` becomes a real server route for customers' fresh browsers.

## Rule: no production promotion during a live Drop window

**Never promote to production while a Drop is live.** Promote only
outside a Drop window, and only with Mahendra's explicit approval.
