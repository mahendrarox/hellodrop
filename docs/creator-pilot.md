# Creator pilot · #324

**Disabled review candidate.** Based on #360 with the proposed creator-first
amendment in [#343](https://github.com/mahendrarox/hellodrop/pull/343) at
`fba3029`. Its 24-hour most recent eligible click and $1.50/$0.75 pilot
rates differ from the older seven-day policy on the parent branch. The
amendment, identity and commerce stack still require independent review
and owner acceptance. No activation, promotion or database grant is part
of this change.

## What to try

On a staging build open `/creator-preview`. Choose **Get my link** and
**Open sample Drop link**, browse Prosper and open the sample biryani QR
pass. The earnings tab illustrates a weekly statement, unknown result,
unpaid reconciliation and one sample manual receipt. These screens use
fixed examples. The links stay inside the preview. No actual checkout,
tracking cookie, media submission, share, SMS or payout occurs.

## Implementation and reuse

- Adapted the strict channel normalizer from DealsPro `d5dcf4d`
  (`lib/attribution/tag.ts`) and clipboard handling from its admin share
  panel. A label or clipboard operation never grants credit.
- The private test service uses #323 code-verified sessions and the #319
  hold transaction. Eligibility requires the staging flag and the disposable
  database switch. Server-issued navigation tickets expire after 90 seconds
  and are consumed once. A reload cannot requalify a visit. Approved metro
  coverage is checked both at click and hold, including cross-city browsing.
  An invalid latest referral prevents fallback to an older click.
- Referral and rate snapshots travel in test checkout metadata. The server
  ledger is authoritative. #320 accepted payment consumes a reserved visit.
  Terminal nonpayment releases it without changing the original clock. A
  duplicate customer/run cannot earn again. The first accepted payment
  selects the acquisition rate once, including organic purchase history.
  The phone is a private deduplication key only. An unverified identity or
  competing first hold requires review. No payment card data is collected.
- #321 redemption plus fresh #322 reconciliation makes an eligible amount
  payable. Refunds and chargeback effects void it or create a single debit.
  A period starts on Monday. Unpaid prior balances carry forward. One
  outstanding payout per creator is allowed. Unknown outcomes stay locked.
  A confirmed unpaid retry keeps the same ID and must still qualify. Staff
  can close an unpaid period before regrouping. An adjustment exceeding
  the balance carries until there is a positive net. No transfer client exists.
- Reports expose counts and sums per creator. Internal shadow windows compare
  elapsed times on observed holds only. They never recalculate commissions
  or establish incremental sales. Review after 10–20 runs with campaign,
  contribution, redemption and repeat-purchase evidence.

## Verification and gates

Run the numbered SQL candidates through 007 only in disposable PostgreSQL.
The unit suite installs and rolls back the schema and uses synthetic users,
test-payment notices, redemption fixtures and simulated receipts. Native
PostgreSQL exercises parallel holds and payments. Playwright covers both
sample flows at phone and desktop widths.

Before integration, require verified server ownership of staff identity,
browser credentials, external-navigation signals and media inspection.
The adapter assumes these inputs are trusted and has no public API.
Media review covers versioned references, dimensions, duration, disclosure
and approval. Transcoding, upload storage, social publishing, live anti-fraud
signals, scheduled notices, secure operator screens, and the provider
receipt source remain unwired. No production user or existing offer is enrolled.
Founder budget exceptions apply to the pilot fee policy. Hosted launch
gates and both existing publication approvals remain separate.

T-68 is open. On separately authorized staging, test a real Instagram
link through test checkout to the private pass on iOS and Android.
Check browser changes before and after code sign-in, expiry and refund.
Review creator terms, tax, disclosure, access, backup and recovery evidence
before enabling anything. Claude reviews the exact commit. The owner
decides whether to merge.
