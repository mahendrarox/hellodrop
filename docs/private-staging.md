# Private staging · #397

Only the dedicated staging project may serve the two test domains. This temporary identity for testers is independent of real consumer, staff and Studio identity. Production requires its own access controls. No live charges, messages or database migrations.

- Customer testing starts on staging-site.hellodrop.ai/prosper or /nearby.
- Restaurant testing starts on staging-site.hellodrop.ai/pickup. The restaurant password replaces the old fragment invitation on this build.
- Studio testing starts on staging-studio.hellodrop.ai/studio.
- Each role requires its own password. Keep these private. Safari remembers each sign-in in that browser profile for a fixed 30 days. Visit /access and choose Sign out on each hostname to clear that browser's sessions. Signing out on the customer host also removes access to its simulated pass in that browser. The private simulation uses a fresh v3 batch isolated from earlier previews.

## Deployment and recovery

On the designated staging project, Preview only, with HELLODROP_ENV=staging and HELLODROP_STAGING=1, provision a fresh 32-byte random hex HD_REHEARSAL_KEY and three distinct 20-byte random base64url passwords. Store only their SHA-256 hex digests, joined by dots in customer, restaurant, Studio order, in HD_ACCESS_DIGESTS. Both variables are sensitive preview settings. No plaintext in build artifacts, source, URLs or logs. Changing a digest and redeploying invalidates that role's sessions. The per-instance attempt limit supplements high-entropy random passwords. Browser sign-out clears cookies, not other devices.

Require independent review and passing CI. With Vercel protection on all deployments, verify the reviewed build, alias the two staging domains to it, and check the app sign-in and denied anonymous data routes. Allow only those exact domains to use app authentication. Keep all other deployments protected. For rollback or reassignment, restore Vercel protection on both domains FIRST. Never point these exceptions at a build without the gate. Keep automatic domain assignment disabled. Do not promote or merge. Staging access follows the project settings and host. Keep Vercel Authentication enabled on the legacy staging alias.
