-- Rehearse in one transaction. Never discard an approval to downgrade.
SET LOCAL lock_timeout='3s';
LOCK TABLE hd_studio.test_run,hd_studio.test_run_history IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS(SELECT FROM hd_studio.test_run_history)
    OR EXISTS(SELECT FROM hd_studio.test_run WHERE revision<>2)
    THEN RAISE EXCEPTION 'Approved release retained'; END IF;
END $$;
ALTER TABLE hd_studio.test_run DROP CONSTRAINT test_run_positive_revision,
  ADD CONSTRAINT test_run_revision_check CHECK(revision=2);
DROP TABLE hd_studio.test_run_history;

CREATE OR REPLACE FUNCTION hd_studio.activate_test(scope_id uuid,target uuid,v integer,approved_digest text,
  approved_cutoff timestamptz,restaurant_actor uuid,founder_actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM 1 FROM hd_studio.drop_draft d
    JOIN hd_studio.drop_version t ON t.drop_id=d.id AND t.revision=d.revision
    WHERE d.id=target AND d.revision=v AND v=2
    AND d.restaurant_id=scope_id AND scope_id='00000000-0000-4000-8000-000000000441'
    AND restaurant_actor<>founder_actor
    AND t.terms @> '{"restaurant":"Saffron Table","city":"Prosper","name":"Biryani Test Tray",
      "price":"32","mode":"included","limit":"2","stock":"20","address":"123 Sample Way",
      "start":"18:00","end":"20:00","contains":["Milk"]}'::jsonb
    AND t.terms->>'cutoff'=(t.terms->>'date')||'T16:00'
    AND t.terms->>'contents' ILIKE '%raita%'
    AND EXISTS(SELECT FROM hd_studio.media WHERE id::text=t.terms->>'poster' AND mime LIKE 'image/%')
    AND (t.terms->>'video'='' OR EXISTS(SELECT FROM hd_studio.media WHERE id::text=t.terms->>'video' AND mime='video/mp4'))
    AND encode(sha256(convert_to(t.terms::text,'UTF8')),'hex')=approved_digest
    AND ((t.terms->>'cutoff')::timestamp AT TIME ZONE 'America/Chicago')=approved_cutoff
    AND clock_timestamp()<approved_cutoff FOR UPDATE OF d;
  IF NOT FOUND OR clock_timestamp()>=approved_cutoff
     OR EXISTS(SELECT FROM hd_studio.test_run)
     OR EXISTS(SELECT FROM hd_studio.restaurant_confirmation WHERE drop_id=target AND revision=v)
    THEN RAISE EXCEPTION 'Approval mismatch'; END IF;
  PERFORM hd_studio.confirm_draft(scope_id,target,v,restaurant_actor);
  INSERT INTO hd_studio.test_run(drop_id,revision,terms_digest,cutoff,founder,approved_at)
    VALUES(target,v,approved_digest,approved_cutoff,founder_actor,clock_timestamp());
END $$;
REVOKE ALL ON FUNCTION hd_studio.activate_test(uuid,uuid,integer,text,timestamptz,uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role,hd_studio_app;
