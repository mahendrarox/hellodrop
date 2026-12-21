# #387 · Prosper shared holds, staging preparation only

The opt-in Prosper route uses a shared server database. The original preview stays in place when disabled. This candidate stops at a five-minute reservation of a fictional tray. There is no card form, SMS, real contact capture, live customer data, provider session or automatic release. A timed-out hold stays unavailable pending resolution. This single-run fixture intentionally allows only one hold per browser. No cashier, earnings or approval controls are exposed by the buyer route.

## Isolated checks

Use Node 22, PostgreSQL 17 binaries on PATH via pg_config, and a non-root account. Run from the repository root after npm ci.

```sh
INVENTORY_NATIVE_TEST=1 node --import tsx --test tests/unit/preview-holds.test.ts
npm run test:e2e -- uc387-preview-hold
```

- [#387 RD-01] N-10, R-20, T-73. Disposable cluster only. Actor logins remain separate. The preview login receives two functions only. Test direct denials, version mismatch, no selection or approval, and pause. Retain the original actor and version invalidation suites.
- [#387 RD-02] C-7–9, C-26, T-26/T-42. Require the exact preview origin, server-signed browser identity and reserved fictional numbers. Database role access is independent of buyer input. Verify retry and cross-browser behavior.
- [#387 RD-03] C-1, D-19, T-12/T-20/T-21 hold portion. Two browser contexts on the Next build exercise the feed and sheet. Two independent database clients race for one remaining tray. A hold does not constitute a sale.

## Before hosted use

1. Preserve the #296 stop. Verify the staging project against the protected mapping, inventory the actual schema, roles, grants, migrations, extensions, authentication and storage, and confirm backup coverage privately. Encrypt the staging export offsite. Restore it to an isolated PostgreSQL 17 instance and compare checksums, objects, data, grants, RLS and sentinel queries. A synthetic cluster does not satisfy recovery.
2. Require independent review and separate owner authorization for the exact migration plan. All SQL here is outside automatic migrations. No role creation, seed, feature flag or approval is part of a hosted rollout. The dedicated preview login must have no elevated attributes or memberships. Recheck grants and denials on the restored copy. Preserve restaurant and founder decisions on the exact offer. The selection must identify one fictional Prosper family tray from the designated preview kitchen, with its matching approved version and the matching biryani media. Do not use customer data.
3. Only after separate authorization, verify the server connection from the intended preview environment. The adapter expects a protected production ref distinct from the staging ref and a matching staging project URL. Dedicated preview-only settings are HELLODROP_PREVIEW_POOLER (regional transaction pooler hostname), HELLODROP_PREVIEW_DB_PASSWORD (restricted login only) and HELLODROP_PREVIEW_SIGNING_KEY (32 random bytes in hex). The local socket option is rejected on Vercel. No database URL, privileged service key or provider credential is needed by this adapter.
4. Activation requires a separate decision. HELLODROP_SHARED_HOLDS must be on, LIVE_PAYMENTS and CLAIMS_PAUSED explicitly off, HELLODROP_ALLOW_SMS explicitly false. Only the exact deployment hostname may use the endpoint. To stop new holds, pause claims. Preserve existing holds and reconcile before switching back. Never reset or delete the hosted ledger.

## Manual iPhone check after approved staging

Open the verified deployment in Safari at /prosper without a referral. Check the red Reserve button, full pickup date, fictional restaurant and quantity limit. Use 202-555-0100 for four trays. Close and reload. Check that the list, card and sheet all say one left. In Private Browsing use the same number and check for a wait message with no personal hold details. Use 202-555-0101 for the last tray. Return to the first tab and expect All being claimed. No charges or messages. Report the first mismatch before any release decision.
