# Private pilot · Stripe test integration

This extends the #399 private staging pilot. No production route, live charges, messaging or bank transfers. Keep the simulator active until the sandbox is configured. No automatic activation or migration, and no real customer information. The staging-only webhook is /api/pilot-stripe on the customer staging domain. Never use a live key, a production webhook or a general platform event stream.

## Activation

Only use a dedicated test sandbox and an empty pilot batch. Never switch providers during a batch. Configure the isolated staging preview only with the pilot settings in pilot.md and HD_STRIPE_TEST=1, STRIPE_SECRET_KEY from the test sandbox and HD_TEST_WEBHOOK from the dedicated test event destination. LIVE_PAYMENTS must be explicitly off. Require signed checkout.session.completed events for card payments. Stripe events retain the API version from their creation. Use the event ID, test envelope, Checkout Session ID and provider creation time. Retrieve the session with the 2025-03-31.basil API contract before confirming a charge. A valid signature alone cannot issue a pass. Do not allow access to a provider session from the wrong visitor or through a shared redirect link. The success return only reopens the private checkout. It never settles a payment.

## Recovery

New orders persist before creating Checkout. Creation, expiry and refund requests use distinct idempotency keys. A missing creation response is recoverable within the bounded retry window. Redirects end at five minutes. The provider session may remain open longer. Offer polling and Studio refresh actively close expired sessions and check the three least recently attempted records per pass, with a 30-second per-order cooldown and a shared 10-second limit for customer sweeps. An unconfirmed payment keeps stock reserved. Verified late or cancelled success becomes a refund obligation. Only a matching successful refund frees paid inventory. Check refunds in Studio, refresh to retry, and reconcile any unresolved orders in Stripe test mode. For a completed paid session without a webhook, the buyer’s return check or a refresh after hold expiry checks authenticated test event history and confirms the session again. Only a matching completion time, amount, currency, intent and claim can settle it. A missing, conflicting or incompatible record keeps the stock reserved. Reconcile it in the original test account and redeliver the matching signed event if needed. Reconciliation is demand driven and requires the test application to be running. An independent scheduled worker, alert delivery and provider-wide reconciliation are required before any live release.

## Evidence

pilot-stripe.test.ts uses an injected transport and generated test signatures. Test the configured sandbox with a private Creator link, card success and rejection, return with the browser closed, a missing webhook and redelivery, expiry, pre-pickup refund and a second scan. Never enter real card data. Record sandbox observations separately. Existing simulated login, claim and redemption checks remain in effect with provider settings absent.

A mode mismatch blocks purchases. Staff can still check and redeem valid passes. Studio can record cancellation and refund obligations. Unresolved provider work must be reconciled with the original sandbox before archival. A failed or cancelled refund is displayed in Studio and stops polling. Verify it in the Stripe sandbox before retrying explicitly. Each of at most three retries has a new idempotency key. Escalate further failures for manual reconciliation.

### Refunds after an interrupted response

The pilot timestamps each new test refund obligation and keeps the same operation key across retries. After 22 hours, or with an unknown or inconsistent timestamp, refresh only reads Stripe test records. A saved refund reference is checked directly. Otherwise the pilot asks for the payment intent's refund history and requires exactly one current full USD refund created during this operation. The expanded payment intent must explicitly identify a test payment. Each earlier failure must match a saved refund ID and remain terminal. A confirmed failed or canceled attempt stops polling and permits an explicit retry. Missing request time, missing prior history or empty history requires manual reconciliation. Empty, conflicting, partial or incomplete history keeps the pass invalid and stock reserved.

If Studio shows **Refund needs review**, inspect the original sandbox payment and refund history. Do not issue a second refund to clear the warning. Refresh after confirming the provider result. A retry with a new operation key requires an explicit action after a confirmed terminal failure. Older order records are preserved. No live payment, transfer or notification is enabled by this change.

### Test cards for one approved Studio offer

Use a fresh private test offer. Existing simulated runs keep their original mode. Never replace one with unpaid holds, unresolved refunds, or an active pickup window. The proposed 009 database change depends on 008. Review and back up each change separately. The down script stops once there is card history. Preserve that history and restore compatible code if a newer release must be withdrawn.

For a separately approved staging release, record the exact version, the single target restaurant and each explicit decision before the operator calls `hd_studio.open_card`. The customer and Studio aliases must point at the same reviewed revision with the same approved `HD_STUDIO_STRIPE_RUN` identifier and revision. Keep the simulation flags absent, live payments off and all SMS disabled. Configure the Stripe sandbox key and signing secret only through secure staging settings. Never include them in review evidence.

The Studio operator report and refund endpoint use the run connection (HD_RUN_PASSWORD) on the Studio host. The draft editor uses the separate Studio connection (HD_STUDIO_PASSWORD). Neither connection can authorize a new offer. The operator also needs a signed Studio session.

Exercise the customer link with one paid order, return to the same dish, verify the pass, then check the order at pickup and refuse reuse. Use a second paid order in a separate buyer session. From the authenticated Studio host, open `/studio/pilot`, compare the order reference, dish and amount, confirm the full test refund, then verify the provider result and both pickup methods. Repeat a notification and make sure the counts do not change. Record successful and declined test charges, expiry, a lost response and retry with the same operation key. Treat a held or unconfirmed refund as unresolved.

No hosted Stripe result is implied by an injected transport test. Approval to run a migration, deploy a build, publish an offer or enable a payment account is separate from review of its code.
