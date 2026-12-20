# P2c • #321 — restaurant QR redemption, cancellation and refunds

Review candidate stacked on #350 / #320. Apply `004_redemption_refunds.sql`
only after 001–003 in a **disposable database**. No hosted migration, credentials,
real refund/charge, external message, customer or cashier provisioning, production
release or owner merge is authorized.

## Reused from DealsPro

Source commit `d5dcf4dbcd00d8d75985438779b8bcc151cadf1e`:
`app/api/redeem/route.ts` and `migration-014-capture-existing-schema.sql`
(`redeem_order_atomic`) use a single atomic conditional transition, one successful
scan and duplicate refusal. HelloDrop preserves that pattern inside run/claim
locks, adds verified restaurant identity, hours, code throttling, pickup-list
audit and offline conflict handling. Unlike legacy DealsPro, the cashier's
responses never include buyer phone, order ID, or another restaurant's details.
`app/api/webhook/stripe/route.ts` uses a full refund by PaymentIntent; this
candidate uses the same full-payment-intent pattern with a durable obligation,
attempt key, matching receipt, hourly retry and isolated simulated provider.
No live Stripe SDK/API call is wired.

## Executed boundaries

- **RD-01:** named login-bound cashier principal, own restaurant, full redemption,
  duplicate first pickup time, 5 wrong attempts per minute, pickup window,
  scoped final-count list, timestamped offline entry within 24 hours, invalidated
  list items and conflict incidents. Separate native PostgreSQL sessions race
  scan vs refund, with the winner applying one transition. Code parser accepts
  exact configured-origin pass URL or the printed code (keyboard/scanner input).
- **RD-02:** cancellation atomically blocks new claims and refunds already-paid
  claims; active holds remain reserved until confirmed provider status, using
  #319 recovery; #320 late test payments after cancellation create refund
  obligations without issuing a pass. Fifty synthetic checkouts, duplicate
  notices and independent-session cancellation race exercise capacity.
  Refund success never changes another claim or reissues an invalid pass.
- **RD-03:** full claim refund, immediate invalidation and unsent-pass suppression,
  before-cutoff reopening, retained first sell-out, after-cutoff sold inventory,
  protected admin/cashier operations and incident assignment/resolution, two
  restaurant-failure incidents in 60 days pause sales (including new holds on
  an existing run; outstanding valid pickups remain redeemable). Unexpected
  closure cancels current approved runs and records one incident for the
  closure. A used-pass cashier refund is refused and sent to admin. No-show
  becomes unavailable at pickup end; terminal classification waits for the
  24-hour offline entry grace, does not refund, and retains sold inventory.
  Goodwill is HelloDrop-funded. Restaurant failure/cancellation is restaurant-
  funded; a synthetic already-settled claim yields the exact stored net
  adjustment, never a payout. Actual settlement and creator ledgers are later
  slices. Effects table records simulated refund/apology/feedback/earning work
  only. Retry after a confirmed failed provider refund uses a new attempt;
  ambiguous response or pending provider refund retains the same attempt/ref.
  Old unknown attempts outside a conservative idempotency horizon require review.

## Remaining release gates

#344/#319/#320 and F1b/F2 approval, parent full-suite regressions, exact-head
Claude review and owner merge approval. The sample `/cashier-preview` is a
staging-only client fixture, not a deployed cashier authorization or database
connection. The #320 sample pass and this cashier share the same synthetic
code and token; the fixture accepts that exact same-origin preview QR link. QR input supports a link or short code; actual camera/scanner
hardware integration, code-entry/list printing/administration with live scoped
identity, session issuance and secure role provisioning remain integration.
Connect trusted provider refund verification & expiry/reconciliation workers
in Stripe **test** mode with verified existence, amount and status before any
actual test refund. No scheduler, real messaging, compensation transfer,
settlement adjustment execution, creator earning or feedback send is wired.
The synthetic financial ledger uses a stored net record rather than guessing
commission; #322 must enforce settlement waiting for pending refunds and actual
adjustment balance. Admin support intake and authenticated UI remain gated.

References: [Stripe full refunds](https://docs.stripe.com/api/refunds/create),
[refund object](https://docs.stripe.com/api/refunds/object),
[idempotent requests](https://docs.stripe.com/api/idempotent_requests).
