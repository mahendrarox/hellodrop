-- Roll back capture without destroying evidence. Refuse removal after use.
SET LOCAL lock_timeout='3s';
LOCK TABLE hd_studio.test_run, hd_studio.next_drop_intent IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT FROM hd_studio.next_drop_intent) THEN
    RAISE EXCEPTION 'Preserve next Drop consent records before rollback';
  END IF;
END $$;
DROP TRIGGER keep_next_drop_intent ON hd_studio.test_run;
DROP FUNCTION hd_studio.keep_next_drop_intent();
DROP TABLE hd_studio.next_drop_intent;
