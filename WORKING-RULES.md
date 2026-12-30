# Working rules

Binding for every agent and every change in this repo. Build Spec v9
(`docs/build-spec-v9.md`, FINAL Dec 15 2026) owns requirements; V2.60 is
archived History. Marshall two gates apply to v9 R-1 (restaurant confirms
exact offer; founder authorizes; R-20 invalidation applies to both). This
file owns how we work. `HANDOFF.md` is the live board.

## One at a time
- **One slice per change** (one visible outcome; 30-min is a planning
  preference, never a quality excuse). Serial by default.
- **Three repair attempts per root defect**, then stop and report. Do not
  keep trying variations — report what was tried, what was learned, and
  what is blocked. If the next fix changes the plan, ask Mahendra before proceeding.

## Traceability — v9 ID → issue → PR/commit → acceptance test
- Every change references v9 requirement IDs; tests tagged
  `[#<issue> RD-NN]` and mapped to T-ids. V2.60 UCs carry explicit
  disposition (superseded/archived/carried); RTM remapped, not retired.
- Commit subjects carry the v9 IDs they implement.
- `npm run rtm` regenerates `docs/RTM.md`. **Commit it with every release.**
- `npm run rtm:check` runs in CI and fails on a test naming a case the
  spec does not define.
- The repo is the board. Linear is not used for build tracking.

## Receipts
No change is done until Mahendra has seen a **plain-words receipt**:
two or three lines — what changed, why — plus a preview link. Not a diff,
not a test log. If he has not seen it, it is not done.

## Standing approval for staging

Mahendra authorizes Codex to merge staging work into `main` without another approval when Claude has independently posted PASS for the exact current PR commit and every required check is green. Verify the head SHA again at merge. A changed head needs a fresh Claude PASS and green checks. Never bypass a failing or pending gate.

Codex records the builder and claim on every new delivery issue using the repository owner's authorized account. Post both lines in one issue comment, replacing N with the issue number.

```text
Delivery builder: codex
Delivery claim: delivery/issue-N
```

Ask Mahendra only before production or www changes, real money, real texts, keys, database installs in any environment, or a change to the plan. Merging proposed SQL leaves it uninstalled. A merge does not publish a Drop. Restaurant confirmation and founder authorization still apply to each offer.

## Release safeguards
- Never auto-publish. Two human gates, always: the restaurant confirms the
  exact offer version, and Mahendra authorizes every publish.
- Never move real money. Staging carries test Stripe keys only; startup
  refuses a live key outside production.
- Never send SMS outside staging, and not even there without an explicit
  allow flag. Messaging channels are separately gated (transactional /
  auth codes / marketing) per v9 §§6-8; production SMS stays blocked
  until the Phase 2 sender + guards land. Staging: allowlist only.
- No database modification before F1b approval; migrations staging-first
  with backup + restore rehearsal; no destructive resets.
- Never copy prototype HTML into production code. It is a visual reference.
- Never recreate requirements from memory. Read the spec.

## Environments
Staging and production are separate by construction: separate Supabase
projects, Stripe test vs live, secrets per environment in Vercel.
`lib/env/guards.ts` enforces this at startup and refuses to boot otherwise.
**Production deploy requires Mahendra's explicit approval every time.**

## Tests
- `npm test` — typecheck, unit guards, RTM check. Must pass before any merge.
- `npm run test:e2e` — Playwright, mobile-first. Phone is the primary
  project; desktop runs second.
- CI runs on every push and PR. Green is the gate, not a nice-to-have.
