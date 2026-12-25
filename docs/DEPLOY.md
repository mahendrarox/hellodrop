# HelloDrop release and recovery

| Host | Project | Serving environment | Database |
| --- | --- | --- | --- |
| www.hellodrop.ai, studio.hellodrop.ai | hellodrop-studio | Production holding pages | None |
| staging.hellodrop.ai | hellodrop-studio | Older protected preview | Verify staging pin before use |
| staging-site.hellodrop.ai, staging-studio.hellodrop.ai | hellodrop-staging | Preview | Dedicated staging database only |

Inventory snapshot on 24 Dec 2026 (Dallas). The two production aliases resolved to the logo release. Treat every binding and protection setting as unverified until rechecked for each operation. Verify live alias bindings in Vercel before release. Keep deployment addresses and inventory private.

This revision sets git.deploymentEnabled to false for every branch, including main. Expect checks only. Confirm provider settings independently before merging. An approved release builds the named SHA without alias assignment, verifies the build identity and public route manifest, then moves only the approved aliases. Supply the reviewed SHA as VERCEL_GIT_COMMIT_SHA for an explicit build if Vercel does not supply it. Verify the served SHA before moving either alias. Each merge, deployment, and alias move needs founder approval.

Keep Vercel Authentication with Standard Protection enabled on hellodrop-studio. Verify that both production aliases are public and staging.hellodrop.ai challenges anonymous users. Never attach an access value to a URL. For recovery, keep the last verified safe public release available privately. If only one alias moves, keep it there and retry the other. Fix forward if an older release would reopen Studio or the listing.

HELLODROP_LOCAL_REHEARSAL=1 is for keyless local loopback only, forbidden on Vercel. Never set it on a hosted build.

The staging build needs HELLODROP_STAGING=1 (Preview only), HELLODROP_ENV=staging, a matching legacy environment if present, and a non-production Vercel target. Keep LIVE_PAYMENTS off. Keep the staging pin distinct from production and keep real SMS disabled. The public build needs no provider secrets.

If set, legacy environment aliases must agree with canonical settings:

| Setting | Production | Preview staging | Local staging |
| --- | --- | --- | --- |
| `DEALSPRO_ENV` | `production` | `staging` | `staging` |
| `DEALSPRO_ALLOW_SMS` | unset | false | false |

## Before every merge and release

1. Privately record timestamp, current main, PR SHA, CI, independent review, Vercel project Git links, branch settings, triggers, hooks and domain bindings. Check the separate hellodrop marketing project too. Do not assume a project is disconnected because a response omits fields. If main can move an alias, stop.
2. Resolve all five domains above to project, target, deployment ID and source SHA. Record expected impact and known-safe rollback IDs privately. Check URL and database pins and the no-live-Drop rule. Require the founder's approval for the specific operation.
3. Resolve again immediately afterwards. Stop on unexpected drift. Keep known-safe assignments intact. Recovery requires separate approval and a verified safe build, never automatic promotion.

## Environment contract

Public holding builds need no payment, database or SMS credentials. Never install live keys to fix holding-page startup. The following names apply to the staging application only:

- HELLODROP_ENV=staging, HELLODROP_STAGING=1, LIVE_PAYMENTS=off, HELLODROP_ALLOW_SMS=false. Legacy DEALSPRO_ aliases must agree if set.
- NEXT_PUBLIC_SUPABASE_URL must match HELLODROP_STAGING_SUPABASE_REF and differ from HELLODROP_PRODUCTION_SUPABASE_REF. Keep HD_ACCESS_DIGESTS and HD_REHEARSAL_KEY private. The pilot also needs HD_PILOT, HD_PILOT_SERVER and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.
- Leave Stripe settings absent for simulation. Only an authorized Stripe test rehearsal uses HD_STRIPE_TEST=1, a test STRIPE_SECRET_KEY and HD_TEST_WEBHOOK. Do not enable a provider for smoke testing.

## Protected smoke

Owner dispatch is the only supported release path. Do not rely on automatic events. Use the actual main commit, never a pre-merge branch SHA. The verifier marks only the supplied deployed SHA. Promotion must still resolve main independently. After an approved explicit deployment, the owner dispatches Staging smoke from main with deployment_id and expected_commit (full SHA). The optional deployment_status listener is reserved for trusted non-production staging events with payload.deployment_id. No such event source is assumed or verified. Daily drift compares the STAGING_DEPLOYMENT_ID variable with main. Refresh that pin after approved cutover. Missing pins fail closed and repeat alerts for open drift issues are suppressed. Before enabling the workflow, record staging-only credential provisioning and rotation dates privately. Verify cross-role, anonymous data denial and the unauthenticated platform challenge.

Use variables VERCEL_ORG_ID and STAGING_PROJECT_ID for hellodrop-staging. Only provision approved staging-only GitHub secrets: STAGING_READ_TOKEN (read-only deployment metadata), STAGING_AUTOMATION (project protection credential), STAGING_CUSTOMER_SESSION and STAGING_STUDIO_SESSION (distinct unexpired synthetic role cookie values, no cookie names). Rotate expired sessions. Never print values or put them in URLs.

The verifier checks deployment and aliases before and after read-only probes. All three staging hosts must resolve to the approved deployment on hellodrop-staging and report exactly environment and commit. Guest pages must require login and authenticated pages must open directly. Redirects, missing credentials, stale identity or the older split-host layout block verification. Local tests do not establish hosted success. This check never deploys or moves aliases. Do not promote the staging app onto public holding hosts.

Delivery PR notifications run without checkout or write permission. The trusted default-branch reconciler reads all PR states on workflow completion and hourly; scheduled and manual reconciliation cover missing events for conflicts and approvals. Audit and label application have separate permissions. On schedule, the audit job runs scripts/delivery-sync.mjs without --trace, which reads issues and PRs in every state. The apply input controls manual writes only. Verify both paths after merge, including a missed event.

Before public cutover, verify all four public paths, environment, version, headers and absence of private endpoints on the approved immutable candidate. Keep output private. Local CI manifest and loopback HTTP evidence alone do not verify the hosted deployment.

## Temporary `/d` rewrite

The PR #128 `/d/:id` rewrite in `next.config.mjs` is TEMPORARY: a workaround for the
preview 500. It is to be explicitly reverted at the server-side-store milestone, when
`/d/:id` becomes a real server route for customers' fresh browsers.

## Rule

**No production promotion during a live Drop window.**

### Private customer fixture renewal recovery (issue #443)

An authenticated staging customer offer may renew only the synthetic fixture or
adopt an explicitly version-pinned, ended synthetic seed. A pristine initial
seed can start the fixture. A Studio restart/draft remains operator-owned.
Expired unpaid, uncharged holds are released. Paid, used, refunded and provider
orders, prior QR passes and historical batches remain intact.

If the offer reports `renewalBlocked`, the staging customer sees a test-batch
attention message. For `earnings`, use the existing Studio reconciliation
workflow to verify and record eligible synthetic creator earnings, or wait
until an unused earning becomes void under its existing rules. For `codes`,
wait for the buffered pickup/code lookup windows to elapse. For `storage`,
new claims stop at the conservative storage guard. Do not delete historical
orders, overwrite the row, or rotate credentials to clear it. Record the
blocked version, take a read-only inventory and arrange a founder-approved,
backed-up staging archive migration with a restore rehearsal and order/pass
fingerprint comparison. Keep existing pass lookup available throughout.
No automatic hosted schema changes or destructive resets are part of #443.
