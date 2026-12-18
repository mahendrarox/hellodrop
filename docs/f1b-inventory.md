# F1b inventory review • #325

This is a review candidate for #296. No hosted database changes, credentials, new projects, traffic switches or automatic migrations. The SQL lives in `db/candidates/001_inventory.sql`. It requires a caller-managed transaction and deliberately fails if the target schema already exists.

## Baseline and compatibility

On December 17, 2026, read-only inventory showed both existing HelloDrop projects healthy in us-west-2 on PostgreSQL 17. Staging returned zero public tables and zero migrations. Verify again immediately before a hosted change. Earlier owner checks reported no managed backups or point-in-time recovery. Treat recovery as unproven until a current export has been restored and checked.

| v9 source | Storage in private schema hd_inventory | Boundary |
|---|---|---|
| FeedTables.areas and cuisines | areas, cuisines | One default at most, managed cuisine IDs, unique slugs |
| FeedTables.restaurants | restaurants | Terms and pilot slots, one active restaurant per area and cuisine, seven per area |
| FeedTables.drops | drops | Permanent slug, fixed dish and seller, retirement pointer |
| FeedTables.drop_runs | drop_runs | UTC timestamps, integer cents, pickup only, bounded counters, ordered confirmation and authorization |
| Marshall, O-9 | audit | Both decisions and invalidation survive edits. Preserve actor, version, channel, phone caller if applicable, timestamps and offer snapshots |

The existing TypeScript reader derives status and ranking. Read tests use synthetic rows only. Stored decision records use UUID versions. The #344 local candidate binds each authenticated actor to a private, one-use decision ticket for the exact submitted offer version. See [verified approval boundary](f1b-approval-gates.md). A phone log is evidence only, not authentication and not sufficient for either gate. Never derive the submitted version from an unattended read of the latest offer. A reduction permitted by R-20 retains the approved version. An increase or material edit rotates it. No automatic approval or publication path exists here.

The private schema grants no API access, including to service_role. Browser and service roles cannot call the candidate directly. Before Studio changes hands, design and test a narrow authenticated server boundary, including role checks, immutable media identity, actor attribution for edits, full admin audit, template and margin checks, cross-Drop limits, public column projection, pause behavior and idempotent writes. Never serialize internal rows directly to customers. No localStorage data is imported or removed. Fixture URLs and sample approvals stay outside the database. F2 and commerce remain separate.

## Rehearsal

Run `npm ci` and `npm test`. For a focused check run `node --import tsx --test tests/unit/inventory-postgres.test.ts`. The pinned test-only PGlite dependency runs PostgreSQL 17 in memory, creates disposable mock roles and never reads a database URL. The recovery case snapshots a synthetic pre-change sentinel, rolls back the DDL, applies it, restores the snapshot into a second isolated instance, verifies the prior state, then reapplies the schema. This exercises local recovery only. The Linux Actions runner also starts a private native PostgreSQL cluster and races 50 separate connections for pilot activation, run approval and the five remaining units. With a local PostgreSQL toolchain installed, set INVENTORY_NATIVE_TEST=1 to run the same checks. Hosted roles, managed extensions, API exposure and the full T-20 payment race require separate evidence.

## Staging release checklist for #296

1. Record the reviewed commit, independent review, owner migration approval and change window. Confirm the actual staging project ID against the protected staging reference and verify it differs from the production reference. Refuse on missing or ambiguous identity. Keep live payments and messaging disabled. Do not bypass the Stripe startup check.
2. Re-inventory schemas, roles, grants, extensions, data, storage and migration history. Stop on unexpected objects, a conflicting schema or concurrent writers. Preserve the original read path and keep writes gated.
3. Take an encrypted, access-controlled offsite export of application schema, data and required role/grant definitions. Inventory storage files and managed services separately. Record checksum, time and custodian in private release evidence. Never put dumps or credentials in this repository.
4. Rehearse the export in a disposable compatible PostgreSQL 17 instance. Compare objects, row counts, constraints, grants, RLS and sentinel queries with the captured baseline. Resolve differences and record elapsed recovery time before proceeding. A local synthetic test alone cannot satisfy this step.
5. After approval, package the exact reviewed DDL as a versioned staging migration. Use a transaction, bounded lock wait and an abort-on-error runner. Check the five inventory tables, audit, private authority/session/ticket tables, indexes, triggers, schema isolation and role denials before commit. Roll back the transaction on failure. Record the migration version. Re-run access checks and concurrent pilot capacity and approval tests on isolated copies. Verify no customer route or fixture behavior changed.
6. On a post-commit issue, keep the new path disabled, preserve writes and capture diagnostics. Continue serving the prior application. Prefer a reviewed additive repair. If recovery is necessary, restore and compare in isolation first, reconcile any intervening writes and obtain specific approval for cutover. Never reset either hosted project or discard data. Production requires separate recovery evidence and owner authorization.
