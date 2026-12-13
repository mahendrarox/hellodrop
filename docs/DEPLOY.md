# HelloDrop environments

One codebase, two Vercel projects: `hellodrop` serves www.hellodrop.ai;
`hellodrop-studio` serves studio.hellodrop.ai and staging.hellodrop.ai.
Verify these domain assignments and each project's promotion settings in Vercel.
A Studio promotion alone does not deploy the separate www project.
Main goes to staging; production requires founder authorization.
**No production promotion during a live Drop window.**

Configure both projects independently. Smoke stays red until the six required
Stripe and Supabase environment settings are provisioned and verified.
Set both non-secret project references as GitHub Actions variables too.
Missing expected refs fail the deployed smoke checks.

| Variable | Production | Preview | Development |
|---|---|---|---|
| `DEALSPRO_ENV` | `production` | `staging` | `staging` |
| `STRIPE_SECRET_KEY` | `sk_live_…` | `sk_test_…` | `sk_test_…` |
| `NEXT_PUBLIC_SUPABASE_URL` | prod project URL | staging project URL | staging project URL |
| `DEALSPRO_STAGING_SUPABASE_REF` | staging ref | staging ref | staging ref |
| `DEALSPRO_PRODUCTION_SUPABASE_REF` | prod ref | prod ref | prod ref |
| `DEALSPRO_ALLOW_SMS` | unset | `true` only if SMS testing is wanted | unset |

| `NEXT_PUBLIC_DEALSPRO_ENV` | `production` | `staging` | `staging` |
| `NEXT_PUBLIC_HELLODROP_DROP1_PAYMENT_URL` | live only or unset | test only or unset | test only or unset |

Use only the approved Stripe-hosted link for this Drop. Verify account, price,
quantity and cutoff in Stripe. Path syntax indicates intended mode, not ownership.
Keep messaging disabled for the pilot. Use only synthetic data outside production.
Public values are embedded at build time: rebuild after any change.
Confirm the staging smoke before promotion; check both production domains
against the same approved commit and environment. Verify the actual rendered
Claim destination on each domain and confirm the Studio operator flow.
An off payment mode is safe but does not prove launch readiness.

## Payment-link kill switch
Deactivate the link in Stripe first, address outstanding sessions, unset the URL
in both projects, rebuild and check that neither Claim action is available.
Do not rely on changing a variable to revoke an already distributed link.

## Rollback
Freeze further releases. Restore the last verified production deployment for
each affected project. Verify the previous commit and environment on each host,
recheck the actual payment destination and keep checkout off pending reconciliation.

## Temporary `/d` rewrite

The PR #128 `/d/:id` rewrite in `next.config.mjs` is TEMPORARY: a workaround for the
preview 500. It is to be explicitly reverted at the server-side-store milestone, when
`/d/:id` becomes a real server route for customers' fresh browsers.
