# Test a sold-out Drop on iPhone · #372

After approval for staging, use Safari on one phone, in one tab, on the same
hostname for all roles. Open `/prosper?via=marco`. Use the local build steps
below for a desktop rehearsal. This version starts fresh sample orders in
a new local feed database. It leaves earlier demo data untouched.

1. Select **Biryani** at Saffron Table and tap **Reserve for $32**. The nine
   available trays are the entire test batch. The fixture's 16 earlier units
   have no payment evidence and contribute nothing to this report.
2. Choose **Simulate 8 sold · leave 1**. Two sample buyers pay for four each.
   Reserve the last tray. Check that a hold alone shows no card. Simulate
   the $32 payment. Expect a pickup pass and **Sold out in … · See card**.
3. Tap **See card**. Expect nine trays, three orders and three buyers. The
   synthetic run opens 9 minutes 10 seconds before it is created. Elapsed
   time determines the rounded duration. Tap **Simulate “Tell me next time”**
   and check zero confirmed requests. Tap **Simulate non-buyer YES** and
   check one. Save the demo PNG or open the share sheet and cancel. Only
   the marked image is shared. A saved copy cannot be withdrawn.
4. Reload. Switch to cashier, scan the displayed QR, and scan again. Expect
   one pickup and a duplicate refusal. Open creator earnings and reconcile.
   Expect $27.20 net for this order and one $1.50 payable test reward. The
   full batch must match the simulated payment evidence. Return to the feed
   and check **Sold out**. Reopen the order to see the same card.
5. For a refund, choose **Start with a new buyer** from earnings and repeat
   steps 1–2. Switch to cashier and choose **Sold out · simulate full refund**
   before scanning. The reward becomes void. Check the card disappears.
   Choose **Resell to another test buyer**. The first duration returns while
   the original order stays refunded. The test offers no payouts or rankings.

This is a simulated creator visit. No hosted changes, real payments, texts,
camera permissions or cross-device handoff are required. An actual iPhone
is still needed to confirm the native share sheet.

# Food feed to creator earnings · #368

Use `/prosper?via=marco` on **this revision** after an approved staging deployment.
Keep the same Safari tab and hostname. A protected preview may ask for Vercel sign-in.
For a local build use a clean checkout without .env files, `npm ci`, then
`HELLODROP_ENV=staging LIVE_PAYMENTS=off NEXT_PUBLIC_SUPABASE_URL=https://stagingprojectref.supabase.co HELLODROP_PRODUCTION_SUPABASE_REF=productionprojref npm run build`
and `node scripts/start-keyless-preview.mjs`. Open
`http://127.0.0.1:3010/prosper?via=marco` on the machine running the server.

1. Look for **Test · @marco**. Select Thali ($24), then Biryani ($32).
   Check the pickup window, availability and ticking time. Tap **Reserve for $32**.
2. Check Saffron Table and 9 left. Tap plus once. Reserve two for $64.
   Expect two held and seven remaining. Simulate payment. Keep the QR in this tab.
3. Switch to cashier, scan the displayed QR, then scan it again. Expect one pickup.
4. View creator earnings and reconcile the test payment. Check the $54.40 restaurant
   net and one $1.50 payable reward. Back on the feed, check 7 left, reload and
   reopen the same test order. The other dishes have separate test records.
5. Try `/frisco?via=marco` for the $25 Taco Family Box. Dim Sum is sold out.
   Each normal staging dish also offers **Try test checkout** in its details
   when available. Direct untagged links keep the disabled public action.

The test feed uses a simulated clock starting at the original release fixture
when first opened in this browser. It advances with elapsed time, including
while the page is hidden. Only offers open at the start are enrolled. The
checkout uses the remaining fixture stock as its own batch and compresses pickup
time only during the test scan. An individual test database belongs to a
single dish on this browser. Clearing site data erases these records.
The browser stores only the clock and a navigation/count hint outside the
local database. Checkout rechecks the offer, deadline and inventory.

This is an opt-in creator simulation. No real money, Stripe checkout, messages,
camera, public referral tracking, shared inventory, cross-device scanner,
production cashier identity or payout. A verified test buyer and a simulated
creator visit are created in the selected dish's database. Production stays
unchanged. The original standalone $25 demo below remains separate.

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
