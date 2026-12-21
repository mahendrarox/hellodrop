# Direct buyer checkout • #385

This is a **local-only** end-to-end slice through the reservation transaction. The browser talks HTTP to a Node server. Each request uses a separate PostgreSQL session against the same private database. Closing a tab does not return a tray. No browser database, localStorage, referral or payment provider is used.

## Run it

On a non-root Linux account with Node 22, dependencies installed via `npm ci`, and native PostgreSQL server/client binaries available via `pg_config --bindir`, run from the repository root.

```sh
node --import tsx scripts/direct-checkout/start.ts
```

Open the printed loopback URL in a normal window and a private window. The server takes about 12 seconds to prepare the approved synthetic run. Use only the fictional numbers below. Stop with Ctrl+C to discard the isolated cluster.

1. Open the restaurant list. The list and card should both show five. Tap Reserve directly. Check restaurant, full local pickup dates and $25.00 per tray.
2. Hold four trays with 202-555-0100. Close the sheet and refresh. Check for one left in both places and View hold in the original window.
3. In the private window refresh and open checkout. Check for quantity one with no stepper. Enter the same number and confirm the wait message. No hold details should appear.
4. Use 202-555-0101 for the last tray. Return to the first window. Both should say All being claimed. No payment has happened.

Run the native HTTP race and both browser projects separately.

```sh
INVENTORY_NATIVE_TEST=1 node --import tsx --test tests/unit/direct-checkout.test.ts
npm run test:e2e -- uc385-direct-checkout
```

## Evidence and boundaries

- [#385 RD-01] C-1/C-2/C-4/C-26 and the input portion of T-26. Full-height checkout, one server-priced run, synthetic phone range only. Reject extra properties and untrusted origins. No privileged routes.
- [#385 RD-02] C-7/C-9/C-11 and hold portions of T-23/T-26/T-42. One browser request key for this single run. The signed HttpOnly cookie is independent of phone. A separate browser can only see the public count and a generic wait response. An expired unresolved hold stays committed and cannot proceed.
- [#385 RD-03] D-19/C-8 and the inventory portions of T-12/T-20/T-21. Race two distinct buyers for the last tray using independent PostgreSQL sessions. Read the same ledger projection on reload, return to tab and polling. Zero free while held differs from paid sell-out.

The fixture installs candidates 001–008 into an empty private Unix-socket cluster. Distinct synthetic restaurant and founder logins exercise the approval functions only on that fixture. Only the checkout login reaches the HTTP service. The HTTP server binds exclusively to 127.0.0.1. Never point it at staging or expose it via a tunnel.

This slice stops before a payment session. There is no provider reconciliation here, so holds stay pending after five minutes until teardown. No real contact capture, phone verification, DropList, pass, creator flow, payment or messaging. This is separate from the deployed feed. Hosted use requires approved backup/restore evidence, a durable server adapter with scoped roles and secure cookies, a verified offer and a separate integration and release decision.
