# Independent Claude review for Codex PRs

## Activation and existing requests

This workflow becomes available only after owner-approved integration on main.
The push that adds the queue file to main reviews the latest open revisions of
#356, #357 and #358 in that order, then #373 and #375. Each PR must still
be open and eligible. A failed item is recorded, successful siblings
can still publish, and the run fails if any item failed. There is no merge,
deployment, builder dispatch, issue label or environment change in this workflow.
The workflow cannot independently certify its own introduction. Before it is
on main, comments asking Claude for review do not start this workflow.
Do not label a Codex delivery as an approved Claude build to obtain a review.

Open, reopen, edit, ready-for-review and synchronize events include draft and
stacked delivery branches. The workflow checks the issuing repository, author,
delivery branch, primary issue, owner claim and absence of a conflicting Claude
builder assignment. Stacked reviews do not replace the main-based delivery gate.
A new commit needs a fresh verdict. If an issue is assigned after opening a PR,
use the manual replay or update the PR. Claims, PR descriptions and comments
never grant merge permission.

## Operation

Only the installer checks for pending packets. Analysis always serializes
the collected list after successful collection and setup. An all-skipped
run sends an encoded empty list and succeeds. Collection failures retain
their PR numbers and fail publication individually. Missing output fails closed.
Collection and installation have eight minutes each. Analysis has a shared
40-minute deadline and a ten-minute limit per invocation. On expiry, completed
reviews still publish and unstarted items report BATCH_DEADLINE.

Use Actions → Independent Claude review → Run workflow on main. Enter the PR
number to retry one request or leave it blank to process the five queued
PRs. The review key covers the head SHA, target branch name, issue number,
issue title and body, delivery linkage, evidence tags and acceptance criteria.
Editing a receipt or advancing the tip of the same target branch does not
consume another review. The recorded base SHA is the snapshot supplied to
Claude. A different target branch, changed requirements or a changed head
invalidates a pending verdict. The publisher rechecks the live assignment.
The workflow queues events serially. A superseded event cannot publish a current
verdict. GitHub binds each COMMENT review to the exact commit even if a push
races the final check. Always compare the review commit to the current head.

The reviewer uses only the existing CLAUDE_CODE_OAUTH_TOKEN Actions secret.
It never receives an API key. A missing or rejected token fails the affected
review without switching to a billed API. GitHub does not need a browser
session. Subscription usage still counts. For a zero-additional-spend launch,
verify paid overage is disabled on the Claude account and that runner time
is included before authorizing activation. The workflow cannot check those
account settings. A malformed response, incomplete patch or oversized packet
fails the run without a fabricated verdict. Inspect the failed stage before replay.
Read the first code for the affected PR.

- SUPERSEDED and ALREADY_REVIEWED are deliberate skips. INELIGIBLE skips
  an unrelated incoming PR, but fails a queued target or a review that
  loses eligibility before publication. Check the open PR and owner claim.
- LINKAGE_AMBIGUOUS, ASSIGNMENT_CONFLICT and CRITERIA_MISSING identify
  problems with the issue reference, builder assignment or acceptance criteria.
- API_REFUSED, API_INVALID_LIST and API_INCOMPLETE indicate GitHub access or
  enumeration problems. DIFF_INCOMPLETE includes missing or binary patches.
  DIFF_TOO_LARGE exceeds the input limit. REVISION_MISSING and REVISION_CHANGED
  require checking the branch and commit. COLLECTION_FAILED covers unexpected
  collection errors.
- REPORT_TOO_LARGE rejects only that PR. Both the raw model answer and the
  normalized item must fit 32 KiB each. The rendered comment stays below
  24,000 bytes. Only documented fields reach the publisher. Other reviews
  continue in order, and the final job fails for any failed item.

TOKEN_MISSING stops before
invocation. CLI_SPAWN, CLI_EXIT and CLI_TIMEOUT identify process failures.
CLI_ENVELOPE means Claude reported an error or an unexpected response shape.
INVALID_JSON and INVALID_REVIEW distinguish parsing from verdict validation.
CONTEXT_CHANGED or STALE_TARGET means the result must not be published.
PRIOR_STAGE_FAILED points back to collection or analysis. No raw CLI output,
review packet or credential is included in these diagnostics.

Disable this workflow in Actions to stop automatic reviews independently of
the Claude builder. No approval label starts the reviewer.

## Trust and evidence

Only trusted main scripts run. The collector reads the full PR patch, linked
criteria and current CI snapshot. The model receives these as data plus v9,
handoff, working rules and RTM mapping. It has no tools, repository checkout
as its working directory, GitHub token or shared session. Each request can
consume Claude usage. The limit is 300,000 bytes of packet JSON plus governance.
Binary or incomplete diffs require separate review. No CI artifacts are executed.
Treat AI output as untrusted evidence and verify each proposed repair.

A separate publisher has read-only contents access and permission to post
PR reviews. It validates identity and every RD result before posting a COMMENT
review under github-actions[bot]. PASS, REQUEST_CHANGES and INCOMPLETE are
advisory findings. None is a GitHub approval. A green workflow confirms
processing only. Verify actual CI results, gate evidence, independent review
and owner approval separately. CI may still be running at collection time.

Repair watches operate separately. This workflow cannot authorize code changes.
