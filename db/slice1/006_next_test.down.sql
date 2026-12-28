-- Only before any switch. Never discard a retained run or rewind a pass.
SET LOCAL lock_timeout='3s';
LOCK TABLE hd_studio.test_run IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS(SELECT FROM hd_studio.test_run WHERE NOT singleton) THEN
    RAISE EXCEPTION 'Prior runs retained. Keep the compatible functions.';
  END IF;
END $$;
DROP FUNCTION hd_studio.next_test(uuid,integer,uuid,integer,text,timestamptz,uuid,uuid);
DROP INDEX hd_studio.test_run_one_current;
ALTER TABLE hd_studio.test_run DROP CONSTRAINT test_run_by_drop,
  ADD CONSTRAINT test_run_singleton_check CHECK(singleton),
  ADD CONSTRAINT test_run_pkey PRIMARY KEY(singleton);
CREATE OR REPLACE FUNCTION hd_studio.test_snapshot(target uuid,v integer)
RETURNS TABLE(terms jsonb,approved_at timestamptz,is_current boolean,generation integer,state jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT t.terms,r.approved_at,d.revision=r.revision AND r.sales_enabled,r.generation,r.state
 FROM hd_studio.test_run r
 JOIN hd_studio.drop_version t USING(drop_id,revision)
 JOIN hd_studio.restaurant_confirmation c USING(drop_id,revision)
 JOIN hd_studio.drop_draft d ON d.id=r.drop_id
 WHERE r.drop_id=target AND r.revision=v AND c.actor<>r.founder AND c.confirmed_at<=r.approved_at
 AND r.terms_digest=encode(sha256(convert_to(t.terms::text,'UTF8')),'hex')
 AND r.approved_at<r.cutoff AND ((t.terms->>'cutoff')::timestamp AT TIME ZONE 'America/Chicago')=r.cutoff
 AND d.restaurant_id='00000000-0000-4000-8000-000000000441';
$$;

CREATE OR REPLACE FUNCTION hd_studio.save_test(target uuid,v integer,expected integer,changes jsonb,purchase boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE snap record;
BEGIN
  PERFORM 1 FROM hd_studio.drop_draft WHERE id=target FOR UPDATE;
  PERFORM 1 FROM hd_studio.test_run WHERE drop_id=target AND revision=v FOR UPDATE;
  SELECT * INTO snap FROM hd_studio.test_snapshot(target,v);
  IF NOT FOUND OR expected IS DISTINCT FROM snap.generation THEN RETURN false; END IF;
  IF purchase IS NOT FALSE AND NOT snap.is_current THEN RETURN false; END IF;
  -- A pickup/maintenance write cannot introduce a new hold or payment,
  -- even if a caller passes false in place of the purchase flag.
  IF purchase IS FALSE AND EXISTS(
    SELECT FROM jsonb_array_elements(changes->'orders') n
    WHERE NOT EXISTS(SELECT FROM jsonb_array_elements(snap.state->'orders') o
      WHERE (o-'used')=(n-'used'))
  ) THEN RETURN false; END IF;
  -- Preserve every paid order, including any existing pickup time.
  IF EXISTS(SELECT FROM jsonb_array_elements(snap.state->'orders') o WHERE o ? 'paid'
    AND NOT EXISTS(SELECT FROM jsonb_array_elements(changes->'orders') n
      WHERE o=n OR (NOT o ? 'used' AND o=(n-'used'))))
  THEN RETURN false; END IF;
  UPDATE hd_studio.test_run SET state=changes,generation=generation+1
    WHERE drop_id=target AND revision=v AND generation=expected
      AND (purchase IS FALSE OR (sales_enabled AND clock_timestamp()<cutoff));
  RETURN FOUND;
END $$;
