# HelloDrop release and recovery

| Host | Project | Serving environment | Database |
| --- | --- | --- | --- |
| www.hellodrop.ai, studio.hellodrop.ai | hellodrop-studio | Production holding pages | None |
| staging.hellodrop.ai | hellodrop-studio | Older protected preview | Verify staging pin before use |
| staging-site.hellodrop.ai, staging-studio.hellodrop.ai | hellodrop-staging | Preview | Dedicated staging database only |

The two public aliases serve the approved logo release. Verify live alias bindings in Vercel before release. Keep deployment addresses and inventory private.

Git deployment is disabled on every branch, including main. A push runs GitHub checks. It does not build on Vercel or assign a domain. An approved release builds the named SHA without alias assignment, verifies the build identity and public route manifest, then moves only the approved aliases. Supply the reviewed SHA as VERCEL_GIT_COMMIT_SHA for an explicit build if Vercel does not supply it. Verify the served SHA before moving either alias. Each merge, deployment, and alias move needs founder approval.

Keep Vercel Authentication with Standard Protection enabled on hellodrop-studio. The two production aliases are public and staging.hellodrop.ai requires Vercel sign-in. Never attach an access value to a URL. For recovery, keep the last verified safe public release available privately. If only one alias moves, keep it there and retry the other. Fix forward if an older release would reopen Studio or the listing.

The staging build needs HELLODROP_STAGING=1 (Preview only), HELLODROP_ENV=staging, a matching legacy environment if present, and a non-production Vercel target. Keep LIVE_PAYMENTS off. Keep the staging pin distinct from production and keep real SMS disabled. The public build needs no provider secrets.

If set, legacy environment aliases must agree with canonical settings:

| Setting | Production | Preview staging | Local staging |
| --- | --- | --- | --- |
| `DEALSPRO_ENV` | `production` | `staging` | `staging` |
| `DEALSPRO_ALLOW_SMS` | unset | false | false |

Staging smoke uses the deployment event SHA. Daily drift compares with main. Both and the promotion preflight require authenticated access to protected staging; anonymous sign-in redirects are failures. The three-host version preflight also requires all three aliases to serve the same SHA. A green local public-build check does not establish either condition. No successful hosted smoke is claimed before an authorized staging deployment.

Delivery PR notifications run without checkout or write permission. The trusted default-branch reconciler reads all PR states on workflow completion and hourly; scheduled and manual reconciliation cover missing events for conflicts and approvals. Audit and label application have separate permissions. Verify both paths after merge.

## Temporary `/d` rewrite

The PR #128 `/d/:id` rewrite in `next.config.mjs` is TEMPORARY: a workaround for the
preview 500. It is to be explicitly reverted at the server-side-store milestone, when
`/d/:id` becomes a real server route for customers' fresh browsers.

## Rule

**No production promotion during a live Drop window.**
