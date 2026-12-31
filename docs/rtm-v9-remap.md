# RTM remap starter — v9 (not full 917 mapping)

Principle: remap, not retire. Every active v9 requirement traceable to implementation + acceptance test. V2.60 requirements/tests get explicit disposition, never silent deletion.

## v9 ID families → phase → acceptance tests
| Family | Scope | Phase | Tests |
|---|---|---|---|
| S | Scope/settings/build order | all | T-70, §13 gates |
| P | Product rules | all | T-32, T-69/T-70 |
| L | Links/routing | 1 | T-2, T-13–T-16 |
| D | Drop screen | 1 | T-1, T-3–T-12, T-69–T-72, T-101–T-105 |
| C | Checkout/holds/payments | 2 | T-19–T-32, T-40–T-42, T-74–T-76 |
| X | Pass/redemption/My passes/auth | 2 | T-33–T-37, T-77–T-79, T-83, T-84 |
| M | DropList/texts/consent | 3 (order msgs 2) | T-39, T-43–T-51, T-86–T-88 |
| T-106–T-112 | Creator acceptance tests | 2e | #342 |
| K | Creators | 2e launch; advanced 4 | T-52, T-54, T-60–T-62, T-66–T-68, T-90, T-92 |
| A | Attribution | 2/2e (recorded in hold) | T-53, T-55–T-59, T-89 |
| E | Earnings/payouts | 2e launch | T-63, T-64, T-91 |
| R | Restaurants/runs/settlement | 1–2 | T-17, T-18, T-38, T-73, T-80, T-81, T-85 |
| O | Admin/ops/launch gates | 2 | T-40, T-84, §13 checklist |
| N | Non-functional | all | T-9, T-15, T-68 |
| F | Later phases (off) | later | T-93–T-100 |
| T-1..T-105 | Acceptance tests | per above | — |

### #376 · Pre-negotiated supply and future AI discovery

| Issue criterion | Requirements | Later acceptance cases |
|---|---|---|
| [#376 RD-01] Pilot economics, verified terms and two approvals | F-17, F-19, F-21, R-1, R-2, R-20 | T-118 |
| [#376 RD-02] Public availability and stale links | F-22, D-17, L-10, L-16, O-10 | T-119, T-120 |
| [#376 RD-03] One checkout and separate referral evidence | F-23, C-7, C-8, C-12, A-8 | T-121, T-122 |

`tests/unit/v9-ai-discovery-spec.test.ts` checks the document only. Runtime cases stay pending until separate implementation and owner approval.

## Disposition rule for V2.60 (917 cases)
Each UC gets one of: `superseded-by-v9:<ID>`, `carried:<v9 ID>`, `archived-history`. Default for unmapped: archived-history (not deleted). ucNNN tests keep running as regression until disposition = archived with replacement test named. Bulk mapping is incremental per slice, not a big-bang exercise.

## Local creator pilot · #378

| Evidence | Requirements | Acceptance cases | What to verify |
|---|---|---|---|
| [#378 RD-01] | K-23, K-24 | T-123, T-124 | Local fit, tag limits and separate social and website assets |
| [#378 RD-02] | K-25, K-26 | T-124, T-125, T-126 | Approval, disclosures, pickup, consent and verified demand |
| [#378 RD-03] | K-27, E-10 | T-127 | Contribution, guarded spending and founder review |

`tests/unit/v9-local-creator-spec.test.ts` checks the specification, mappings and worked example only. Product behavior and pilot results remain unverified. No legacy disposition changes.

## Ratchet
- scripts/rtm.mjs + docs/RTM.md remapped to v9 IDs; columns: v9 ID, phase, implementation files, test tag `[#<issue> RD-NN]`/T-id, status (not-built/building/verified).
- Floor = verified v9 IDs, raised only by passing tagged tests; no bulk-rename farming (Issue #283 guardrails).
- Report-only until first v9 slice (F1a) lands; then floor applies. RTM must not gate F1a at 0%.
- F1a seeds first rows: S settings/LIVE_PAYMENTS, O-10 CLAIMS_PAUSED, M channel guards.

## Daily QA reporting candidate — issue #374

| Requirements | Evidence mapping |
|---|---|
| N-13 | [#374 RD-01] immutable main/review SHA selection; separate executed local test evidence; red/unknown fail closed |
| N-4, N-13 | [#374 RD-02] GET-only hosted observations, protected/unknown SHA reporting, legacy RTM distinguished from v9 |
| N-13 | [#374 RD-03] main-only daily report publisher, Central schedule, serial deduplication and least privilege |
| N-13 | [#374 RD-04] artifact sanitization and review-branch deployment disablement |

Automated unit and CI evidence only; schedule activation, actual #109 delivery,
and independent Claude review are not implied. No requirement or existing test
has been dropped or marked verified by this mapping.

## P1a — issue #302 (preview only, verification pending)
| v9 IDs | P1a evidence | T IDs / disposition |
|---|---|---|
| D-1–D-3, D-10–D-16, D-46 | `app/p1a-preview/face.tsx`, `face.css`, [#302 RD-01], [#302 RD-02], [#302 RD-04], [#302 RD-06] | T-3/T-7/T-8/T-10 partial: visible face under prior spec; old menu words historical preview evidence only, revised dish tabs/thumbnail selection and tests T-101–T-105 pending. |
| D-17–D-21, D-43–D-45, R-7/R-20, §4/§12 | `lib/feed/model.ts`, `face.ts`, `fixtures.ts`, [#302 RD-03], [#302 RD-04] | T-5, T-6, T-69, T-70, T-72 state presentation only; T-11/T-12 counter adapter cadence and derived state, live API updates pending F1b/F2. |
| D-35, D-37 | fixture image, video fallback and dimmed state [#302 RD-05] | T-9 poster-only; video swipe deferred P1c. |
| L-15, S-2/S-3 | staging root fixture metadata, legacy routes preserved [#302 RD-01] | T-15 plain preview only; permanent and creator routes deferred. |

No archived UC test removed or skipped. The staging preview is query-gated on the
existing root; the public homepage remains static until replacement acceptance.
Mockup comparison images are cropped from the founder-supplied screenshots
(device chrome excluded); the illustrations are synthetic fixture media, not
approved restaurant photography. This table records mappings, not verified passes.

## P1b — issue #305 (preview sheets, verification pending)
| v9 IDs | Evidence mapping |
|---|---|
| D-5, D-15, D-30/D-31 (sheet subset), D-38 | `app/p1a-preview/sheets.tsx`, `face.tsx`, `lib/feed/sheets.ts`, [#305 RD-01], [#305 RD-03]; T-8 vertical only, T-69/T-70 payment-off presentation only |
| D-39 | [#305 RD-04] share current address and clipboard fallback; L-11 dynamic feed addresses deferred |
| D-40, D-41 (prior individual-area picker only) | [#305 RD-02], [#305 RD-05] fixture area selection and remembered-area preview; revised All areas and L-8 routing pending |
| D-1, D-3 | [#305 RD-06] details/about 390px/430px screenshot comparisons; no claim of verified visual match before independent review |

Exact P1a face hierarchy preserved; existing quiet-line control now opens details, so #302's control-count assertion enumerates both the original payment-position button and newly required opener. No legacy tests removed.

## P1c — issue #306 (staging fixtures, verification pending)
| v9 IDs | Evidence mapping |
|---|---|
| D-30–D-32 (gesture subset) | `app/p1a-preview/face.tsx`, `face.css`, `lib/feed/navigation.ts`, [#306 RD-01], [#306 RD-03]; swipe, keyboard and sheet isolation; prior menu and nudge evidence retained as historical preview, not current D-6–D-9 or D-33 |
| D-22–D-25, D-47 (prior pill selection only) | [#306 RD-02] prior pill selection, retained choice, detail/address and media updates; current thumbnail/variant/select behavior pending |
| D-34–D-37 | [#306 RD-04] fixture motion only; creator media attribution deferred to Phase 4; videos synthetic, no real restaurant footage |
| D-26–D-29, L-1–L-3, L-8–L-16 | `lib/feed/model.ts`, `navigation.ts`, [#306 RD-05] ranked stable fixture feeds, per-area cap, extra linked restaurant, staging clean URLs, retired/cancelled redirect and OG; legacy root and redirects retained until release |
| D-1–D-3, D-35, L-15 | [#306 RD-06] existing #302/#305 screenshot matrix and repaired art-only thali/biryani posters and OG assets; independent visual acceptance pending |

No production routes, payment, consent, messaging, or real customer data enabled.
The last-area root remains the explicit staging preview query until the legacy
homepage replacement is authorized; the empty fixture does not collect phone
numbers while DropList is disabled.


## #312 — mobile requirements publication (not runtime verification)

| Revised requirements | Disposition |
|---|---|
| D-4, D-6–D-9, D-12–D-14, D-22–D-25, D-33–D-34, D-41, D-47–D-51, L-8, R-20, §4, §12 | [#312 RD-01] [#312 RD-03] documentation only; T-10, T-101–T-105 pending runtime; old preview controls not verified against the new design |
| D-30, D-38, D-52–D-53 | [#312 RD-02] documentation only; T-8 and T-104 pending revised runtime acceptance |

## F1b candidate • #325

All five criteria run in `tests/unit/inventory-postgres.test.ts` against the candidate SQL. No hosted, checkout or public launch acceptance is implied.

| Requirements | Executed scope |
|---|---|
| §4, N-10, T-71 | [#325 RD-01] managed cuisine FK and browser-role denial. Studio form pending |
| R-4, R-5, T-17 | [#325 RD-02] terms and pilot activation limits |
| §12, C-20, R-9, T-20 | [#325 RD-03] timing, input constraints, bounded counters. Multi-buyer payment test pending |
| R-1, R-7, R-10, R-20, O-9, T-18, T-73 | [#325 RD-04] gate decisions, audit, approved selection, cancellation and invalidation |
| §13, N-13 | [#325 RD-05] synthetic rollback and restore. Hosted backup and release approval pending |


## Creator-first launch amendment — issue #342 (specification publication only)

| v9 requirement(s) | Acceptance case(s) | Delivery evidence / downstream dependency |
|---|---|---|
| S-4, K-1–K-4, K-7–K-9, K-13, K-20–K-22, O-13–O-16 | T-52, T-60–T-62, T-65–T-68, T-70, T-90, T-92, T-110 | [#342 RD-01] specification check; prototype/runtime review separately in #324; preserve #312/#314 mobile design |
| L-4–L-12, A-1–A-14, C-8/C-13, X-25, §4 | T-52–T-59, T-89, T-106–T-108 | [#342 RD-02] specification check; #296 database safeguards/F2, #319 checkout, #320 payment and #324 creator links/attribution |
| E-1–E-10, A-13/A-14, R-2/R-14/R-21, O-5 | T-58/T-59/T-63/T-64/T-67/T-91, T-108–T-109, T-111–T-112 | [#342 RD-03] specification check; #321 refund, #322 reconciliation, #324 manual creator earnings |

T-106–T-112 deliberately leave T-101–T-105 reserved for the separate mobile-spec PR #314. These rows are requirement mappings, not implementation or deployment evidence. The creator pilot is launch-critical but initially disabled; no production or hosted database write is authorized by this amendment.

## F1b verified decision principals • #344 (isolated candidate)

| Requirements | Acceptance evidence |
|---|---|
| R-1, O-9, N-10, T-73 | [#344 RD-01] login-bound restaurant and founder decision APIs, role scope, expiry/revocation, stable principal separation, server-generated audit and rejection of forged actor/channel input |
| R-1, R-20, T-73 | [#344 RD-02] replay, material-edit/version invalidation, quantity/phone-limit reductions, visibility; native concurrent confirmation and edit/approval race in `tests/unit/inventory-concurrency.ts` |
| O-9, N-10, T-73 | [#344 RD-03] least-privilege function/table denials; synthetic roles only, no browser or service_role grants |

Implementation: `db/candidates/001_inventory.sql`; executable unit evidence: `tests/unit/inventory-postgres.test.ts`. No hosted acceptance or complete F1b approval is implied. #296 RD-02 ledger, RD-03 full RPC boundary, RD-04 recovery/hosted checks, F2, and independent review remain pending. No archived UC test removed.

## P2a #319 — offline reservation and Checkout review candidate

| Requirements | Isolated evidence mapping |
|---|---|
| C-3, C-4, C-6–C-10, O-10, O-13, T-19, T-21, T-40, T-70 | [#319 RD-01] run/phone limits, rate limits, paused/disabled/test-mode controls and server price; mobile line verification and owner-only authorization remain staging integration |
| C-7–C-9, T-20, T-22 | [#319 RD-02] ledger capacity, same-browser retry and different-browser denial; 50 separate sessions in `reservation-concurrency.ts` (CI only) |
| C-11, C-12, C-27, N-10, T-22, T-74, T-76 | [#319 RD-03] persisted Stripe test reference, provider-confirmed expiry, crash/retry, scoped functions and mocked-provider SQL integration; paid/ambiguous holds await #320 |

Candidate SQL and TypeScript are offline/unrouted. See `docs/p2a-checkout-candidate.md` for unresolved F2, identity, creator, Stripe test service, webhook, recovery and hosted gates. Do not interpret the local unit evidence as end-to-end staging acceptance.

## P2b #320 — test payment confirmation and private pass candidate

| Requirements | Isolated evidence mapping |
|---|---|
| C-13, C-14, C-27, T-22–T-25, T-74 | [#320 RD-01] raw signing, durable enqueue/restart, test-session metadata recovery, duplicate/out-of-order events, isolated history check; native concurrent duplicate race (CI only) |
| C-15, C-26, X-1, X-2, X-5, X-6, X-11–X-13, X-24–X-27, T-34, T-35, T-39 | [#320 RD-02] opaque single-pass lookup, synthetic browser/verified-phone scope, QR decode, simulated delivery lease/retry/fallback, sample mobile/desktop browser contract |
| C-16, C-18, C-19, C-24, C-28, T-27–T-29, T-41, T-75 | [#320 RD-03] test refund obligations, held/paid projection, final-count exclusions and idempotent adjustments; actual refunds and timed jobs remain gated |

See `docs/p2b-payment-pass-candidate.md`. No hosted payment/OTP/SMS, real customer
pass or complete commerce acceptance is implied.

## P2c #321 — restaurant QR redemption and full-refund review candidate

| Requirements | Isolated evidence mapping |
|---|---|
| C-29, X-7–X-10, X-19–X-23, T-33, T-78, T-83 | [#321 RD-01] scoped login, code and window, duplicate refusal, offline list/conflict/time audit, native scan/refund race (CI), sample Playwright |
| C-16, C-21, C-24, T-27, T-31 | [#321 RD-02] fifty reservations, cancelled active checkouts, late payment/no new pass, terminal expiry, exact refund obligations and counts; native cancellation race (CI) |
| C-21–C-23, C-30–C-31, X-14–X-18, O-3–O-4, R-21, T-30–T-31, T-36–T-37, T-77, T-79 | [#321 RD-03] full refund/reopen, retry leases, sample cashier refusal, typed incidents, scoped admin, pause, closure, no-show/goodwill and synthetic compensation |

See `docs/p2c-redemption-refunds-candidate.md`; real identity, test-provider
integration, camera hardware, hosted database, messaging and settlements remain gated.

## P2d #322 — reconciliation, restaurant settlement and readiness

| Requirements | Executed scope |
|---|---|
| C-18–C-20, C-24, O-7–O-9, O-12, T-28, T-29, T-41 | [#322 RD-01] Run count snapshots, missing pass/refund repair, provider mismatch, simulated admin alerts for scheduled jobs and fault inputs |
| C-25, C-30–C-31, R-13–R-19, R-21–R-24, O-6, N-3–N-4, T-38, T-80–T-82, T-85 | [#322 RD-02] Commission, full refund blocks, no-show eligibility, original net adjustment, invoice, durable receipt/restart, parallel native PostgreSQL and sample browser checks |
| O-10–O-16, N-10, N-13, T-40, T-84 | [#322 RD-03] Synthetic identity separation, global/area/run pause, existing-pass access, scoped login denials, rollback and owner-only display model |

See `docs/p2d-readiness.md` for all remaining owner checks. Local test evidence and simulated delivery do not certify production or hosted staging.

## P3 #323 — DropList and consent

| Requirements | Executed scope |
|---|---|
| P-6, M-1–M-18, M-20–M-22, M-24, X-25–X-27, T-43–T-51, T-86–T-88 | [#323 RD-01] Synthetic checkout, YES, signed browser, scopes, global STOP and START, time windows, ranking, deduplication, private feedback and sample Playwright |
| M-5–M-9, M-19, M-23, N-3, N-8, T-43–T-45, T-50, T-86–T-88 | [#323 RD-02] Simulated channel guards, rollback on failed receipt, retries and code expiry. Browser preview demonstrates a failed save. |

See `docs/p3-droplist.md` for scope and provider gates. The legacy signup file is outside this candidate.

### #352 · N-4, N-13, §16 T-70 (payments off)
Carry the legacy Drop #1 regression suite while the static pages exist.
RD-01/RD-04 → server-clock unit tests and managed clock contract.
RD-02/RD-03 → uc374-lifecycle raw HTML, hydration, transition and resume.
RD-05 → original uc194/198/205/218/238/266/270/272/275 assertions on both
projects, including both serial dependents. Require the full CI report and
independent review separately. A targeted pass cannot certify the gate.

### #353 · N-4, N-13, L-16, O-13, §16 T-70
RD-01 → drop-clock and f1a-guards unit cases for the no-store server decision.
RD-02/RD-03 → uc374-lifecycle skew, stale markup, timeout and resume.
Carry #186, #192, #248 and #295 by driving the server decision explicitly.

### #354 · N-4, N-13, L-16
RD-01/RD-03 → uc260-reminder-cutoff tests the card and standalone sheet with
real isolated API responses and preserves the independent DropList action.
RD-02/RD-03 → reminder-cutoff unit tests check byte-for-byte storage, crossing,
validation and duplicates. Carry existing #260/#266 signup coverage.

### #361 · N-4, N-13, L-16, O-13, T-70, X-7, T-33, T-34, M-5, R-14
- RD-01 → uc361-staging-integration and startup.test.ts (keyless staging only).
- RD-02 → uc361-staging-integration, uc374-lifecycle and uc260-reminder-cutoff.
  Retain uc306 RD-04 video loop thresholds with 100 ms playback sampling.
- RD-03 → uc361-staging-integration and uc320–323 (synthetic screens), sample-pass-origin and commerce-rehearsal (single disposable order).
  See [local rehearsal](staging-rehearsal.md) for the boundary between UI and SQL.

## #324 — creator pilot and earnings

Uses the proposed #342 behavior at fba3029 for the disabled implementation.
The amended T-55–T-57 and T-63 supersede conflicting seven-day expectations for this candidate only.

| Requirements | Executed scope |
|---|---|
| K-1–K-12, K-14–K-20, K-22, A-1–A-10, T-52–T-57, T-60–T-62, T-66, T-89–T-90, T-92, T-106–T-107, T-109–T-110 | [#324 RD-01] Synthetic creator accounts and links, approved asset references, run changes and notice records, hold reservation, 24-hour decision window, verified sessions, cross-metro denial and sample browser flow |
| A-11–A-14, E-1–E-10, O-5, T-58–T-59, T-63–T-65, T-67, T-91, T-107–T-108, T-111–T-112 | [#324 RD-02] Accepted test payments, concurrent holds, one premium, reconciliation, private reports, manual transfer evidence, suspension, void, clawback and sample browser checks |

T-68 is open for real-device Instagram testing. K-13 and K-21 are deferred in #342.
See `docs/creator-pilot.md` for unverified integrations. No real payment or delivery is asserted.

### #364 · One staging order from creator arrival to earnings

- RD-01 → K-14 A-1 A-8 C-7 T-52 T-53 T-106 T-107. Staging gate, synthetic referral, hold and paid pass.
- RD-02 → X-7 E-1 E-5 T-33 T-34 T-63 T-65 T-108. One redemption, provider fixture, reconciled earnings and stored order.
- RD-03 → M-8 P-6 T-43 T-44 T-59. Cancel, optional YES, wrong code, full refund and fresh buyer.
- Evidence in staging-journey.test.ts and uc364-staging-journey.spec.ts. See [test steps and limits](staging-rehearsal.md). Real-device Instagram T-68 remains open.

### #368 · Connected mobile food rehearsal
- RD-01 → D-13 D-22–23 D-45 T-3. uc368-feed-order and feed-order.test cover the selected price, tab, test clock and phone widths. Gold CTA and seconds apply to the requested test treatment.
- RD-02 → O-10 O-13 T-70. The same suites check server flags, trusted menu lookup, denied entries and the exact cutoff. C-1 uses a separate test checkout page and a return link.
- RD-03 → X-7 A-8 E-1 T-63. The selected test order goes through QR redemption, duplicate refusal, reconciliation and reload. This is limited evidence for a synthetic single-browser journey. It does not certify hosted authentication, external attribution or payment processing. See [the staging guide](staging-rehearsal.md).

### #366 · Paid demand and restaurant cards

The owner requested adding demand tracking and shareable sold-out cards to v9 under #366, keeping restaurant competition off. O-17–O-19, F-20 and T-113–T-117 carry forward the #367 requirements from that decision. #372 covers integration with #371 in the synthetic rehearsal only. Publication and live activation remain separate owner decisions.
- [#366 RD-01] P-3 D-18 C-23 O-7 O-17 → T-113 T-114. SQL payment, capacity, hold, refund and resale tests in `tests/unit/demand.test.ts`.
- [#366 RD-02] M-7 N-10 O-18 → T-115. Verified, deduplicated non-buyer requests scoped to the sold-out run. Same unit suite and consent rehearsal.
- [#366 RD-03] O-19 F-20 → T-116 T-117. Mobile and desktop export, user-initiated file sharing and fallback in `tests/e2e/uc366-demand.spec.ts`. K-21 creator attribution cards and competitive rankings stay separate.

For local review, use a clean staging build with live payments off. From
`/creator-preview` choose **Test a sold-out card** or open `/rehearsal/demand`.
Simulate 24 trays, then the last tray, a next-Drop request and YES. Save
the PNG, refund the last tray and resell it. The synthetic batch starts
9m45s before first load. Actual elapsed time determines the rounded label.
Its separate IndexedDB uses the checkout and DropList SQL candidates with
no external transport. A downloaded image is a snapshot and cannot be
revoked. No hosted schema, public share endpoint or ranking is enabled.

### #372 · Integrated iPhone rehearsal
- [#372 RD-01] O-17 D-17 D-18 A-8 → T-6 T-113 T-114. The feed shows completed minutes or hours from the first sell-out, independently of card rounding and eligibility. The selected stock becomes the test batch. Simulated purchases use the checkout ledger. Holds alone cannot mark a sell-out.
- [#372 RD-02] O-18 O-19 F-20 → T-115 T-116 T-117. Scope non-buyer consent to the selected run, export the restaurant PNG, suppress sharing after a payment mismatch and keep it suppressed on reload.
- [#372 RD-03] C-23 X-7 E-1 → T-33 T-63 T-114. Single pickup, duplicate refusal, one pending to payable reward, and a separate refund and resale on the same batch.

See `tests/unit/feed-demand.test.ts` and `tests/e2e/uc372-feed-demand.spec.ts`.
The standalone #366 checks still cover the full 25-unit fixture and simulated
share API. Device share sheets and hosted acceptance remain separate.

### #395 · Search results and repeat pickup

- [#395 RD-01] D-15 D-41 RT-8 → T-2 T-88. City and device search, reload and location privacy. See mileage.test.ts, uc336-origin.spec.ts and uc395-radius.spec.ts.
- [#395 RD-02] D-14 F-18 → T-3 T-16. Match radius, swipe position, restaurants and reachable dish choices. See radius.test.ts and uc395-radius.spec.ts.
- [#395 RD-03] C-7 C-8 X-8 → T-26 T-33 T-42. After staff pickup, repeat in the same browser while preserving limits, expiry and single redemption. See simulation.test.ts and uc393-simulation.spec.ts. Protected simulation only.

### #397 · Private staging only

- [#397 RD-01] X-13 S-3 → T-117. Fixed 30-day test sessions, expiry, reload, sign-out.
- [#397 RD-02] X-7 X-8 → T-33 T-42. Independent customer, pickup and Studio access. Role checks on simulated commerce actions.
- [#397 RD-03] S-3 M-23 → T-117. Closed when misconfigured, separate delivery preview, no live payments or texts.

See staging-access.test.ts and uc397-private.spec.ts. This gate does not implement production consumer identity.

### #399 · Private first Drop on #398

- RD-01 R-1 R-20 S-3 O-9 T-73 T-117 · pilot.test.ts and uc399-pilot.spec.ts cover versioned staging approvals and isolated storage.
- RD-02 K-1 A-2 A-8 E-1 C-6 X-7 T-26 T-42 T-55 T-59 T-63 T-65 · synthetic referrals, pending earnings, one pickup and a creator-scoped statement.
- RD-03 C-30 R-13 O-10 T-20 T-27 T-78 T-80 · contention and simulated cancellations, refunds, restaurant share and payout records. Partial coverage only. Hosted Stripe, messaging, real identity and public launch remain separately gated.

### #401 · Stripe test pilot on #400

- RD-01 S-3 C-6 T-32 T-117 · pilot-stripe.test.ts checks branch, account, mode, amount and fulfillment guard.
- RD-02 C-11 C-13 A-8 T-25 T-26 T-42 · test session binding, signed delivery, replay and confirmed expiry.
- RD-03 C-30 T-27 T-31 T-78 · refund and cancellation before pickup, blocked scans and late payment. Injected transport only. Real sandbox acceptance remains pending.

### #403 · Test pass recovery on #402

- RD-01 M-23 X-25 T-117 · pilot-verify.test.ts verifies sender scope, fixed destination, the staging-only branch, parallel requests and daily cap.
- RD-02 X-13 X-27 T-42 · code, session, expiry, replay, service and destination checks. A typed number never opens another browser's receipts.
- RD-03 X-1 X-8 X-12 T-33 T-117 · only active test passes for the explicit persona, excluding used, refunded and unrelated orders. External delivery and physical phone acceptance not claimed.

### #520 · Final red and larger Claim text

- [#520 RD-01] D-1 D-7 R-1 → T-5 T-73. `tests/unit/brand.test.ts` and `scripts/brand-check.mjs` hold the one red, #E50914, in source, build and logo pixels, and refuse the earlier #E10600.
- [#520 RD-02] D-1 X-7 → T-5. `tests/e2e/uc476-studio-market.spec.ts` checks white 21px extra bold text on Claim and Pay, on one line at 320px for Claim.

Staging only. No hosted or physical iPhone acceptance claimed. No legacy UC disposition changes.

### #511 · Staging restaurant pitch, customer screens and offline recovery

- [#511 RD-01] P-7 D-1 D-30 D-40 X-11 → T-5 T-34 T-104. `tests/e2e/uc476-studio-market.spec.ts` exercises the private pitch, sample dishes, mail contact, feed line, pass styling, empty-filter restoration and details price/count. Staging presentation only; public content unchanged.
- [#511 RD-02] M-19 C-15 → T-39. `tests/unit/recovery-rehearsal.test.ts` covers unsupported message characters, unchanged fixture email, founder help, missing contact and ambiguous outcome suppression. Sending remains OFF.
- [#511 RD-03] X-7 X-10 X-19 X-21 X-22 → T-33. Same unit suite covers paper-list count, paid rows only and refusal of unconfirmed codes.

Local targeted recovery suite: 13 passing. Full repository CI and independent exact-head review pending; no hosted deployment or physical iPhone acceptance claimed. The short pass link, Stripe account and lost-pass UI remain deferred. No legacy UC disposition changes.

### #513 · One shared Drop screen for customers and Studio

- [#513 RD-01] D-1 S-3 → T-5. `tests/e2e/uc437-setup.spec.ts` checks that Studio's preview draws the shared customer screen, with one price on Claim and the same video behavior.
- [#513 RD-02] D-1 D-45 → T-5. `tests/unit/near-date.test.ts` covers dates more than six days away, the actual deadline for a future opening, the 48-hour boundary, closed and sold-out states. The preview shows the real closing time without advancing the clock.
- [#513 RD-03] S-3. `tests/unit/near-date.test.ts` covers the named empty schedule fields.

Staging and Studio only. No hosted or physical iPhone acceptance claimed. No legacy UC disposition changes.


### #525 · Customer cancellation limit on private staging

- [#525 RD-01] C-21 C-22 C-23 C-29 X-8 → T-27 T-31 T-33. `tests/unit/customer-cancellation.test.ts` covers browser races, number normalization, ownership and replay. `tests/unit/customer-cancellation-db.test.ts` also tries the guarded function directly.
- [#525 RD-02] C-21 C-24 R-14 → T-27 T-31. `tests/unit/customer-cancellation.test.ts` exercises 200 historical customer refunds and reuse of released stock without resetting the ledger or reissuing a pass code.
- [#525 RD-03] C-2 C-22 X-8 → T-33 T-74. `tests/e2e/uc476-studio-market.spec.ts` checks disclosure before Pay, two refunds, and no third checkout. The test runs on an isolated fixture.

### #518 · Private customer cancellation (synthetic only)

- [#518 RD-01] C-21 C-22 C-23 C-29 X-8 → T-27 T-31 T-33: `tests/unit/customer-cancellation.test.ts` covers strict cutoff, original browser/version, synthetic-only, atomic competing handover and idempotent full refund.
- [#518 RD-02] C-21 C-24 C-30 R-14 → T-27 T-31: first test covers original cents/tax and one reopening of stock in the private domain state machine. Guarded `015_customer_cancel` RPC and `tests/unit/customer-cancellation-db.test.ts` exercise an append-only refund audit, exact original tax and cents, no double refund or release, restricted grants, and rollback preserving records. No real provider or payout effect.
- [#518 RD-03] C-2 C-22 X-8 → T-33 T-74: `tests/e2e/uc476-studio-market.spec.ts` covers mobile confirmation, other buyer refusal, My passes refresh, replay, and invalid saved pass. CI and exact-head independent review required; no hosted activation or physical iPhone acceptance claimed.

### #515 · Dine-in Drops on staging

- [#515 RD-01] F-11 DI-1 → T-5. `tests/unit/dine-in.test.ts` and `tests/e2e/uc437-setup.spec.ts` cover the Studio choice, the date, address and phone wording, refusal of any other value, and older saved Drops that stay pickup without a change to their stored terms.
- [#515 RD-02] F-11 DI-3 DI-4 C-2 X-1 X-8 → T-5 T-33. `tests/unit/dine-in.test.ts` and `tests/e2e/uc515-dine-in.spec.ts` follow one order from the customer page to checkout, pass and seating. The pass works once and is refused outside its hours.
- [#515 RD-03] DI-3 DI-4 M-19 PX-1. The same files cover how many people a pass covers, the seating line, the saved pass, and the text previews. Pickup wording is unchanged.

One date and one time window per Drop. Not built: a range of weekdays (DI-2), the next valid time after a refusal (DI-6), and "could not seat" with a refund or another day (DI-5), which needs the cancellation work. Staging only. No hosted or physical iPhone acceptance claimed. No legacy UC disposition changes.
### #523 · Final logo kit

- [#523 RD-01] D-1 D-7 S-3 → T-5 T-73. `tests/e2e/uc523-brand-kit.spec.ts` and `uc381-iphone-feed.spec.ts` cover the full transparent logo in Studio, the restaurant site and sheets. The social canvas uses the kit PNG.
- [#523 RD-02] D-1 D-7 X-8 → T-5 T-33. `tests/e2e/uc523-brand-kit.spec.ts` decodes the displayed QR against its payload. `uc381-iphone-feed.spec.ts`, `uc372-logo.spec.ts` and `tests/unit/recovery-rehearsal.test.ts` cover compact artwork, the Apple icon and no-send previews.
- [#523 RD-03] D-1 D-7 → T-5 T-73 T-104. `tests/unit/brand.test.ts` verifies all five exact file hashes and pixels. `tests/e2e/uc523-brand-kit.spec.ts` checks phone widths 320, 390 and 430 and captures both backgrounds. Hosted and real-device verification remains separate.

### #527 · Staging source attribution

- [#527 RD-01] A-2 A-7 A-8 A-10 F-23 → T-55 T-59 T-107 T-122. `tests/unit/order-source-report.test.ts` and `test-source-bridge.test.ts` cover publication-bound campaigns, mixed and renewed visits, current-link reload protection, reserved/spent credit, durable replay and hold immutability.
- [#527 RD-02] C-8 C-13 A-8 E-1 E-2 E-9 → T-59 T-63 T-107 T-108. `tests/unit/test-source-bridge.test.ts` uses PGlite and #497 for approved terms, independent verified identity, redemption, review, exclusions and refund reversals.
- [#527 RD-03] K-26 R-2 F-23 → T-122. `tests/e2e/uc476-studio-market.spec.ts` exercises the authenticated link, refresh, pickup, refund and totals on a private test server. No hosted or physical acceptance asserted.
