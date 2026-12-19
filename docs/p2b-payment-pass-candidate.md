# P2b • #320 — payment confirmation and private QR pass (review candidate)

Stacked on #349 / #319. Offline candidate SQL after `001_inventory.sql` and
`002_reservations.sql`, not a hosted migration. No production routes, test checkout
activation, real messaging, Stripe charge or refund. The only routable surface is
the staging-only synthetic `/pass-preview` (no customer records).

## Evidence and boundaries

- **RD-01** — verify HMAC of the unmodified bytes and timestamp, reject non-test
  events, commit inbox before acknowledging, process independently in atomic
  transactions, serialize session/intent/run and deduplicate event receipt. A
  terminal unpaid notice alone cannot release a hold. Trusted recovery checks
  test-provider status after two minutes; if paid, the injected read-only event
  history adapter consults completion evidence. A missing or ambiguous history
  retains the hold and records an incident. Stripe event creation is precise to
  seconds, not a guaranteed capture timestamp; overlapping deadline seconds
  require reconciliation rather than guessing. Confirm authoritative payment
  timing with actual Stripe test evidence before activation.
- **RD-02** — one random opaque token per paid claim, immutable pickup snapshot,
  single-pass projection without buyer details, list scope tied to authenticated
  browser identity or simulated verified phone challenge, 30-day session, signout,
  bounded OTP issuance/attempts. QR rendering is reused from DealsPro commit
  `d5dcf4dbcd00d8d75985438779b8bcc151cadf1e`,
  `app/ticket/[token]/page.tsx`: qrcode 1.5.4, 240px, margin 2,
  dark #18181B on white, URL payload. No legacy order model or contact data reused.
  Actual PNG is decoded in acceptance tests; sample UI uses the full HelloDrop logo.
  Durable simulated delivery leases reuse an attempt ID after a crash; initial SMS,
  three retries at 3/6/10 minutes (relative to completed attempts), provider email
  fallback, admin incident after failure. No sender is wired.
- **RD-03** — durable payment and refund-obligation ledger, inventory projection,
  expired/cancelled/late/orphan handling, final-count snapshot excluding unresolved
  claims and durable adjustments for timely payments discovered after final count.
  No refund is represented as executed; no final count is represented as texted.
  The injected test-history page reconciler records orphaned payments and provider
  refund discrepancies; already-paid cancellation/refund execution is #321 scope.
  The candidate has no deployed 15-minute job or persisted scheduler cursor.

## Remaining integration gates

F1b/F2, #344 and #319 approvals; real least-privilege server connections and
authenticated browser-cookie boundary; OTP delivery/identity approval; hosted
Stripe **test** signing secret setup and exact test-mode webhook/return/scheduler
wiring; provider completion-timestamp validation, retries and bounded event-history
pagination with durable cursor; deployed provider-wide 15-minute reconciliation, durable cursor and refund
execution (#321); restaurant-count delivery/confirmation and failed-fulfilment
flow (#321); creator earning/DropList deferred. No real pass route or My passes
UI exposed until those identity and database gates are approved. Browser hash is
a trusted-server parameter, never a client-supplied credential.

Verification: disposable DB unit tests and native PostgreSQL duplicate-settlement
race in CI; mobile/desktop Playwright sample-pass contract. The synthetic
preview is intentionally not a customer payment confirmation.

References: Stripe [webhook signatures](https://docs.stripe.com/webhooks/signature),
[event object](https://docs.stripe.com/api/events/object),
[event list](https://docs.stripe.com/api/events/list),
[Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment).
