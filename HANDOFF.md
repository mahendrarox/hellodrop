# HANDOFF — HelloDrop (mahendrarox/hellodrop)

Every agent reads this board first. Work on one task at a time.

## Standing approval for staging

Mahendra authorizes Codex to merge staging work into `main` without another approval when Claude has independently posted PASS for the exact current PR commit and every required check is green. Verify the head SHA again at merge. A changed head needs a fresh Claude PASS and green checks. Never bypass a failing or pending gate.

Codex records the builder and claim on every new delivery issue using the repository owner's authorized account. Post both lines in one issue comment, replacing N with the issue number.

```text
Delivery builder: codex
Delivery claim: delivery/issue-N
```

Ask Mahendra only before production or www changes, real money, real texts, keys, database installs in any environment, or a change to the plan. Merging proposed SQL leaves it uninstalled. A merge does not publish a Drop. Restaurant confirmation and founder authorization still apply to each offer.

## Current task

- #536 · D-23 D-48 D-50 D-51 · first implementation candidate on existing claimed branch. Catalog grouping and selected-version UI; source provenance only, no test-card attribution or cancellation activation. Complete mobile/fixture acceptance and verify CI before requesting independent Claude review. No hosted change.

- #544 · S-3 S-4 T-34 · CI-only four-shard full Playwright suite, merged report and unchanged delivery gate. Await independent exact-head Claude PASS and all checks. No deployment or provider change. Repair 1: Claude NOT PASSED on b5bed847; all four shards and aggregate passed, but legacy #310 workflow assertions still described the single runner. Move the assertions to the corresponding shard/public/aggregate jobs, keep exact full-suite command and delivery gate checks. Fresh CI and independent review required.
- #536 is already claimed. The hosted simulated path is pinned to one approved revision; multiple packs require a simulation-only multi-publication path, independently scoped orders, cancellations, source attribution and pickup. Do not switch on the separate Stripe test-card catalog. #528, #517 and #522 remain queued.
- #531 activation remains blocked. #540 refuses promotion; #542 merged at `62905e312a9a9b3cb3c9d247e521ef013077db19` with documentation and offline crossover tests only. No domain or environment change.

## Prior staging work

- #533 / #543 merged at `89bc7a0a7ae0b5138d9ca224055f5a181c1e6537`. 6–20 seconds and 8 MB; candidate 018 uninstalled. See docs/drop-video.md.
- #530 / #538 merged at `5622dacd109182078bec7cba66d70b1f314d2ef5`. $5–$750, 5–300 units, 1–4 per phone. Candidate 017 uninstalled.
- #527 / #532 merged at `9563b644790f7008b21fa6649fee6f6eb11c7e9f`. Pinned simulated source integration; candidate 016 uninstalled. See docs/test-order-sources.md. No hosted or physical acceptance.

## Earlier work and scope at the time

- **#409 · D-13 D-45 T-5 T-72** — The founder’s December 23 countdown reference supersedes the last-day-only text format on private staging. In the feed and details, show Opens in before a known release and Closes in until the new-claim cutoff. At 42 minutes remaining, the four DAY / HR / MIN / SEC groups read 00 / 00 / 42 / 00. Keep pickup and individual hold expiry separate. Unpublished, paused, cancelled, fully held, sold-out and ended offers have no running timer. Covered by the drop-window, pilot and uc409 tests. Stacked on #408 with production unchanged.

- **#403 · X-12 X-13 X-25 M-23** — [Test pass recovery](docs/pilot-verify.md) on #402. Codex builds and Claude reviews. Disabled by default. No messages sent.

- **#401 · C-6 C-11 C-30 A-8** — [Stripe test provider](docs/pilot-stripe.md) on #400. Codex builds, Claude reviews. No test credentials or live changes in the tree.

- **#399 · R-1 A-8 E-1 X-7 S-3** — [Private first Drop](docs/pilot.md) on #398. Codex builds and Claude reviews. No merge or production change.

- **#397 · X-13 X-7 S-3** — [Private staging](docs/private-staging.md) on #396. Codex builds, Claude reviews. Isolated customer, restaurant and Studio sign-in. No production release or merge.

- **#395 · D-15 F-18 C-7 X-8** — [Consistent location results and repeat checkout](docs/simulated-pickup.md) on #394. Codex builds, Claude reviews. Protected staging only. Manual iPhone and iPad acceptance pending.

- **#393 · C-6 C-11 X-1 X-8** — [Durable simulated checkout through pickup](docs/simulated-pickup.md) for private staging. Separate restaurant scanner, synthetic numbers only. No hosted database changes, live payments, SMS or merge.

- **#391 · C-6 C-11 C-13 X-1** — [Claim to test pass](docs/feed-checkout.md) supersedes the hold-only #389 preview. Codex builds, Claude reviews. Test payments only. No hosted migration or production release.

- **#389 · D-19 D-53 C-7 C-8** — Integrate [the isolated reservation](docs/feed-hold.md) from #386 into the original #382 video feed. Codex builds, Claude reviews. Manual iPhone check pending. No Supabase changes or release.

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

- **Creator-first amendment #342** — founder directed 24-hour last qualifying referral, one paid purchase per referral, approved metro coverage, $1.50 new / $0.75 returning conditional on redemption and margin review, and minimal creator flow before public launch. Codex builds the spec publication slice; Claude independent review; staging merges follow the standing approval above. #314 remains separate and must be preserved. Creator minimum phase 2e follows F1b/F2 (#296), commerce #319–#322, and precedes public activation. #324 must be scoped to minimum creator delivery after #342 review; advanced features and #323 DropList remain separately gated. No database, real payment, SMS or deployment authorization in this issue.

## What's done

- #510 merged at `9f0936bc7df79e9fbe7774a3131469b0ceacb67f` after independent Claude PASS on `bd43f9f3d0f21e9b3f24c69aa636a67b54ae4f2d` and green CI. Four-digit code in private pass previews and ambiguous-send reconciliation. Offline only, not deployed or physically accepted. Earlier Alerts work #499–#505 is not claimed fully hosted/accepted.

- F1a #303 and the Phase 1 fixture face, sheets and navigation (#304, #307, #308) reached main a369b0d. Independent follow-ups #314, #316 and #318 were open at this inventory check.

- Build Spec **v9 FINAL (Dec 15, 2026)** is in the repo at `docs/build-spec-v9.md` and is the single home for requirements; every change references v9 requirement IDs. V2.60/917 cases (`docs/use-cases-v2-revised.md`) is archived History/reference only — where it differs from v9, v9 wins.
- UI/UX companion at `docs/studio-ui-ux.md` — the screen reference for any UI work.
- Repo is public: mahendrarox/hellodrop, default branch `main`. Public since 2026-11-25 — treat every commit as world-readable; secrets never enter the tree.
- Build approach (locked): one agent at a time (Scout first, then Hunter, then the rest); one use case at a time; staging first; production iteratively, each release approved by Mahendra; 3-repair limit per root defect; two human gates (restaurant confirms the offer, Mahendra authorizes every publish — no auto-publish ever); money reconciles to the cent before real money; staging/production fully separate (separate Supabase projects, Stripe test vs live); V1 live site untouched.
- Receipt rule: no change counts as done until Mahendra has seen a plain-words receipt (2–3 lines: what changed, why) + a preview link. One change at a time.
- Owner principle: Mahendra is the first user, not just the approver.
- Repo is the board: GitHub Issues + Projects is the tracker. Linear is NOT used for build tracking (MAH-5 stays as the Scout record only). RTM: v9 ID → GitHub issue → PR/commit → acceptance test (remap in `docs/rtm-v9-remap.md`); RTM report committed with every release.
- Continuous delivery: automated tests are the gate (suite green + CI on every change). No upfront agreement phase.

## Earlier roadmap

1. Test gate (Issue #1) — **done on branch, subject to the staging gates.**
2. Scout — first slice: area search → ranked top-10 shortlist with evidence (area picker State → Metro → Sub-city, default Texas → DFW → Frisco; segment + sub-segment; Scout score + Quality/Demand/Offer-fit breakdown; "Why this merchant, why now"). Scout never contacts anyone; runs weekly sweeps + scout-now button; shortlist sits at "Needs review" until Mahendra picks 1–3. (Linear MAH-5 is the old record of this; the build issue will be a GitHub issue.)
3. Hunter — drafts up to 5 Drops per picked merchant, one live at a time; restaurant confirms each, Mahendra authorizes each publish.
4. Then the rest, one agent and one use case at a time.

## Earlier open questions (check current decisions before proposing a plan change)

- §55 SMS list-building & RCS Drop cards (UC-607–UC-612, PROPOSED) — yes or no?
- HyperDrop.ai purchase — bought yet?
- ChatGPT–GitHub connection — done yet?
- §49 / §51 / §52 / §53 confirmations (open items 30, 32, 33, 34 in the spec).
- Commission form and Stripe allocation (Case A vs B); $99–$199/mo vs $0-to-list + ~12%.

## Rules for agents working here

- Read the spec from `docs/build-spec-v9.md` — never recreate requirements from memory.
- One slice at a time. One change at a time. Never batch 10.
- Follow the standing staging approval above. Never auto-publish or move real money.
- Old code is forgotten; reference it only case by case when a need arises (QR code is the named example).
- Update this file when the current task changes: move the finished task to "What's done", set the new current task, add open questions the same day they arise.
