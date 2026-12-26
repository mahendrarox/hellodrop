-- Apply after 004 in one transaction. Installing this upgrade never activates a draft.
SET LOCAL lock_timeout='3s';
ALTER TABLE hd_studio.test_run DROP CONSTRAINT test_run_revision_check,
  ADD CONSTRAINT test_run_positive_revision CHECK(revision>0);

-- The existing confirmation and immutable terms are retained under the same key.
CREATE TABLE hd_studio.test_run_history (
  drop_id uuid NOT NULL,
  revision integer NOT NULL,
  terms_digest text NOT NULL,
  cutoff timestamptz NOT NULL,
  founder uuid NOT NULL,
  approved_at timestamptz NOT NULL,
  generation integer NOT NULL,
  superseded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(drop_id,revision),
  FOREIGN KEY(drop_id,revision) REFERENCES hd_studio.restaurant_confirmation
);
ALTER TABLE hd_studio.test_run_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hd_studio.test_run_history FROM PUBLIC,anon,authenticated,service_role,hd_studio_app,hd_run_app;

CREATE OR REPLACE FUNCTION hd_studio.activate_test(scope_id uuid,target uuid,v integer,approved_digest text,
  approved_cutoff timestamptz,restaurant_actor uuid,founder_actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE prior hd_studio.test_run%ROWTYPE; proposed jsonb;
BEGIN
  SELECT t.terms INTO proposed FROM hd_studio.drop_draft d
    JOIN hd_studio.drop_version t ON t.drop_id=d.id AND t.revision=d.revision
    WHERE d.id=target AND d.revision=v AND v>0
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
     OR EXISTS(SELECT FROM hd_studio.restaurant_confirmation WHERE drop_id=target AND revision=v)
    THEN RAISE EXCEPTION 'Approval mismatch'; END IF;
  -- Same lock order as save_test. A switch moves the approval only. Orders,
  -- pickup codes, inventory, audit, abuse counters and the pause flag stay put.
  SELECT * INTO prior FROM hd_studio.test_run WHERE singleton FOR UPDATE;
  IF FOUND THEN
    IF prior.drop_id<>target OR v<=prior.revision OR prior.cutoff<>approved_cutoff
      OR coalesce(proposed->>'video','')=''
      OR NOT EXISTS (SELECT FROM hd_studio.test_snapshot(target,prior.revision) s
        WHERE (s.terms-'poster'-'video')=(proposed-'poster'-'video')
          AND s.terms->>'video' IS DISTINCT FROM proposed->>'video')
      OR EXISTS (SELECT FROM jsonb_array_elements(prior.state->'orders') o
        WHERE NOT (o ? 'paid') AND (o->>'expires')::bigint>extract(epoch FROM clock_timestamp())*1000)
    THEN RAISE EXCEPTION 'Approval mismatch or pending hold'; END IF;
    INSERT INTO hd_studio.test_run_history(drop_id,revision,terms_digest,cutoff,founder,approved_at,generation)
      VALUES(prior.drop_id,prior.revision,prior.terms_digest,prior.cutoff,prior.founder,prior.approved_at,prior.generation);
  END IF;
  IF clock_timestamp()>=approved_cutoff THEN RAISE EXCEPTION 'Approval mismatch'; END IF;
  PERFORM hd_studio.confirm_draft(scope_id,target,v,restaurant_actor);
  IF prior.drop_id IS NULL THEN
    INSERT INTO hd_studio.test_run(drop_id,revision,terms_digest,cutoff,founder,approved_at)
      VALUES(target,v,approved_digest,approved_cutoff,founder_actor,clock_timestamp());
  ELSE
    UPDATE hd_studio.test_run
      SET revision=v,terms_digest=approved_digest,founder=founder_actor,
          approved_at=clock_timestamp(),generation=generation+1
      WHERE singleton;
  END IF;
END $$;
REVOKE ALL ON FUNCTION hd_studio.activate_test(uuid,uuid,integer,text,timestamptz,uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role,hd_studio_app,hd_run_app;
