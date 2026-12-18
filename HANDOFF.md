# HANDOFF — HelloDrop (mahendrarox/hellodrop)

The shared board for this repo. Every agent working here (Claude Code, ChatGPT, Muse) reads this file first. One task at a time; the human (Mahendra) is the trigger and the approver.

## Current task

- **Mobile Studio review** · #296 RD-03, #344 RD-02. [Test on iPhone or iPad](docs/studio-rehearsal.md#mobile-review-on-the-protected-staging-project). Only the protected staging review serves this separate simulator at `/studio/mobile`. Keep #296 open. No hosted SQL, real approvals, publication or payments.

- **Studio scheduling rehearsal on the commerce review branch.** [Preview and verification](docs/studio-rehearsal.md). Partial #296 RD-03 and #344 RD-02. Run `npm run preview:studio` for synthetic data only. No default Studio cutover, migrations, merging, payments, messaging or production activation. The published review branches supersede the local-only delivery notes in earlier checkpoints.

### Earlier finance checkpoint

- **#322 restaurant settlement, local review only.** [Money flow, safeguards and launch checks](docs/p2d-offline-settlement.md). Builds on the local #324 checkpoint and the #321 refund ledger. No remote work, migration, live funds or messages. Keep payment and messaging switches off. Independent review, private integration and the section 13 checks remain outstanding.

### Previous checkpoint

- **#324 creator pilot, local review only.** [Decisions, tests and demo](docs/p2e-offline-creators.md). Applies the proposed #342 / #343 pilot in a disabled private candidate above #321. No remote changes. Review the 24-hour and differentiated fee policy before integration. #322 reconciliation/settlement, real identity and phone checks, #323 integration and independent review remain open.

### Earlier local checkpoints

- **#321 restaurant pickup and refunds, local review only.** See [cashier walkthrough and test evidence](docs/p2c-offline-cashier.md). Run `npm run preview:cashier` for the synthetic loopback demo. Native PostgreSQL, mobile QR image and unit checks passed. Hosted auth, device camera, real provider and messaging integration, creator and settlement workers, and independent review remain open. No remote changes or activation.

- **Offline-only private pass/QR preparation (#320), founder authorized Dec 17.** See [local pass review](docs/p2b-offline-private-pass.md). Built above the local #319 candidate: immutable one-purchase snapshot, real QR PNG, browser-separated My passes, simulated OTP/outbox and durable late-payment review. No public route or hosted activity. Independent review, deployed integration and real sandbox/transport evidence remain pending. Next local slice: #321 cashier redemption and refund/cancellation, then creator attribution before launch.

- **Offline-only checkout preparation (#319 / #296 RD-02), founder authorized Dec 17.** Prepared after the local #344 candidate. See [local checkout review](docs/p2a-offline-checkout.md). Neither repository has been modified remotely; no hosted schema/runtime, Stripe or SMS activation. The local candidate introduces a locked claim ledger and test-only hosted Stripe adapter, with mock HTTP tests. Review, actual sandbox validation, trusted browser/DB role boundary, recovery, staging integration and native race remain pending. Next after these gates: #320 private pass/QR and payment reconciliation, #321 redemption/cancellation/refund, and day-one creator attribution before activation.

- **HelloDrop Rebaseline — Build Spec v9 FINAL (Dec 15, 2026).** v9
  (`docs/build-spec-v9.md`) is the build source of truth, superseding
  V2.60/917 cases (History/reference only). Controlled rebuild in this
  repo; selectively reuse dealspro Stripe/Supabase/QR; rebuild server
  commerce. S-1 reuse matrix + F0 corrections approved Dec 15.
- Roles: Muse (M2) specification updates; ChatGPT/Codex F1a
  implementation; Claude independent review. Mahendra: requirements +
  gates/founder decisions only.
- #325 under #296 covers the private inventory schema and disposable PostgreSQL tests.
  See [F1b inventory review](docs/f1b-inventory.md). Codex builds and Claude reviews.
  Hosted changes await backup and restore evidence plus express owner approval.
  No hosted write or activation has been requested here. Stripe setup is deferred.
- LIVE_PAYMENTS=off until v9 §13 gates. Do not set the legacy payment
  URL in production until F1a merges.

## What's done

- F1a #303 and the Phase 1 fixture face, sheets and navigation (#304, #307, #308) reached main a369b0d. Independent follow-ups #314, #316 and #318 were open at this inventory check.

- Build Spec **v9 FINAL (Dec 15, 2026)** is in the repo at `docs/build-spec-v9.md` and is the single home for requirements; every change references v9 requirement IDs. V2.60/917 cases (`docs/use-cases-v2-revised.md`) is archived History/reference only — where it differs from v9, v9 wins.
- UI/UX companion at `docs/studio-ui-ux.md` — the screen reference for any UI work.
- Repo is public: mahendrarox/hellodrop, default branch `main`. Public since 2026-11-25 — treat every commit as world-readable; secrets never enter the tree.
- Build approach (locked): one agent at a time (Scout first, then Hunter, then the rest); one use case at a time; staging first; production iteratively, each release approved by Mahendra; 3-repair limit per root defect; two human gates (restaurant confirms the offer, Mahendra authorizes every publish — no auto-publish ever); money reconciles to the cent before real money; staging/production fully separate (separate Supabase projects, Stripe test vs live); V1 live site untouched.
- Receipt rule: no change counts as done until Mahendra has seen a plain-words receipt (2–3 lines: what changed, why) + a preview link. One change at a time.
- Owner principle: Mahendra is the first user, not just the approver.
- Repo is the board: GitHub Issues + Projects is the tracker. Linear is NOT used for build tracking (MAH-5 stays as the Scout record only). RTM: v9 ID → GitHub issue → PR/commit → acceptance test (remap in `docs/rtm-v9-remap.md`); RTM report committed with every release.
- Continuous delivery: automated tests are the gate (suite green + CI on every change). No upfront agreement phase.

## What's next (in order)

1. Test gate (Issue #1) — **done on branch, awaiting merge approval.**
2. Scout — first slice: area search → ranked top-10 shortlist with evidence (area picker State → Metro → Sub-city, default Texas → DFW → Frisco; segment + sub-segment; Scout score + Quality/Demand/Offer-fit breakdown; "Why this merchant, why now"). Scout never contacts anyone; runs weekly sweeps + scout-now button; shortlist sits at "Needs review" until Mahendra picks 1–3. (Linear MAH-5 is the old record of this; the build issue will be a GitHub issue.)
3. Hunter — drafts up to 5 Drops per picked merchant, one live at a time; restaurant confirms each, Mahendra authorizes each publish.
4. Then the rest, one agent and one use case at a time.

## Open questions (do not decide these alone — ask Mahendra)

- §55 SMS list-building & RCS Drop cards (UC-607–UC-612, PROPOSED) — yes or no?
- HyperDrop.ai purchase — bought yet?
- ChatGPT–GitHub connection — done yet?
- §49 / §51 / §52 / §53 confirmations (open items 30, 32, 33, 34 in the spec).
- Commission form and Stripe allocation (Case A vs B); $99–$199/mo vs $0-to-list + ~12%.

## Rules for agents working here

- Read the spec from `docs/build-spec-v9.md` — never recreate requirements from memory.
- One slice at a time. One change at a time. Never batch 10.
- Never merge to main without Mahendra's approval. Never auto-publish. Never move real money.
- Old code is forgotten; reference it only case by case when a need arises (QR code is the named example).
- Update this file when the current task changes: move the finished task to "What's done", set the new current task, add open questions the same day they arise.
