# AGENTS.md — Independent Verification & Validation (IVV) Rules

When reviewing a pull request on `hellodrop` (especially PRs authored by `claude[bot]`), verify the diff and test output against the **linked GitHub Issue** — not just code style or happy-path execution.

## 1. Issue-to-PR Contract Check
- Map every requirement, checklist item, and acceptance criterion in the linked GitHub Issue to explicit evidence in the PR (`PASS`, `PARTIAL`, or `FAIL`).
- Flag scope creep or unrelated edits that were not requested by the issue.
- Confirm any stated edge cases and failure modes are handled and tested.

## 2. HelloDrop Invariants & Edge Cases
Check for regressions or missing guards across these core behaviors:
- **Claims, Orders & Inventory:** Atomic creation/claiming so concurrent requests cannot double-claim or record duplicate orders.
- **Countdowns, Passes, Tickets & QR Validity:** Server-enforced expiration/timing logic; valid passes/tickets/QRs remain intact and verifiable across retries or deploys.
- **Webhooks & Messaging Retries:** Idempotent processing for duplicate or out-of-order events (e.g., messaging/RCS/SMS/payment callbacks) with proper signature/auth validation.
- **Data & Auth Boundaries:** Proper authorization/access controls on reads and mutations; no fabricated, ungrounded, or uncited claims/facts presented as verified data.

## 3. Severity Bar (P0 / P1 vs. Minor)
- **P0 (Blocker):** Data corruption, duplicate orders/claims, broken auth/access control, invalidation of valid tickets/passes/QRs, or missing core acceptance criteria.
- **P1 (Blocker):** Race conditions, broken expiry/countdown enforcement, non-idempotent webhook/retry handling, or missing tests for critical failure paths.
- **P2:** Fix before merge when inexpensive or relevant, else record an Issue with an owner. Confirmed P0/P1 cannot be deferred to merge; only the founder authorizes a P0/P1 rejection or deferral. Do not block merges on pure cosmetic or style nitpicks.

## 4. Scout citation rule
- Every fact in a shortlist — including pitch lines — cites its source URL, and the validator must reject uncited factual claims.

## 5. Output Format
Keep findings concise and actionable:
1. **Issue Coverage:** Requirement-by-requirement status (`PASS` / `PARTIAL` / `FAIL`).
2. **Blockers (P0 / P1):** Exact file/behavior, why it fails, and what must change before merge.
3. **Follow-ups:** Only concrete items worth filing as a separate repair issue (like PR #24 -> Issue #25).
