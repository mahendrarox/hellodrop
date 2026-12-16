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
