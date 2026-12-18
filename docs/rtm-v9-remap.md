# RTM remap starter — v9 (not full 917 mapping)

Principle: remap, not retire. Every active v9 requirement traceable to implementation + acceptance test. V2.60 requirements/tests get explicit disposition, never silent deletion.

## v9 ID families → phase → acceptance tests
| Family | Scope | Phase | Tests |
|---|---|---|---|
| S | Scope/settings/build order | all | T-70, §13 gates |
| P | Product rules | all | T-32, T-69/T-70 |
| L | Links/routing | 1 | T-2, T-13–T-16 |
| D | Drop screen | 1 | T-1, T-3–T-12, T-69–T-72 |
| C | Checkout/holds/payments | 2 | T-19–T-32, T-40–T-42, T-74–T-76 |
| X | Pass/redemption/My passes/auth | 2 | T-33–T-37, T-77–T-79, T-83, T-84 |
| M | DropList/texts/consent | 3 (order msgs 2) | T-39, T-43–T-51, T-86–T-88 |
| K | Creators | 4 | T-52, T-54, T-60–T-62, T-66–T-68, T-90, T-92 |
| A | Attribution | 4 (recorded 2) | T-53, T-55–T-59, T-89 |
| E | Earnings/payouts | 4 | T-63, T-64, T-91 |
| R | Restaurants/runs/settlement | 1–2 | T-17, T-18, T-38, T-73, T-80, T-81, T-85 |
| O | Admin/ops/launch gates | 2 | T-40, T-84, §13 checklist |
| N | Non-functional | all | T-9, T-15, T-68 |
| F | Later phases (off) | later | T-93–T-100 |
| T-1..T-100 | Acceptance tests | per above | — |

## Disposition rule for V2.60 (917 cases)
Each UC gets one of: `superseded-by-v9:<ID>`, `carried:<v9 ID>`, `archived-history`. Default for unmapped: archived-history (not deleted). ucNNN tests keep running as regression until disposition = archived with replacement test named. Bulk mapping is incremental per slice, not a big-bang exercise.

## Ratchet
- scripts/rtm.mjs + docs/RTM.md remapped to v9 IDs; columns: v9 ID, phase, implementation files, test tag `[#<issue> RD-NN]`/T-id, status (not-built/building/verified).
- Floor = verified v9 IDs, raised only by passing tagged tests; no bulk-rename farming (Issue #283 guardrails).
- Report-only until first v9 slice (F1a) lands; then floor applies. RTM must not gate F1a at 0%.
- F1a seeds first rows: S settings/LIVE_PAYMENTS, O-10 CLAIMS_PAUSED, M channel guards.

## P1a — issue #302 (preview only, verification pending)
| v9 IDs | P1a evidence | T IDs / disposition |
|---|---|---|
| D-1–D-16, D-46 | `app/p1a-preview/face.tsx`, `face.css`, [#302 RD-01], [#302 RD-02], [#302 RD-04], [#302 RD-06] | T-3/T-7/T-8/T-10 partial: visible face and menu only; gestures, sheets, selection behavior remain P1b/P1c. |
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
| D-40, D-41 | [#305 RD-02], [#305 RD-05] fixture area selection and remembered-area preview; L-8 public last-area routing deferred |
| D-1, D-3 | [#305 RD-06] details/about 390px/430px screenshot comparisons; no claim of verified visual match before independent review |

Exact P1a face hierarchy preserved; existing quiet-line control now opens details, so #302's control-count assertion enumerates both the original payment-position button and newly required opener. No legacy tests removed.

## P1c — issue #306 (staging fixtures, verification pending)
| v9 IDs | Evidence mapping |
|---|---|
| D-6–D-9, D-30–D-33 | `app/p1a-preview/face.tsx`, `face.css`, `lib/feed/navigation.ts`, [#306 RD-01], [#306 RD-03]; swipe, menu, keyboard, nudge and sheet isolation |
| D-22–D-25, D-47 | [#306 RD-02] pill selection, retained choice, detail/address and media updates |
| D-34–D-37 | [#306 RD-04] fixture motion only; creator media attribution deferred to Phase 4; videos synthetic, no real restaurant footage |
| D-26–D-29, L-1–L-3, L-8–L-16 | `lib/feed/model.ts`, `navigation.ts`, [#306 RD-05] ranked stable fixture feeds, per-area cap, extra linked restaurant, staging clean URLs, retired/cancelled redirect and OG; legacy root and redirects retained until release |
| D-1–D-3, D-35, L-15 | [#306 RD-06] existing #302/#305 screenshot matrix and repaired art-only thali/biryani posters and OG assets; independent visual acceptance pending |

No production routes, payment, consent, messaging, or real customer data enabled.
The last-area root remains the explicit staging preview query until the legacy
homepage replacement is authorized; the empty fixture does not collect phone
numbers while DropList is disabled.

## F1b candidate • #325

All five criteria run in `tests/unit/inventory-postgres.test.ts` against the candidate SQL. No hosted, checkout or public launch acceptance is implied.

| Requirements | Executed scope |
|---|---|
| §4, N-10, T-71 | [#325 RD-01] managed cuisine FK and browser-role denial. Studio form pending |
| R-4, R-5, T-17 | [#325 RD-02] terms and pilot activation limits |
| §12, C-20, R-9, T-20 | [#325 RD-03] timing, input constraints, bounded counters. Multi-buyer payment test pending |
| R-1, R-7, R-10, R-20, O-9, T-18, T-73 | [#325 RD-04] gate decisions, audit, approved selection, cancellation and invalidation |
| §13, N-13 | [#325 RD-05] synthetic rollback and restore. Hosted backup and release approval pending |

## F1b verified approval boundary — #344 candidate

| Requirements | Evidence mapping (candidate only) |
|---|---|
| R-1, R-20, O-9, N-10, T-73 | [#344 RD-01] tested against disposable PGlite: scoped authority and verified session registry, one-use version-bound decision ticket, independent canonical subjects, server-derived actor/channel, wrong restaurant, missing/expired/revoked sessions and authority, no phone-only gate. |
| R-1, R-10, R-20, T-18, T-73 | [#344 RD-02] PGlite replay, cross-run/action/version, material edit and permitted reductions, feed read gate. The native PostgreSQL 50-session race in `tests/unit/inventory-concurrency.ts` is added to the existing #325 concurrency path; native execution pending CI. PGlite single-connection duplicate-request exercise is not multi-session proof. |
| O-9, N-10, §13 | [#344 RD-03] least privilege role denials and isolated synthetic grant positive cases. Production auth provider verification, scoped DB role provisioning, protected RPCs, claim ledger and hosted recovery are not delivered. |

No hosted write or activation. See [#344 candidate boundary](f1b-approval-gates.md) for trust assumptions, local evidence and remaining #296 work. Historical #325 tests remain, adapted to the stricter decision pathway.

## P2a offline candidate — #319 / #296 RD-02

| Requirements | Candidate test evidence |
|---|---|
| §4, C-6–C-10, C-26, O-10, N-10, T-26, T-32 | [#319 RD-01] Private claim and customer ledger, server totals, cap and rate tests, scopes, disabled-by-default and test-only Stripe transport. UI/cookie/integration pending. |
| C-7–C-12, T-20–T-22, T-25, T-26 | [#319 RD-02] / [#296 RD-02] disposable PostgreSQL ledger and 50 attempted reservations, derived counter checks, scoped retries and idempotent dispositions. Added native independent-session race to existing CI path; not executed locally. |
| C-6, C-11–C-14, C-27–C-28, T-22–T-25 | [#319 RD-03] mocked Stripe HTTP recovery, signature and raw body, paid/expired/unknown behavior, late/cancelled payment exception, narrow grants. No actual Stripe session or payment, public UI, QR delivery, refunds, redemption, reconciliation/alerts, creator attribution or hosted acceptance. |

See `docs/p2a-offline-checkout.md`. Candidate SQL is outside migration discovery. #296 and #319 stay open.

## P2b offline candidate — #320

| v9 requirements / cases | Local partial evidence |
|---|---|
| C-13–C-14, C-17, C-27–C-28, T-19, T-22, T-24–T-25, T-74 | [#320 RD-01] / [#319 RD-03] actual candidate SQL, mock payment confirmation, stable credential and outbox, replay. |
| X-1–X-6, X-11–X-13, X-24–X-27, C-26, T-34–T-35, T-40 | [#320 RD-02] exact private projection, local QR, browser-bound OTP/session with no transport, no role grants, purchase snapshots. |
| C-15, T-39 | [#320 RD-02] synthetic delivery attempts/leases, email fallback and alert state. |
| C-19, C-24, C-28, T-29, T-41, T-75 | [#320 RD-03] late-count evidence and refund obligation; no actual money/notification or provider-wide sweep. |

See `docs/p2b-offline-private-pass.md` for explicit gaps and release gates. #320 remains open.

## P2c offline candidate — #321

| Active v9 requirements and scenarios | Executed local evidence in tests/unit/cashier.test.ts |
|---|---|
| C-29, X-7–X-10, X-19–X-23, T-33, T-78, T-79, T-83 | [#321 RD-01] Session scope, duplicate timestamp, wrong restaurant, invalid code rate, window, two-session scan/refund races, delayed offline entries, disputes and no-shows. |
| C-16, C-21, T-27 | [#321 RD-02] Fifty bound sessions, paid and unpaid outcomes during cancellation, idempotent refund work, immediate pass invalidation and inventory reconciliation. |
| C-21–C-23, C-30–C-31, X-14–X-18, O-3–O-4, T-30–T-32, T-36–T-37, T-77 | [#321 RD-03] Full refund evidence, recovery, reopening, repeated restaurant failure and pause, support resolution, closure, compensation records. T-32 checkout totals also depend on #319. |

See `docs/p2c-offline-cashier.md` for synthetic execution boundaries, remaining integrations and local demo.

## #324 · Local creator pilot with the proposed #342 / #343 amendments

| v9 / proposed scenarios | Executed partial evidence |
|---|---|
| K-1–K-10, A-1–A-12, T-52–T-59, T-61, T-106–T-110 | [#324 RD-01] Approved tags, media references, intentional visit proofs, cutoff, cross-city and signed-in device selection, reservation races, Stripe metadata and budget check. |
| K-20, A-11–A-14, E-1–E-9, T-58–T-59, T-63–T-65, T-67, T-108, T-111 | [#324 RD-02] Immutable commission, self-claim, risk review, one premium and one earning per customer/run, reconciled manual payout, privacy, suspension, no-show and next-period refund adjustment. |

See `docs/p2e-offline-creators.md` for verification commands, proposal status and outstanding runtime work.

## #322 · Restaurant settlement and reconciliation, local candidate

| v9 scenarios | Executed evidence |
|---|---|
| C-18–C-20, C-24, O-6–O-8, O-12, T-41 | [#322 RD-01] Final count and correction, orphan refund and independent recheck, mock email and SMS retries, job failure, overdue job and pass delivery alerts. Local phone preview covers the cashier count, statement, state filter and retry. |
| C-25, C-30–C-31, R-13–R-19, R-21–R-24, T-38, T-79–T-82, T-85 | [#322 RD-02] Deadline, mismatches, fee allocation, restaurant protection, creator reversal, exact debit, simulated invoice, in-flight refund, lost receipt and concurrent retry. #321 still owns T-83 offline scans. |
| R-1–R-2, R-20, O-9–O-11, N-3–N-4, N-10, T-40 | [#322 RD-03] Exact-version approval, margin exception, synthetic environment separation, scope checks, paused feed action and hold, existing pass and redemption. Owner-only presentation only for T-84. |

The local results do not satisfy the hosted release gates. See [remaining work and reproduction](p2d-offline-settlement.md). Prior v9 coverage for inventory, restaurant terms, checkout, QR, refunds and creator earnings is retained above.

## #296 · Isolated Studio integration

| v9 scenarios | Partial evidence |
|---|---|
| R-1–R-3, R-12, O-2, O-9, C-20, N-3, N-10 | [#296 RD-03] Narrow draft writes, seller-scoped review, real database persistence across restart, stale edits, margin review, rejected fields, role isolation and timing validation. |
| R-20, T-73 | [#344 RD-02] Real ticket path for synthetic principals, approval reset on price edit, quantity decrease preserves approval. |

See [Studio rehearsal](studio-rehearsal.md) for the local browser flow and outstanding hosted gates.

## Mobile Studio staging rehearsal

| v9 | Evidence |
| --- | --- |
| N-3, N-5, N-10, O-2, O-9, O-13 | [#296 RD-03] Protected preview scope, origin checks, touch and rotation in two engines, stale samples and replay. |
| R-2, R-20, T-73 | [#344 RD-02] Synthetic confirmation and contribution checks. No live authority. |
| O-13, T-70 | [#327 RD-01] [#327 RD-02] [#327 RD-03] Reuse staging startup with payments off, strict consumer checks and environment separation. |
