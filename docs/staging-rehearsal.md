# Staging rehearsal through creator earnings · #364

Open **/rehearsal/@marco** on the staging preview or the keyless server
below. Use one tab in a recent browser with IndexedDB, Web Locks and WebAssembly.
A second tab cannot write over an active test. Keep the same origin and
browser to resume. On iPhone, open the link in Safari and use your existing
Vercel account if prompted. A Vercel login screen appears before the app.
The normal first download for the local database is about 5 MB. If the test
screen takes more than 12 seconds, **Retry loading** reloads the same URL
without deleting the order. A different preview hostname has separate
browser storage. Stay on the original link for the entire test.

1. Check **Via @marco**, add a tray, then reserve two trays for $50.
   DropList starts unchecked. To try consent, check it before reserving and
   simulate YES on the pass. Releasing a hold restores stock.
2. Choose **Simulate payment**. The pass is tied to this reservation. Switch
   to cashier in the same tab and scan the displayed QR or enter its code.
   Scan again to verify there is only one pickup.
3. View creator earnings. Expect $1.50 pending for a new verified sample
   buyer and $42.50 restaurant net. Reconcile the test payment and reload.
   The same order should show a payable reward and one pickup.
4. Try **New referral · returning buyer** for a $0.75 reward. For a refund,
   choose sold out before redemption. The earning becomes void. Start with
   a new buyer for another run. Clearing site data discards local records.

This page requires staging with live payments off or unset. It runs the
candidate SQL locally with synthetic roles, a simulated external referral,
preverified identity and accelerated pickup windows. Checkout, refunds,
consent replies and payment reconciliation use simulated provider events.
The scanner decodes the displayed QR image. There is no camera, cross-device
handoff, external Instagram test, Stripe session, text delivery or transfer.
Real services still require the gates below, independent review and owner
approval. Never enter real customer details.

## Separate sample screens and local startup · #361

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

## Automatic hosted check · #364 RD-01–03

The **HelloDrop staging journey** workflow targets only the staging preview
for `delivery/issue-364`. A push starts the check. A successful staging
deployment event for the same branch can also start it. The job waits for
`/api/version` to return the triggering SHA, drives the above test with
WebKit and the iPhone 13 profile, then checks the SHA again. A superseded
build cannot claim a pass for a different revision. Read the run summary in
GitHub Actions. The regular local CI suite and main staging smoke remain separate.

For automated authentication, the hellodrop-staging project needs a Trusted
Sources GitHub Actions rule for Preview only. Retain existing trusted sources.
Require all of the following claims together.

| Claim | Required value |
| --- | --- |
| aud | `https://hellodrop-staging-git-delivery-issue-364-dealspros-projects.vercel.app` |
| repository | `mahendrarox/hellodrop` |
| ref | `refs/heads/delivery/issue-364` |
| workflow_ref | `mahendrarox/hellodrop/.github/workflows/hosted-rehearsal.yml@refs/heads/delivery/issue-364` |

The job uses short-lived OIDC credentials and refuses redirects. It does
not use a browser login or the manual share link. A denied identity fails
the job. Never commit a share URL or put it in a run summary. The workflow
does not redeploy, merge, publish, activate providers or change access.
