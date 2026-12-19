# DropList and text consent · #323

This is a disabled test candidate on top of #322. The staging-only
`/droplist-preview` uses a fixed fictional number and component state. It
illustrates the flow without contacting a server or storing customer data.
The database tests separately exercise the service with synthetic records.

## Reuse

- DealsPro `d5dcf4d` supplied the shared disclosure, link splitter and US
  phone normalization from `lib/legal/opt-in-copy.ts` and `lib/phone.ts`.
  The strict checkbox and preservation of previous choices come from
  `app/api/lead/route.ts`. A new checkbox can request confirmation only.
  We excluded immediate welcome texts, phone logging and the sender client.
- HelloDrop uses the existing transactional, auth and marketing guards and
  the private #319–#321 claims, passes, runs and pickup records. The legacy
  file-backed signup route stays separate. It confers no verified consent.
- In a disposable test database, apply the candidate scripts 001 through 006
  in order. There are no runtime grants. A simulated worker owns the test
  connection. Its SQL interface is private and must never be exposed to a browser.

## Decisions for review

A pending request expires in 168 hours. A second distinct request waits for
the first to clear so a single YES cannot authorize unrelated scopes. A
checked purchase asks for its area and restaurant together in the pass text.
A pending request already in progress takes precedence. A declined or
unavailable promotional channel leaves the pass independent. STOP removes
pending requests and disables texts. START restores previously confirmed
entries only. The email fallback is a simulated receipt. No pass link or
real recipient address is stored in that receipt.

The fixture assumes the server supplied the checkout checkbox, a stable
submission ID, private browser ID, authenticated inbound event ID and
editorial run ranking. Only the simulated code challenge establishes a
browser session. Fixture sessions last 24 hours. A requested reminder wins
if multiple scopes match. The worker rechecks local time, availability,
approval, consent and the rolling seven-day cap on every invocation.
It should run at opening, after YES and at the end of quiet hours.
Run selection uses the area's time zone. Feedback is private and a numeric
reply refers to the latest feedback prompt. A score of 3 opens a private
incident and adds a simulated follow-up. The internal aggregate view is
grouped by restaurant and run. No customer details are projected.

## Verification and remaining gates

`npm test` exercises database rollback, isolated roles, permissions,
expiry, feedback, consent, dispatch order, duplicate submissions and a
failed receipt write. `tests/e2e/uc323-droplist-preview.spec.ts` covers
sample flows on mobile and desktop. The simulated receipt and all changes
commit together. A real provider cannot participate in that transaction.

Before activation, obtain owner acceptance of #322, durable storage and
restore evidence, sender authorization, and provider review of consent,
HELP and STOP wording. Require verified inbound signatures, protected
sessions, rate limits, provider idempotency and delivery reconciliation,
a scheduler, and end-to-end verification of the checkout, email fallback,
feedback reports and support queue. Review the case of overlapping
feedback prompts and delayed replies. Wire the accepted server interfaces
into the customer surfaces only after separate approval. No hosted writes,
live credentials, SMS, email, payment or production promotion are included.
