# Private pilot · Stripe test integration

This extends the #399 private staging pilot. No production route, live charges, messaging or bank transfers. Keep the simulator active until the sandbox is configured. No automatic activation or migration, and no real customer information. The staging-only webhook is /api/pilot-stripe on the customer staging domain. Never use a live key, a production webhook or a general platform event stream.

## Activation

Only use a dedicated test sandbox and an empty pilot batch. Never switch providers during a batch. Configure the preview for delivery/issue-401 only with the pilot settings in pilot.md and HD_STRIPE_TEST=1, STRIPE_SECRET_KEY from the test sandbox and HD_TEST_WEBHOOK from the dedicated test event destination. LIVE_PAYMENTS must be explicitly off. Set the event destination to 2025-03-31.basil, matching the pinned API contract. Require signed checkout.session.completed events for card payments. Unsupported or missing event versions are rejected. Do not allow access to a provider session from the wrong visitor or through a shared redirect link. The success return only reopens the private checkout. It never settles a payment.

## Recovery

New orders persist before creating Checkout. Creation, expiry and refund requests use distinct idempotency keys. A missing creation response is recoverable within the bounded retry window. Redirects end at five minutes. The provider session may remain open longer. Offer polling and Studio refresh actively close expired sessions and check the three least recently attempted records per pass, with a 30-second per-order cooldown and a shared 10-second limit for customer sweeps. An unconfirmed payment keeps stock reserved. Verified late or cancelled success becomes a refund obligation. Only a matching successful refund frees paid inventory. Check refunds in Studio, refresh to retry, and reconcile any unresolved orders in Stripe test mode. For a completed paid session without a webhook, a refresh after hold expiry checks authenticated test event history and confirms the session again. Only a matching completion time, amount, currency, intent and claim can settle it. A missing, conflicting or incompatible record keeps the stock reserved. Reconcile it in the original test account and redeliver the matching signed event if needed. Reconciliation is demand driven and requires the test application to be running. An independent scheduled worker, alert delivery and provider-wide reconciliation are required before any live release.

## Evidence

pilot-stripe.test.ts uses an injected transport and generated test signatures. Test the configured sandbox with a private Creator link, card success and rejection, return with the browser closed, a missing webhook and redelivery, expiry, pre-pickup refund and a second scan. Never enter real card data. Record sandbox observations separately. Existing simulated login, claim and redemption checks remain in effect with provider settings absent.

A mode mismatch blocks purchases. Staff can still check and redeem valid passes. Studio can record cancellation and refund obligations. Unresolved provider work must be reconciled with the original sandbox before archival. A failed or cancelled refund is displayed in Studio and stops polling. Verify it in the Stripe sandbox before retrying explicitly. Each of at most three retries has a new idempotency key. Escalate further failures for manual reconciliation.

### Refunds after an interrupted response

The pilot timestamps each new test refund obligation and keeps the same operation key across retries. After 22 hours, or with an unknown or inconsistent timestamp, refresh only reads Stripe test records. A saved refund reference is checked directly. Otherwise the pilot asks for the payment intent's refund history and requires a single matching full USD refund. Empty, conflicting, partial or incomplete history keeps the pass invalid and stock reserved.

If Studio shows **Refund needs review**, inspect the original sandbox payment and refund history. Do not issue a second refund to clear the warning. Refresh after confirming the provider result. A retry with a new operation key requires an explicit action after a confirmed terminal failure. Older order records are preserved. No live payment, transfer or notification is enabled by this change.
