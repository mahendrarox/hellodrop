# Daily QA — Issue #374 (review candidate, not activated)

This workflow replaces the **delivery path** of the external daily Claude
schedule, whose credentials repeatedly could not comment on standing Issue
#109. It is a deterministic automated regression run, **not** a Claude
independent review, an owner approval, or ChatGPT Gate 3. The old Claude
schedule stays under the owner's control; pause it only after the first
successful GitHub-native report has been observed.

## After owner approval (not yet)

1. Resolve the outstanding main baseline / lifecycle repairs (#356, #357,
   #358) using the usual independent review and owner merge gates. Do not
   weaken CI to make a red baseline green.
2. Independently review and explicitly approve merging this candidate.
   Until then `daily-qa.yml` cannot run the publisher or schedule on its
   review branch (and Vercel Git deployment is disabled there).
3. In GitHub repository Actions variables, optionally set
   `DAILY_QA_REVIEW_PR` to the owner's chosen **same-repository open
   delivery PR number**. Leave empty for main only.
   If unset, unavailable, closed, or invalid, the report says NOT TESTED;
   never silently substitutes main. Change the variable when the next
   review candidate is selected.
4. Dispatch **Daily QA report** on main and inspect the run, including
   the comment on #109. Confirm the bot identity, one daily marker,
   exact pinned SHAs, counts, and separate hosted observations. Confirm
   the next scheduled report without a personal GitHub login. Pause the
   external schedule only after this check. Do not promote or deploy.
5. The two UTC cron times and a Central-time offset check produce one
   scheduled run at 10:35 CT year-round (subject to normal GitHub queue
   delays). Serialized execution and the bot's dated marker avoid
   duplicate comments. A second dispatch on the same day does not
   replace or duplicate the original report; inspect its run separately.

## What runs

- The main SHA is the immutable workflow trigger SHA; the declared review
  PR is resolved once before testing to its immutable head. Each runs its
  own install, typecheck, unit tests, RTM structural check, build/startup
  refusal checks, Chromium setup, full local E2E, and regenerated RTM.
- Main and review run on separate runners. Each exports the checked-out SHA,
  Actions step outcomes and its own upload ID. A fresh collector for each
  lane checks out the pinned main revision and reads only that ID. Missing
  evidence cannot turn a failed step green. The publisher receives bounded
  JSON job outputs and never downloads candidate code or artifacts.
- Counts for the review lane are candidate-reported. A candidate can change
  its own tests and reports. Gate outcomes come from Actions, not those files.
  No review PR is chosen automatically. The report preserves the resolver's
  reason when a candidate is unavailable or excluded.
- No repo secrets are passed to test code; checkout credentials are not
  persisted. Candidate test artifacts are bounded, structured data only.
  No candidate checkout or arbitrary candidate artifact text executes in
  the main-only publisher. Synthetic local test results are not
  independent security/quality attestation.
- The hosted job performs read-only GETs against the fixed staging and
  production host names, including /api/version and the legacy pilot Drop
  page. No cache purge, form submissions, payment, SMS, migration, hosted
  mutation or deployment. Protection, redirects, unreachable or missing
  SHA are reported honestly. A text hint is not a cutoff verdict.
- Missing or red test evidence is never green. Failed test steps still
  produce a report. The only issue-write step posts to #109 using GitHub's
  per-run token. A delivery/API failure fails that job visibly; there is
  no fallback to personal credentials. Existing CI and promotion rules
  remain unchanged.
- Legacy RTM evidence is labeled **not v9 coverage**. Completing the v9
  remap/ratchet, live iPhone/auth/checkout and physical pickup verification,
  and independent Claude review are separate work, not claimed here.
- Protected staging: no bypass secret is added or exposed by this workflow.
  A future, separately approved read-only authenticated smoke check may
  complement the hosted observation. Do not count any protected result as
  verified. The production expired Drop and temporary signup export must
  be addressed in their own owner-approved release, never by this job.

## Acceptance and local test

`node --import tsx --test tests/unit/daily-qa.test.ts` exercises RD-01 through
RD-04, including fixture failures, cross-repository rejection, SHA mismatch,
Central dual-cron selection, message deduplication, GET-only/protected
observations, untrusted artifact sanitization, minimal permissions and
deployment disablement. Existing CI continues to exercise the full suite.
Actual scheduled execution and delivery remain unverified until merge and
main dispatch are authorized.
