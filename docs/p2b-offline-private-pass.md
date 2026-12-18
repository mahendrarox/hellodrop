# P2b — offline private pass, QR and payment settlement (#320)

**Status: local review candidate, not deployed or release-approved.** Layers on #344 and #319 in the private working copy. Founder authorized local preparation Dec 17, 2026; no GitHub issue write, hosted branch, merge, hosted migration, payment, SMS, email or production activity. No public route has been mounted.

## Reuse audit (S-1)

Read-only DealsPro inspection:
- `app/ticket/[token]/page.tsx`, blob `63cee76e88bcb254cf2171044dd7f50685b1cc6b`: directly reuse the server-side `QRCode.toDataURL(ticketUrl, { width:240, ... })` technique, canonical `/ticket/{token}` URL, and dark #18181B / white high-contrast QR. Pin the same QR package family, `qrcode@1.5.4`, with a four-module quiet zone and M error correction. Native ZBar decoded a generated synthetic PNG to its exact intended URL.
- `app/api/webhook/stripe/route.ts`, blob `6bf441446c9283c604cfb407003ca2215a5bfca9`: reuse the concept of generating a single server-owned opaque credential, then using the canonical persisted token in the ticket link. Keep #319's stronger 64-hex bearer and independent code.
- Do not copy the legacy unrestricted order reads, latest-item lookup, phone in ticket client props, or redemption/token logging. The pass must expose only one purchase and never sign anyone in. Staff redemption is #321.

## What the candidate does

1. SQL candidate `003_private_pass.sql` applies after 001 and 002, in the same disposable database. It refuses existing claims rather than reconstructing a possibly inaccurate historical snapshot. On hold creation it captures the restaurant, address, drop slug, pickup period and timezone; claim price/title/units are already immutable. All new tables and functions are denied to public, anon, authenticated and service_role. No runtime grants installed.
2. The paid transition atomically creates the single pass and durable delivery work. A pass is read via exact opaque token through a small projection, with no customer phone, Stripe identifiers, browser ID or other purchases. Refunded/used/expired/cancelled passes cannot render a usable QR or pickup code. Existing passes are independent of the claim-admission pause.
3. The server HTML handler produces the existing HelloDrop logo, purchase terms including quantity and amount, pickup window with local timezone, “Already paid”, QR and fallback code. It uses no third-party QR network, no external image or script, no caching or indexing, no referrer, and restrictive CSP. The URL contains a bearer secret; actual route/proxy logs must redact it. In this candidate the handler is injectable, not a live Next.js route. Calendar uses only plain pickup details; no pass secret. A link goes to the plain drop slug, and optional configured support number can open a prefilled text. Wallet, native sharing, DropList state and actual support number remain unimplemented.
4. Browser-owned My passes is separate from opening a pass. The store expects a trusted server-minted browser UUID, not client input. A mock-only OTP challenge has server-key HMAC, browser binding, expiry, three challenges per 10 minutes per browser and phone, five wrong guesses, one-time use, and a hashed 30-day session with sign-out. Typing a phone, payment, a forwarded link or opening a QR never authenticates. No OTP is sent; the mock captures generated code in the local test outbox only. A production cookie/auth boundary, My passes sheet and real allowlisted OTP transport require review.
5. Simulated transactional delivery outbox leases stable attempt IDs; worker crash before completion reuses ID. Three SMS-attempt records with five-minute gaps, then an email fallback record, then durable alert state. It does not collect an email or send a text/email; no actual provider or alert job is installed. A real sender must suppress stale or cancelled passes and guarantee delivery deduplication before enabling. Retry and alert states are inspectable in the private ledger.
6. Verified on-time payment discovered after final count is durably recorded in `late_paid_review` without generating a pickup pass or losing held inventory. Expiry replay cannot erase payment evidence. A future authorized restaurant/admin boundary may resolve with independent confirmation evidence, either paid and queued or refund_pending, while checking cancellation/pickup deadline again. A verified payment conflicting with a confirmed expiry becomes a full refund obligation, without taking inventory or granting a pass. Payment ID assignment is serialized across claims and review records, rejected if already bound elsewhere. No actual Stripe refund or final count is sent.

## Traceability (partial requirement evidence — no deployed acceptance)

| v9 requirement / acceptance | Local evidence |
| --- | --- |
| C-13–C-14, C-17, C-27–C-28; T-19, T-22, T-24–T-25, T-74 | #320 RD-01 + #319 RD-03: actual transactional candidate over PGlite, mock signed Stripe HTTP and replay/recovery; no browser return required. One pass and one outbox. Real Stripe, creator earning and text portions remain open. |
| X-1–X-6, X-11–X-13, X-24–X-27, C-26; T-34, T-35, T-40 | #320 RD-02: immutable projected terms, protected QR HTML and native synthetic decode; browser/OTP/session isolation and role denials. Browser route/UI, wallet, DropList, actual code delivery and staff scanning remain open. |
| C-15; T-39 | #320 RD-02: durable simulated leases/retry history, email fallback and alert state. Real transport and alert delivery remain open. |
| C-19, C-24, C-28; T-29, T-41, T-75 | #320 RD-03: durable late-count evidence, explicit resolution and conflicting expiry refund obligation. Actual final count, real refund/reconciliation worker, provider-wide orphan-money detection and notification remain open. |

Local preview is synthetic and private; no real purchase or bearer URL. The canonical URL in its QR deliberately uses example.invalid. The QR image alone is not a redemption test. Native PostgreSQL independent-session races, physical cashier camera/phone testing, real test Stripe account, signed-cookie route wiring, review and staging verification remain mandatory. Do not close #320 or #296, change live flags, or activate creator traffic before attribution and earnings are tested. #321 is the next separate cashier/redemption/refund/cancellation slice.

## Local verification receipt (Dec 17 Central)

- `npm test`: typecheck, 448/448 unit/regression checks, RTM check green.
- `npm run build`: green with synthetic staging environment, test Stripe placeholder and live payments off.
- Native ZBar decoded the synthetic QR PNG to the exact canonical `https://staging.example.invalid/ticket/…` URL.
- Mobile browser rendering was attempted with the system Chromium wrapper; the underlying Chromium executable was absent. The synthetic HTML preview exists, but screenshot/physical scan/browser acceptance is unverified.
- The generated RTM still uses the legacy V2.60 case index; the explicit v9 mapping above and `rtm-v9-remap.md` are the partial offline evidence. Do not confuse passing unit tests with acceptance coverage.
