# Studio scheduling rehearsal · #296 RD-03 and #344 RD-02

This review branch connects the Studio Drops screen to the private offer, inventory, creator rate and settlement candidates. It uses a synthetic Prosper restaurant. No hosted database, customer route, real login, payment or messaging service is connected. Existing browser drafts stay in place. No cutover or migration is authorized.

## Try a run

1. Run `npm run preview:studio` from the commerce checkout. Open the printed loopback URL in two separate browser profiles. Use the two temporary keys in the terminal. Keys expire with the two-hour session or when the process stops. Never share or commit them.
2. In the founder profile, choose **New Drop**. Review the sample dish, video, ingredients, allergens, $25 price, 25 units and kitchen prep. The first Thursday at least two calendar days out and the following Friday are editable Central time defaults. Check holiday availability manually. The $1.03 processing input is an estimate, and the creator fee reserves the new-buyer rate. Confirm the allergens explicitly and save the draft.
3. Refresh the restaurant profile. Check the exact offer, video and pickup times, then confirm. The restaurant does not see internal processing, creator costs or budget notes.
4. Refresh the founder profile and review the contribution. Negative contribution needs an explicit founder budget note. Choose **Approve schedule**. This changes the rehearsal database only. Check that a price edit resets both approvals. A quantity decrease alone preserves them. Use a new Drop for a different dish.
5. Stop with Ctrl+C. Drafts survive a restart under the ignored `test-reports/studio-local-v1` directory. Use `npm run preview:studio -- --temporary` for a disposable session. The server uses sample data only. Keep this local directory out of artifacts.

## Verification and scope

- `npm test` includes six Studio tests covering disk persistence, duplicate writes, stale revisions, restricted views, revocation, approval invalidation, negative margins, paused restaurants and Central daylight-saving boundaries.
- Run `bash scripts/cashier-local/native-test.sh studio-planner` with initdb and pg_ctl on PATH and pg in NODE_PATH to exercise the same suite with independent PostgreSQL connections. Fifty saves must agree on one draft, twenty confirmations must yield one success, and a price edit racing approval must never approve the new price. Losing decisions must return a refresh prompt without a database deadlock.
- `node scripts/studio-local/smoke.mjs` uses two browser sessions and a temporary database. Set CASHIER_CHROMIUM for a separate Chromium executable. The smoke test saves images under test-reports. Default Studio still loads the legacy view outside this development launcher.
- The server maps each key to a synthetic verified session. A session and the restaurant scope never come from draft fields. A separate request identifier protects duplicate saves. A stored revision guards concurrent writes even when a quantity reduction leaves the offer version unchanged. Both explicit decisions reuse the one-use ticket path. The receipt on approval, the server-side commission estimate and the final scheduling decision share a transaction.
- The adapter deliberately limits media to bundled examples, supports a single restaurant, and writes one dated batch per new Drop. It does not import localStorage records, copy a prior run into a new batch, publish offers, or implement a real seller login. The two local keys are for testing, with no assurance of two human operators.
- Keep #296 open for real authenticated principals, independent role provisioning, scoped runtime grants, immutable media, target verification, backup and restore rehearsal, independent review and owner permission before any staging migration. Keep both release gates intact.

## Mobile review on the protected staging project

Use the commerce review deployment of **hellodrop-staging** at `/studio/mobile`. Open that same preview link in Safari on each device. Sign in to the project owner's Vercel account. Do not create a bypass or sharing link. The separate unprotected Studio project, custom domains, other branches and production must not serve the review. The preview flag `HELLODROP_MOBILE_REVIEW=rehearsal-v1` belongs only to the commerce review branch on this protected project. Keep Vercel Authentication on and team membership restricted. Disable the flag and retire old previews before changing the access policy.

Tap **New Drop**, change the sample fields, select allergens, then tap **Save draft**. Rotate the screen and reload. Use **Simulate restaurant confirmation** followed by **Approve test schedule**. Edit the price to verify the approvals clear. **Remove** deletes a practice Drop. Camera and library previews stay on the device for the current edit and are discarded on save. Use sample data only.

- **Shared drafts** uses one dedicated private Vercel Blob JSON file. Connect the private store to Preview on the staging project only, preferably via scoped OIDC. Review sync on returning to Safari, every 30 seconds on a visible idle board and on Refresh. Edits use revisions and conditional writes. A conflicting edit requires a refresh. Unfinished edits are never overwritten by background refresh.
- **This device** indicates that the deployment has no storage binding. It keeps samples in that browser on that origin. Rehearsal data never migrates into the shared store. A storage error does not automatically redirect shared writes to browser storage.
- This is a single-operator simulator. Its action log and approvals have no production authority. There are no SQL migrations, real restaurant identities, publication, checkouts, payouts or messages. The two distinct verified principals required for real approval remain covered by the separate local database rehearsal and #296.
- After building, run `node scripts/studio-local/mobile-smoke.mjs` and repeat with `--webkit`. Both use a local server and isolated sample data. Set CASHIER_CHROMIUM if necessary.
