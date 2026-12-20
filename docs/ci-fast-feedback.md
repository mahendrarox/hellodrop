# Fast feedback — issue #310, v9 N-13

The GitHub CI workflow now has a supplemental **Fast feedback · affected mobile Playwright**
job, independent of the existing unfiltered regression. Both run in parallel
on GitHub-hosted runners. No persistent browser, laptop, new service, real
credentials, deployment or database connection is needed.

- The job uses the checked-out commit's actual diff against the PR base or
  previous push (new branch: merge base with main). It chooses added/changed
  existing Playwright specs and known related UI surfaces. It reports the
  selection in the run's job summary and logs, and uploads
  `playwright-fast-feedback` separately from `playwright-report`.
- If no paths match or the comparison base is unavailable, critical mobile
  smoke specs run; if those are absent, one existing spec runs. An empty
  suite is an error, never a green no-op.
- The early lane runs only the mobile Chromium project (the primary product
  surface) with the **same** Playwright config, staging synthetic data, isolated
  managed server/storage, payment and messaging guards. A failing test returns
  a failing job. No retry, skip, timeout or assertion in the full suite changed.
- New Phase 2/3/4 E2E specs automatically enter the lane when added or changed.
  Extend the known path-to-suite map in `scripts/fast-e2e.mjs` as those features
  land. This intentionally is not a complete dependency graph or proof of
  unaffected paths; regressions outside the subset can still fail the full run.
- The full two-project unfiltered suite, startup-refusal checks, unit/typecheck/RTM,
  gitleaks and full executed-RD evidence remain mandatory for merge; only the
  existing full-report artifact feeds the delivery-trace gate. Never approve
  or deploy based on fast feedback alone.
- Setup and Next.js build still take time; this is an earlier failure signal,
  not an instant local test loop or guaranteed speedup. It uses an additional
  GitHub Actions job/runner allocation and does not cancel the full run.

## Traceability
N-13: [#310 RD-01] real git diff / path selection / safe fallback;
[#310 RD-02] actual Playwright arguments, failure propagation, parallel read-only
job and separate artifact; [#310 RD-03] full release and evidence gates unchanged;
[#310 RD-04] selector tests, real git fixture and this maintenance guide.
CI runtime and independent review must verify the new lane before merge.
