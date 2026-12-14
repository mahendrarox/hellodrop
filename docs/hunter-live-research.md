# Hunter live research (Issue #254)

Operator-only, read-only research at `/studio/hunter` (also reached from Discover after a Pick). Posts to `POST /api/hunter/research`.

**Server env (never `NEXT_PUBLIC_*`):** `OPENAI_API_KEY`, `HUNTER_OPERATOR_TOKEN` (the operator signs in with it; compared in constant time before any provider call), optional `HUNTER_RESEARCH_MODEL`, `HUNTER_RATE_PER_MINUTE` (default 5), `HUNTER_MAX_CONCURRENT` (default 1). `HUNTER_RESEARCH_PROVIDER=fixture` selects deterministic fixtures for CI/dev and is refused when `DEALSPRO_ENV=production`.

**Honesty:** a missing key/token, timeout, provider error or empty search returns a visible "unavailable" state, never fixture data. Fixture reports are labelled `FIXTURE`. Every recommendation is labelled unconfirmed; economics are illustrative integer-cent math; a savings claim is shown only for an equivalent portion.

**Storage:** reports are session-only (shown, not stored). Run state and usage (no secrets, no private data) are kept in a bounded in-memory log and printed to the server log. Durable, environment-scoped storage is a follow-up, as are "select a recommendation -> existing validated draft" and outcome learning (#176). This slice never touches Drops (#146 paths are untouched).

**Staging smoke (operator-authorized, never run by CI):**
`HUNTER_SMOKE_URL=https://<staging> HUNTER_OPERATOR_TOKEN=... npm run hunter:smoke -- "DLF - Desi Local Food" "Prosper, TX" "<unrelated>" "<city, ST>" "<ambiguous or nonexistent>" "<city, ST>"`
prints a sanitized receipt that separates LIVE from FIXTURE evidence.

**RD-08 status: BLOCKED.** No staging secrets or operator authorization were available to this run, so no real DLF run was made and no live receipt exists. Fixture tests passing is not operational acceptance.
