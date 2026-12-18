# #322 · Restaurant settlement and reconciliation

Local review only, built over #324 at f593ab5. No hosted database changes, payment requests, customer messages or remote writes. The candidate uses a disposable database created from 001 through 006. The 004 changes make creator reversals idempotent across disputes and refunds, and permit incident-backed refunds after no-show expiry. Rehearse an explicit forward migration for any environment that already has 004.

## Inspect the money

Run `npm run preview:settlements` and open the printed loopback address. Select failed and use the reconciliation button. The synthetic transfer completes once. Select a completed run to open a printable seller statement. Reloading the page retains state until the process stops. `npm run preview:settlements -- --export` generates standalone restaurant and admin HTML snapshots beside the local checkout. The snapshots have no payment controls.

| First example | USD |
|---|---:|
| Ten $25 orders | 250.00 |
| Two full restaurant-failure refunds | −50.00 |
| Eligible sales | 200.00 |
| Restaurant share | 170.00 |
| HelloDrop commission at 15% | 30.00 |
| Ten simulated processing fees of $1.03 | −10.30 |
| Two new-buyer creator earnings of $1.50 | −3.00 |
| Run contribution before overhead | **16.70** |

Processing amounts are illustrative provider inputs. No subscription revenue, tax, fixed costs or unreported fees are included. The single-order forecast reserves the highest offered creator rate plus estimated processing and other variable cost. A negative forecast requires a founder budget note before the exact version can pass approval. The restaurant and founder approvals remain independent. Actual losses are possible, including a fully refunded run that still costs processing fees. They trigger review without withholding an owed seller payment.

The one-page statement separates prior deductions and HelloDrop-funded refunds. A $25 restaurant failure after payout creates a $21.25 deduction on the next eligible settlement for that restaurant. The associated $3.75 commission is surrendered on the original run. A full debit that cannot fit waits for another settlement. At 30 days a remaining unreserved debit produces a simulated invoice. The admin contribution includes recoverable amounts and assumes collection. It is not a bank balance. Review collections separately.

## Operations and recovery

- The server passes the verified staff session. No schema grants are exposed. The global, area and run pause controls block new holds. Existing reservations resolve and pass access, redemptions and refunds continue.
- Invoke `financeTick` every minute in a future private scheduler. The database selects statements due every 15 minutes. Run `monitor` separately for independent outage detection. The local tests drive both functions directly. Counts exclude unresolved holds at the 15-minute deadline. Confirming a late order triggers a correction. After the offline pickup grace period, paid no-shows expire and remain payable.
- Compare a trusted, complete run-scoped provider snapshot against the ledger. Missing, disputed, incorrectly refunded and mismatched payments can block a new transfer. A confirmed orphan with no matching hold or review is queued for a keyed simulated refund. Only subsequent provider evidence clears it. A real adapter must verify the account, scope, pagination, receipt and currency, and recheck claim ownership before acting.
- Due time is pickup end plus two days. Reconciliation must be fresh. A lease fences workers and the settlement ID is the stable transfer key. Recovery checks the provider before creating any transfer. Uncertain results remain unresolved. A late refund after a confirmed transfer is accounted against its frozen claim allocations. With no confirmed transfer and changed refund or dispute totals, retry refuses the stale amount. Manually reconcile the provider result and reserved deductions before any corrective entry. Never generate a fresh transfer key to bypass a hold.
- The local notice queue uses synthetic recipients and stable event IDs. An adapter must deduplicate by ID. Receipts and statements contain no customer phone, pass code or pass URL. The admin preview uses only synthetic data. Keep it private.

## Verification

- `npm test` runs type checking, 475 tests including the PGlite settlement cases and the legacy RTM consistency check. Active v9 IDs are in the remap. The legacy browser suite is separate.
- `bash scripts/cashier-local/native-test.sh settlement` runs the ten settlement tests with local initdb, pg_ctl and pg. Twelve simultaneous retries exercise separate PostgreSQL connections. The script uses a fresh loopback database and throws it away.
- `node scripts/settlement-smoke.mjs` and `node scripts/cashier-local/smoke.mjs` exercise Chromium at 390 pixels. Set CASHIER_CHROMIUM to a local executable as needed. The statement check also verifies one printed Letter page.
- The Next.js build uses synthetic staging configuration and disabled payments and messaging. These private workers and demos are separate from the deployed app.

## Still open before activation

Keep the repositories local pending the privacy change. Obtain independent review and complete approved staging migration, rollback and backup restore rehearsal. Integrate Studio authentication, approval and pause controls, merchant account validation, provider transfers, verified disputes, independent scheduling and real delivery adapters. Add feedback scores once feedback exists. Verify failure alerts for payment and SMS signatures, payouts, liveness, and actual recipient delivery. Review corrections for unresolved transfers and invoice collection.

Section 13 still requires isolated hosted credentials, staging allowlists, verified webhook signatures, the staging acceptance suite and 50-customer races, pause and alert drills, hidden owner-only access and discovery exclusion, and the separately approved real owner transaction. Confirm tax and Texas expiry treatment, refund and SMS consent language, creator disclosures and taxes, staffed support, and in-app wallet checks on iPhone and Android. Live enablement remains off. T-84 is only partially exercised by presentation tests.
