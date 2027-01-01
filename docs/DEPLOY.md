# HelloDrop release and recovery

## Domain inventory and production boundary

Observed in Vercel on December 31, 2026 (Dallas). Read the configured domain and the active alias separately. Verify each again before an operation. Keep deployment IDs, internal addresses, customer data and credential values out of the repo.

| Host | Configured project | Active alias or redirect |
| --- | --- | --- |
| www.hellodrop.ai | hellodrop | hellodrop-studio production, source 92822cae4cf2 |
| hellodrop.ai | hellodrop | HTTP 308 to www.hellodrop.ai. Alias metadata references hellodrop-studio preview e166b455ccf2. The redirect terminates at the www production build. |
| studio.hellodrop.ai | hellodrop-studio | Same production deployment as www |
| staging.hellodrop.ai | hellodrop-studio | Legacy preview 6461e2320eb0, excluded from planned staging releases |
| staging-site.hellodrop.ai | hellodrop-staging | Private customer preview 4d07bfd286db |
| staging-studio.hellodrop.ai | hellodrop-staging | Same private staging deployment as staging-site |

Treat **hellodrop** and **hellodrop-studio** as production. A production release in hellodrop can reclaim www if production domain assignment runs. A blank Git branch does not rule out a release. Manual aliases do not move the configured domains. See [Vercel domain transfers](https://vercel.com/docs/domains/working-with-domains/transfer-your-domain). Never release from hellodrop to correct this split. The staging writer must be scoped exclusively to hellodrop-staging. Refuse any other project, public or legacy hostname, mismatched domain owner or unknown access scope.

## Consolidation proposal and recovery

1. Obtain separate founder approval for a change window and rollback. Freeze releases from both public projects. Verify Git links, hooks, historical refs and automatic production domain assignment. Privately record the verified public production deployment, domain ownership, redirects, protection, DNS and TLS before proceeding. Confirm private routes are inaccessible. Stop if a safe production rollback cannot be verified.
2. Keep hellodrop-studio as the sole production project. It already serves both public surfaces and matches the production pin. Under that approval, prevent automatic assignment during the move. Align the configured www domain with its already verified production deployment, then move the apex configuration preserving the 308 to www. Verify ownership, alias, TLS, redirect, active commit and public-only route checks after each step. Keep studio on the same verified build. Keep both staging role hosts on hellodrop-staging. Retain the old project for recovery, with no release authority.
3. Stop on drift or partial failure. Under the approved rollback restore prior domain ownership and redirect settings, then restore the verified production bindings for www and studio. Recheck the apex 308, TLS, both public surfaces and private route denial. Never use a preview as a public rollback. Keep both release paths frozen until verified.
4. Retire the legacy staging address from verification dependencies before enabling private staging automation. Removal of a Vercel domain or historical credentials is a separate owner action. The production replacement must build the approved source anew in the production project. Never promote a staging deployment.

This revision sets git.deploymentEnabled to false for every branch, including main. Expect checks only. Confirm provider settings independently before merging. An approved release builds the named SHA without alias assignment, verifies the build identity and public route manifest, then moves only the approved aliases. Supply the reviewed SHA as VERCEL_GIT_COMMIT_SHA for an explicit build if Vercel does not supply it. Verify the served SHA before moving either alias. Code merges require exact-head Claude PASS and green checks; production, domains, credentials, hosted DB installs, real payments and messages require separate founder approval. Staging publishing remains disabled until its one-time owner activation.

Keep production deployment protection in force. Check the public holding pages, apex redirect and the anonymous challenge on protected previews independently. Never attach an access value to a URL. Use the recovery plan above if only one binding moves.

HELLODROP_LOCAL_REHEARSAL=1 is for keyless local loopback only, forbidden on Vercel. Never set it on a hosted build.

The staging build needs HELLODROP_STAGING=1 (Preview only), HELLODROP_ENV=staging, a matching legacy environment if present, and a non-production Vercel target. Keep LIVE_PAYMENTS off. Keep the staging pin distinct from production and keep real SMS disabled. The public build needs no provider secrets.

If set, legacy environment aliases must agree with canonical settings:

| Setting | Production | Preview staging | Local staging |
| --- | --- | --- | --- |
| `DEALSPRO_ENV` | `production` | `staging` | `staging` |
| `DEALSPRO_ALLOW_SMS` | unset | false | false |

## Before every merge and release

1. Privately record timestamp, current main, PR SHA, CI, independent review, Vercel project Git links, branch settings, triggers, hooks and domain bindings. Check the separate hellodrop marketing project too. Do not assume a project is disconnected because a response omits fields. If main can move an alias, stop.
2. Resolve all six domains above to project, target, deployment ID and source SHA. Record expected impact and known-safe rollback IDs privately. Check URL and database pins and the no-live-Drop rule. Require the founder's approval for restricted operations; an ordinary reviewed code merge is not a release approval.
3. Resolve again immediately afterwards. Stop on unexpected drift. Keep known-safe assignments intact. Recovery requires separate approval and a verified safe build, never automatic promotion.

## Environment contract

Public holding builds need no payment, database or SMS credentials. Never install live keys to fix holding-page startup. The following names apply to the staging application only:

- HELLODROP_ENV=staging, HELLODROP_STAGING=1, LIVE_PAYMENTS=off, HELLODROP_ALLOW_SMS=false. Legacy DEALSPRO_ aliases must agree if set.
- NEXT_PUBLIC_SUPABASE_URL must match HELLODROP_STAGING_SUPABASE_REF and differ from HELLODROP_PRODUCTION_SUPABASE_REF. Keep HD_ACCESS_DIGESTS and HD_REHEARSAL_KEY private. The pilot also needs HD_PILOT, HD_PILOT_SERVER and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.
- Leave Stripe settings absent for simulation. Only an authorized Stripe test rehearsal uses HD_STRIPE_TEST=1, a test STRIPE_SECRET_KEY and HD_TEST_WEBHOOK. Do not enable a provider for smoke testing.

## Protected smoke

Owner-dispatched smoke remains available for an approved immutable Preview. The staging publisher is off by default and listens only to successful push CI on main. No deploy hook, branch-only build, PR credential access, production promotion, or database installer. The legacy staging address is excluded; do not move it.

### One-time owner setup (do not activate until reviewed)

1. In Vercel, confirm hellodrop-staging is linked to this repository, main is a **Preview** branch (not the staging project's Production Branch), its only configured custom domains are staging-site and staging-studio with no automatic branch/custom-environment assignment or redirect (provider-generated vercel.app names must belong to this project), both point to the same known-safe Preview, and protection is on for both. If any condition differs, stop for separate approval; do not move a domain or change either public project.
2. Confirm exact-main Preview settings: HELLODROP_ENV, HELLODROP_STAGING, LIVE_PAYMENTS, HELLODROP_ALLOW_SMS, HELLODROP_STAGING_SUPABASE_REF, HELLODROP_PRODUCTION_SUPABASE_REF, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; HD_STUDIO_PROJECT_ID, HD_STUDIO_REF, HD_STUDIO_POOL, HD_STUDIO_SETUP, HD_ACCESS_DIGESTS, HD_REHEARSAL_KEY, HD_PILOT_SERVER, HD_STUDIO_PASSWORD, HD_RUN_PASSWORD, HD_PILOT, HD_CUSTOMER_REHEARSAL_V2. Recheck whether HD_STUDIO_RUN, HD_STUDIO_TRIAL and HD_CUSTOMER_REHEARSAL_BOOTSTRAP_VERSION pins are intended. Do not broaden to all Preview branches or copy public credentials. Keep Stripe/messaging off. Before activation, separately obtain approval and verify the backup, restore rehearsal and outstanding staging migration prerequisites (013–018 as applicable); do not install any migration during this code-only setup. Do not publish current code against an incompatible staging schema.
3. Vercel Account Settings → Tokens: create an expiring token scoped to the individual hellodrop-staging project, never All Projects. The metadata token must be separately scoped to that same project (use only for reads; Vercel project tokens may permit writes). Confirm the exact Git SHA + main ref deployment path and alias API are supported for the project-scoped token; until validated, do not enable. Confirm provider-level production access denied, including both hellodrop and hellodrop-studio.
4. GitHub Settings → Environments → private-staging, allow protected main only. Environment variables VERCEL_ORG_ID and STAGING_PROJECT_ID; environment secrets STAGING_DEPLOY_TOKEN, STAGING_READ_TOKEN, STAGING_AUTOMATION (staging protection bypass), STAGING_CUSTOMER_SESSION and STAGING_STUDIO_SESSION (distinct unexpired synthetic role cookie values). No values in issues, chat or logs; rotate sessions and tokens before expiry. No repository-wide deploy credential. Leave repository variable STAGING_AUTO_DEPLOY unset until review and explicit activation.
5. After activation CI completion triggers the immutable Preview build only for latest main; verify protected candidate version, then explicitly assign only the two staging role aliases, check the served identity and run protected smoke. Disabled or superseded runs skip; if explicitly enabled, missing credentials/configuration fail and alert before provider requests. Drift or failure alerts and halts, never promotes or retries a write blindly. Daily drift follows the role alias after activation; before activation an optional STAGING_DEPLOYMENT_ID can pin an approved deployment.
6. Stop: unset STAGING_AUTO_DEPLOY and revoke the dedicated writer. For a failed/partial assignment stop releases, privately verify old staging Preview ID, SHA, project, protection and both configured role domains; with founder approval rebind only those two aliases to that known-safe staging Preview and run smoke. No automatic rollback or public alias changes.

The API/branch configuration and credential support remain unverified against the hosted project; mock tests do not prove hosted success. The verifier checks deployment and aliases before and after read-only probes. It checks only staging-site and staging-studio on the approved hellodrop-staging preview and require exact environment and commit. Guest pages must require login and authenticated pages must open directly. Redirects, missing credentials, stale identity or the older split-host layout block verification. Local tests do not establish hosted success. This check never deploys or moves aliases. Do not promote the staging app onto public holding hosts.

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
