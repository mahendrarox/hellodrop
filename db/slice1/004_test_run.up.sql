-- One synthetic staging run. Installation never publishes a draft.
-- Provision the exact revision only after both explicit human decisions.
SET LOCAL lock_timeout='3s';
CREATE TABLE hd_studio.test_run (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  drop_id uuid NOT NULL,
  revision integer NOT NULL CHECK(revision=2),
  terms_digest text NOT NULL,
  cutoff timestamptz NOT NULL,
  founder uuid NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  generation integer NOT NULL DEFAULT 0 CHECK(generation>=0),
  state jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(state)='object' AND octet_length(state::text)<1048576),
  FOREIGN KEY(drop_id,revision) REFERENCES hd_studio.restaurant_confirmation
);
ALTER TABLE hd_studio.test_run ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hd_studio.test_run FROM PUBLIC,anon,authenticated,service_role,hd_studio_app;

-- Operator only. Use the previously approved ID and digest, never compute
-- approval inputs from the latest draft. Both decisions commit together.
CREATE FUNCTION hd_studio.activate_test(scope_id uuid,target uuid,v integer,approved_digest text,
  approved_cutoff timestamptz,restaurant_actor uuid,founder_actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM 1 FROM hd_studio.drop_draft d
    JOIN hd_studio.drop_version t ON t.drop_id=d.id AND t.revision=d.revision
    WHERE d.id=target AND d.revision=v AND v=2
    AND d.restaurant_id=scope_id AND scope_id='00000000-0000-4000-8000-000000000441'
    AND restaurant_actor<>founder_actor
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

CREATE FUNCTION hd_studio.test_snapshot(target uuid,v integer)
RETURNS TABLE(terms jsonb,approved_at timestamptz,is_current boolean,generation integer,state jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT t.terms,r.approved_at,d.revision=r.revision,r.generation,r.state
 FROM hd_studio.test_run r
 JOIN hd_studio.drop_version t USING(drop_id,revision)
 JOIN hd_studio.restaurant_confirmation c USING(drop_id,revision)
 JOIN hd_studio.drop_draft d ON d.id=r.drop_id
 WHERE r.drop_id=target AND r.revision=v AND c.actor<>r.founder AND c.confirmed_at<=r.approved_at
 AND r.terms_digest=encode(sha256(convert_to(t.terms::text,'UTF8')),'hex')
 AND r.approved_at<r.cutoff AND ((t.terms->>'cutoff')::timestamp AT TIME ZONE 'America/Chicago')=r.cutoff
 AND d.restaurant_id='00000000-0000-4000-8000-000000000441';
$$;

-- Serialize with edits and compare-and-swap against the exact snapshot.
-- The approval and immutable terms are never writable by the application.
CREATE FUNCTION hd_studio.save_test(target uuid,v integer,expected integer,changes jsonb,purchase boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE snap record;
BEGIN
  PERFORM 1 FROM hd_studio.drop_draft WHERE id=target FOR UPDATE;
  SELECT * INTO snap FROM hd_studio.test_snapshot(target,v);
  IF NOT FOUND OR expected IS DISTINCT FROM snap.generation THEN RETURN false; END IF;
  IF purchase IS NOT FALSE AND NOT snap.is_current THEN RETURN false; END IF;
  UPDATE hd_studio.test_run SET state=changes,generation=generation+1
    WHERE drop_id=target AND revision=v AND generation=expected;
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION hd_studio.test_snapshot(uuid,integer),hd_studio.save_test(uuid,integer,integer,jsonb,boolean)
  FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION hd_studio.test_snapshot(uuid,integer),hd_studio.save_test(uuid,integer,integer,jsonb,boolean)
  TO hd_studio_app;
