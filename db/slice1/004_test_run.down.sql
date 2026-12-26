-- Turn off the switch for a populated run. Never discard decisions or orders.
LOCK TABLE hd_studio.test_run IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS(SELECT FROM hd_studio.test_run) THEN RAISE EXCEPTION 'Run must be retained'; END IF;
END $$;
DROP FUNCTION hd_studio.save_test(uuid,integer,integer,jsonb,boolean);
DROP FUNCTION hd_studio.test_media(uuid,integer,text);
DROP FUNCTION hd_studio.test_snapshot(uuid,integer);
DROP FUNCTION hd_studio.activate_test(uuid,uuid,integer,text,timestamptz,uuid,uuid);
DROP TABLE hd_studio.test_run;
REVOKE USAGE ON SCHEMA hd_studio FROM hd_run_app;
DROP ROLE hd_run_app;
