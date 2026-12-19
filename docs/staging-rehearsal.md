# Local commerce rehearsal · #361

Use a clean checkout without .env files. Run `npm ci`, `npm run build`, then
`node scripts/start-keyless-preview.mjs`. Open http://127.0.0.1:3010 in a
local browser. The server binds only to this machine. No hosted services or
credentials are required. Stop it with Ctrl+C.

1. At /api/legacy-claim verify the href is null. Payments stay off.
2. At /droplist-preview leave consent unchecked and show the sample pass.
   Reset, opt in and try the simulated YES, STOP and START replies.
3. Open /pass-preview. Decode the QR or copy the resolved pass URL, then open /cashier-preview
   and paste it into the scan field. Redeem twice. Expect success then duplicate
   refusal. Reload the cashier sample to reset it and try the refund example.
4. At /settlement-preview reconcile before retrying the simulated transfer.
   A separate sample statement shows $170 net. No money or messages move.

The pass and cashier use a shared synthetic code. The other screens have
independent fixtures. There is no Stripe order, shared hosted state, real
cashier login, or persistent pickup in this demo. The isolated SQL tests
exercise reservation, payment, redemption and settlement using disposable
records. A connected staging purchase still needs approved database setup,
identity adapters, server routes and Stripe test-mode verification.

For regression evidence run `npm run validate:prepr` with Playwright Chromium
installed. The suite builds three isolated cutoff servers and the upcoming
fixture, then starts the same build with no Stripe key for the commerce checks.
The keyless server uses real wall time for dynamic decisions. Its static
legacy HTML in the suite comes from the upcoming fixture. CI also checks
unsafe startup configurations with `node scripts/verify-startup-refusal.mjs`.

## One connected order in disposable PostgreSQL

Run `node --import tsx --test --test-name-pattern="one connected test order" tests/unit/commerce-rehearsal.test.ts`.
This runs both approval decisions, reserves two $25 units with a repeated
checkout click, processes a repeated signed synthetic payment, decodes
the generated pass QR, and checks a cashier can redeem once. After advancing
the isolated pickup window, reconciliation must leave exactly one $42.50
transfer and one statement. The Stripe adapter uses an injected test double
and the test's launch settings exist only in memory. This does not change
the keyless web server or send a network request to Stripe.
