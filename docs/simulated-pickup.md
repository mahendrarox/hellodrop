# Saffron Table staging · #393

Open the private staging deployment at /prosper in Safari. The original sheet accepts only 202-555-0100 through 0199. Pay holds one to four $32 trays automatically. Confirm test payment completes the simulation. No card, message, restaurant order or real charge. The browser cookie restores a single checkout and pass. Use a fresh private session and a different test number for another order.

On the iPad use the separately supplied staff link. Its fragment is removed immediately and exchanged for an eight-hour cookie. Allow camera access and scan the QR, or enter the pass code. Check the quantity, then confirm pickup. Another scan reports the original time. A cashier cannot issue an order from the scanner. Keep staff links and preview access private. Rotate HD_REHEARSAL_KEY to revoke staff access (also invalidates buyer access, so rotate between runs).

## Boundaries

- [#393 RD-01] C-6 C-7 C-8 C-11 T-26 T-42. The first hold starts a 24-hour synthetic pickup window. Nine trays per run. The server excludes unpaid holds at five minutes on every read and write. No background timer required. Holds close five minutes before the run ends. The next run uses fresh inventory. One private Vercel Blob with uncached reads, first-create protection and conditional writes keeps devices in sync across function restarts. No F1b migration.
- [#393 RD-02] C-13 X-1 X-2 X-5 T-42. Only the protected staging preview branch, with its own random 32-byte hex server key, payments off, SMS off, no Stripe key, and verified staging identity, uses the private store. The QR contains an opaque code, never a URL or buyer data. An isolated Playwright process uses a local test adapter. Never enable the simulator for real orders.
- [#393 RD-03] X-6 X-7 X-8 X-9 T-33. Staff access is scoped to this single simulated restaurant. The ticket is the hexadecimal HMAC-SHA256 of pickup:saffron-table with the server key as text. Five missed codes per minute for the entire counter. Verify is read-only for a valid pass. Confirmation rechecks the code and run and atomically records one pickup. No public reset endpoint.

Disable by removing the branch-specific key and redeploying. Do not promote. The private blob prefix checkout-simulation/v1 is separate from Studio data. No customer information is required.
