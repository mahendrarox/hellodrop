# #322 · Settlement and launch readiness

**Decision for this review candidate: keep live payments off.** Owner sign-off remains open on every item below. The branch adds a disposable PostgreSQL candidate, scoped adapters, tests and a staging-only sample statement at `/settlement-preview`. No hosted migration, transfer, email or SMS is part of this change.

## What can be verified

| Criterion | Evidence | Limits |
|---|---|---|
| RD-01 | Compare each test payment, intent, currency, amount and refund total against a complete run export. Check the original count, unresolved units, late additions and the admin audit. Failed and overdue jobs, notice faults, stale holds, incidents, unresolved payments and failed transfers reach a fixed simulated admin inbox over two channels. | A scheduler, authenticated provider data source, real signature-handler connections, restaurant phone confirmation and external alert delivery require integration. |
| RD-02 | A run has one settlement ID. Start after 48 hours only with fresh matching evidence and no held, pending-payment or refund work. A second start requires reconciliation. The simulated provider commits a single receipt independently of local completion. Tests cover restart, failed attempts, parallel calls and late refunds. | There is no payment-provider client for transfers. The provider simulator can prove a missing receipt means unpaid. A real timeout cannot establish this and must leave the transfer unresolved. |
| RD-03 | Disposable installation rollback, startup/isolation guard fixtures, scoped pause, existing pass redemption, the hidden-owner decision model, and mobile/desktop feature checks. | No deployed credentials were read. The test compares synthetic account identifiers. The hidden owner test is a visibility decision only. A protected staging review and real owner verification are outstanding. |

## Settlement and recovery

The reuse check found no existing transfer implementation in HelloDrop or the available DealsPro application. The candidate uses the #319 inventory ledger, #320 payment reconciliation and count snapshots, and #321 authenticated principals, full refund obligations, settled claim net amounts and financial effects.

- Use `db/candidates/001_inventory.sql` through `005_settlement.sql` in order in a disposable test database only. No SQL grants are added outside test fixtures. The administrator can inspect statements by state, reconcile a run, initiate settlement and pause a scope. The worker imports a complete test export, records finished-run metrics, monitors jobs and reconciles transfer receipts.
- The server clock decides cutoffs. A matching full export must be at most 15 minutes old. A provider-only payment blocks reconciliation and raises an alert. Use the #320 verified event intake to establish a missing payment before repeating the export. A local payment with no pass or refund goes through #321's full-refund obligation. All totals use integer cents. The statement snapshots the creator fee as zero while the creator program is off. Unavailable creator and feedback analytics are null.
- The v9 T-80 fixture sells ten $25 units. Two full refunds leave $200 eligible, $30 commission and $170 net. Processing and creator fees come from HelloDrop's commission. R-22 and T-82 keep the payout unchanged for an honoured chargeback while recording a creator reversal obligation. The earlier archived chargeback rule is superseded.
- A later restaurant-fault refund debits the original claim net once. In T-81 that is $21.25. The next statement itemizes the debit, caps it at available payout and carries the remainder. R-23 records invoice amounts still outstanding after 30 days. Goodwill stays with HelloDrop. A zero-net cycle records a simulated receipt for accounting. A real provider integration must close those cycles without a money transfer.
- If a refund starts before transfer acceptance, the worker blocks the transfer and requires reconciliation. If the transfer was already accepted, receipt reconciliation finalizes the original sale lines and captures any intervening restaurant-fault refund. A statement is queued once in a simulated outbox. No actual email is sent.
- The sample UI uses fixed example data. The two example runs illustrate retry and adjustment handling independently. The QR, cashier and settlement screens do not access customer data or enable payments. Real admin session wiring, complete job scheduling and provider integration remain open.

## Section 13 owner checklist

| Open gate | Evidence still needed |
|---|---|
| Environment separation | Confirm distinct deployed database, payment and SMS credentials using approved metadata. |
| Staging restrictions | Confirm test keys, transactional allow-list and blocked unapproved recipients in hosted staging. |
| Notice signatures | Confirm payment and SMS signature checks in both environments, including failures. |
| Regression suite | Pass all Phase 1 and 2 section 16 cases and existing checks on the delivered revision in staging. |
| Concurrent checkout | Repeat T-20 and T-27 with 50 customers on approved staging. Local or CI races provide supporting evidence. |
| Owner-only verification | Separately authorize and perform the hidden production payment, scan, refund and settlement. |
| Alert delivery | Confirm intentional failures reach the staffed admin by both text and email within five minutes. |
| Emergency stop | Exercise the deployed pause and confirm existing passes still open and redeem. |
| Recovery | Demonstrate approved backup, restore and rollback for every hosted change. |
| Tax | Decide treatment of prepaid passes. |
| Texas expiry | Confirm applicable prepaid-pass expiration rules. |
| Refund copy | Approve final refund wording. |
| Messaging consent | Confirm consent wording meets provider requirements. |
| Wallets | Validate Apple Pay and Google Pay inside Instagram on current iPhone and Android hardware. |
| Support | Staff a support number through every pickup window. |
| Creator launch | Before activation, confirm disclosure language and creator tax handling. |

Claude independently reviews the candidate commit. Owner approval is required for merge. No checklist entry is changed by a passing test or a preview visit.
