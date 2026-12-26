# One private Saffron Table rehearsal

This release uses the existing staging installation of 001 and 002. The local publication workflow in 003 is separate. Never use this procedure for production.

1. Verify a staging-only database, encrypted backup, disposable restore and rollback. Require green CI and an independent Claude PASS on the exact head. Check that live payments and SMS are off. Verify the signed-in Studio version against the approved terms, including media and times, with the application validator on the restored copy.
2. Apply 004 in one transaction. The new role starts without login. Provision an independent random login through private secret handling and set HD_RUN_PASSWORD as a sensitive staging preview variable. Never reuse Studio credentials. Verify the role can execute only the three run functions in this schema and cannot select tables, write drafts, activate a run or insert media. The two hosts share deployment infrastructure and host-specific access gates. Studio continues to use its original role.
3. After separate test restaurant confirmation and founder approval, invoke hd_studio.activate_test once as the staging operator. Bind the pre-approved restaurant scope, draft ID, revision 2, full SHA-256 digest of the approved PostgreSQL JSONB text, exact UTC cutoff and distinct synthetic decision principals. Do not derive approval inputs from a fresh read of mutable data. Verify the exact snapshot, zero orders and media before switching the protected customer alias. The preview pin HD_STUDIO_RUN is the same draft ID and revision separated by a colon.
4. Check signed-out denials, wrong roles, order count and the original batch. Verify the authorized synthetic order through the customer and restaurant pages, with a fresh preview deployment before pickup. Confirm exactly one handover.

## Recovery

The down migration is only for a completely empty installation. It refuses a recorded decision. Preserve all populated rows and the role.

To suspend new claims on a populated run, the staging operator sets sales_enabled to false on the singleton row with an exact drop_id and revision predicate. Verify one row matched and test_snapshot reports is_current false. Confirm existing receipts and pickup still work. This change has no effect on the original batch. Keep a working pickup build and the original pin in place. Restore service by fixing the connection or deploying a reviewed compatible reader against the same approved snapshot. Preserve all audit and order data. Never overwrite the approved digest, cutoff or decisions to work around a failed validation.

Only resume with operator authorization after verifying the same terms, both decisions, the current revision, the claim window and the repaired path. Set sales_enabled back to true for the same row. A newer draft remains ineligible. If the site itself is broken before any sales, move the protected customer alias back to its recorded predecessor while retaining the new run for investigation.
