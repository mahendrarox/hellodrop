# Hunter live research (Issue #254)

Read-only. Route: `POST /api/hunter/research` (Studio: `/studio/hunter`). Creates no Drop, sends nothing, publishes nothing.

Server env: `OPENAI_API_KEY` (server-only), `HUNTER_OPERATOR_TOKEN` (unset = everyone refused), optional `HUNTER_RESEARCH_MODEL`,
`HUNTER_RESEARCH_TIMEOUT_MS`, `HUNTER_RESEARCH_MAX_TOOL_CALLS`, `HUNTER_RESEARCH_MAX_OUTPUT_TOKENS`, `HUNTER_RESEARCH_MAX_PER_HOUR`,
`HUNTER_RESEARCH_MAX_CONCURRENT`. `HUNTER_RESEARCH_PROVIDER=fixture` (CI only, refused in production) selects deterministic fixtures; reports say FIXTURE.

**Persistence:** reports are session-only. Durable, environment-scoped storage is a follow-up (with select-recommendation -> validated unpublished draft).

**Staging acceptance (RD-08) is BLOCKED** until an operator supplies staging URL, operator token and `OPENAI_API_KEY`, then runs
`HUNTER_SMOKE_BASE_URL=... HUNTER_OPERATOR_TOKEN=... npm run hunter:smoke` (DLF Prosper TX, an unrelated merchant, a nonexistent one) and a human reviews the receipt.
