# Independent Claude review for Codex PRs

## Activation and existing requests

This workflow becomes available only after owner-approved integration on main.
The push that adds the queue file to main reviews the latest open revisions of
#356, #357 and #358 in that order. A failed item is recorded, successful siblings
can still publish, and the run fails if any item failed. There is no merge,
deployment, builder dispatch, issue label or environment change in this workflow.
The workflow cannot independently certify its own introduction.

Open, reopen, edit, ready-for-review and synchronize events include draft and
stacked delivery branches. The workflow checks the issuing repository, author,
delivery branch, primary issue, owner claim and absence of a conflicting Claude
builder assignment. Stacked reviews do not replace the main-based delivery gate.
A new commit needs a fresh verdict. If an issue is assigned after opening a PR,
use the manual replay or update the PR. Claims, PR descriptions and comments
never grant merge permission.

## Operation

Use Actions → Independent Claude review → Run workflow on main. Enter the PR
number to retry one request or leave it blank to process the three original
PRs. Existing GitHub Actions bot reviews for the same head, base and issue/PR
context are skipped. Review identity includes a SHA-256 digest of that context.
The workflow queues events serially. A superseded event cannot publish a current
verdict. GitHub binds each COMMENT review to the exact commit even if a push
races the final check. Always compare the review commit to the current head.

The reviewer prefers the existing CLAUDE_CODE_OAUTH_TOKEN Actions secret.
Metered ANTHROPIC_API_KEY fallback requires explicit repository variable
CLAUDE_REVIEW_ALLOW_API=true and an absent OAuth token. A missing credential,
malformed response, incomplete patch or oversized packet fails the run without
a fabricated verdict. Inspect the job stage, correct the cause and replay.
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

The existing ChatGPT repair watch covers #356–358 only. No general automatic
code repair is authorized by this workflow.
