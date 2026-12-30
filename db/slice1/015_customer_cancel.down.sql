-- Remove new entry point; retain completed cancellation records and original orders.
SET LOCAL lock_timeout='3s';
DROP FUNCTION hd_studio.cancel_test_order(uuid,integer,integer,text,text,bigint,integer,integer);
