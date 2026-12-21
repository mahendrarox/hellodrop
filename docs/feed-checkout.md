# Claim to pickup pass · #391

Use the reviewed Prosper feed and Saffron Table fixture from #390. This replaces that preview's buyer-facing hold button. The fixture has nine $32 trays, one checkout per browser and a four-tray limit per phone. Test numbers are 202-555-0100 through 0199. There is no real pickup, live payment, hosted database, pass text or redemption. Data ends with the sandbox. Keep the same browser and cookies for the return.

## Verification

- [#391 RD-01] D-53 C-6 C-8 T-8 T-26. Claim from the feed and Details. Check the total at four and use Pay. Only Pay reserves stock. Complete the hosted Stripe test form with a test card.
- [#391 RD-02] C-7 C-9 C-11 C-12 C-27 T-20 T-21 T-42. Go back and continue the same session. Abandon an order and check that availability returns only after Stripe confirms unpaid expiry. Unavailable or uncertain provider results remain pending. Retry with the same browser.
- [#391 RD-03] C-13 C-14 X-1 X-2 X-5 T-26 T-42. A paid test session produces one browser-bound pass. Scan the QR to open the private, read-only pass. A return URL alone cannot create a pass. Verify a separate browser cannot see the pass by typing the same phone.

CI uses an injected provider transport restricted to loopback. The browser test uses the real HTTP handler and disposable database. The native unit test temporarily advances a synthetic claim's age to exercise expiry, ambiguous outcomes and recovery. No service credentials go into CI.

## Isolated server

Build Next with staging identity, a local database URL, payments off and no Stripe credentials. Run node --import tsx scripts/direct-checkout/feed.ts on a non-root Vercel Sandbox with PostgreSQL binaries and private Unix sockets. Use the two independent ticket digests described in feed-hold.md, HELLODROP_FEED_HOLD set to stripe-test, HELLODROP_ENV staging, HELLODROP_ALLOW_SMS false, CLAIMS_PAUSED off and the exact HTTPS sandbox SITE. Set PREVIEW_END to the sandbox deadline in Unix milliseconds. Only at process launch supply LIVE_PAYMENTS on and a dedicated STRIPE_SECRET_KEY in test mode (including temporary restricted Stripe CLI sandbox credentials). The startup guard rejects live credentials. The Next renderer itself gets neither the credential nor an enabled payments flag.

The worker polls attached Stripe test sessions every four seconds. It reads Stripe completion events from the provider API for the matching paid session, with no public webhook or account setting changes. Only the database worker can commit accepted payment evidence. Recovery retries interrupted session creation with the claim ID. When five minutes elapse, request expiry and read back provider truth. Never release stock on the local clock alone. Stop new orders seven minutes before sandbox shutdown. The preview is disposable and cannot recover across sandbox destruction. A permanent deployment still needs durable hosting and provider notifications.
