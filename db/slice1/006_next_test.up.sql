-- Private staging only. Install in one transaction after 005.
-- singleton now marks the one active run. Earlier rows keep their full
-- signed terms, state, approval, generation and original pickup dates.
SET LOCAL lock_timeout='3s';
ALTER TABLE hd_studio.test_run DROP CONSTRAINT test_run_pkey,
  DROP CONSTRAINT test_run_singleton_check,
  ADD CONSTRAINT test_run_by_drop PRIMARY KEY(drop_id);
CREATE UNIQUE INDEX test_run_one_current ON hd_studio.test_run(singleton) WHERE singleton;

-- Operator only. Delegate both approval checks to 005. Any error (including
-- failure to insert the new run) rolls back the old pointer as well.
CREATE FUNCTION hd_studio.next_test(previous_id uuid, previous_rev integer,
  target uuid, v integer, approved_digest text, approved_cutoff timestamptz,
  restaurant_actor uuid, founder_actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE prior hd_studio.test_run%ROWTYPE; original jsonb; proposed jsonb;
  scope_id constant uuid := '00000000-0000-4000-8000-000000000441';
BEGIN
  IF target IS NULL OR target=previous_id OR approved_digest IS NULL
     OR approved_cutoff IS NULL OR restaurant_actor IS NULL OR founder_actor IS NULL
     OR restaurant_actor=founder_actor THEN RAISE EXCEPTION 'Invalid run decision'; END IF;
  PERFORM 1 FROM hd_studio.drop_draft WHERE id IN (previous_id,target) ORDER BY id FOR UPDATE;
  SELECT * INTO prior FROM hd_studio.test_run
    WHERE singleton AND drop_id=previous_id AND revision=previous_rev FOR UPDATE;
  IF NOT FOUND OR NOT prior.sales_enabled OR clock_timestamp()<prior.cutoff+interval '4 hours'
    OR EXISTS(SELECT FROM jsonb_array_elements(prior.state->'orders') o
      WHERE NOT (o ? 'paid') AND (o->>'expires')::bigint>extract(epoch FROM clock_timestamp())*1000)
    THEN RAISE EXCEPTION 'Previous run unavailable or still active'; END IF;
  SELECT terms INTO original FROM hd_studio.test_snapshot(previous_id,previous_rev) WHERE is_current;
  SELECT terms INTO proposed FROM hd_studio.drop_version WHERE drop_id=target AND revision=v;
  -- The original synthetic contract fixes 4 pm cutoff and 6-8 pm pickup.
  -- No re-pricing, swapped assets, edited allergens or overlapping windows.
  IF original IS NULL OR proposed IS NULL OR coalesce(proposed->>'video','')=''
    OR (proposed-'date'-'cutoff'-'opens') IS DISTINCT FROM (original-'date'-'cutoff'-'opens')
    OR NOT (coalesce(proposed->>'opens','') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$')
    OR ((proposed->>'opens')::timestamp AT TIME ZONE 'America/Chicago')<prior.cutoff+interval '4 hours'
    OR ((proposed->>'opens')::timestamp AT TIME ZONE 'America/Chicago')>=approved_cutoff
    THEN RAISE EXCEPTION 'Different contract or invalid window'; END IF;
  UPDATE hd_studio.test_run SET singleton=false WHERE drop_id=previous_id;
  PERFORM hd_studio.activate_test(scope_id,target,v,approved_digest,approved_cutoff,restaurant_actor,founder_actor);
END $$;
REVOKE ALL ON FUNCTION hd_studio.next_test(uuid,integer,uuid,integer,text,timestamptz,uuid,uuid)
  FROM PUBLIC,anon,authenticated,service_role,hd_studio_app,hd_run_app;

-- Read older paid orders into the existing server-only pass history. They
-- never form part of a new run's writable state or its quantity calculation.
CREATE OR REPLACE FUNCTION hd_studio.test_snapshot(target uuid,v integer)
RETURNS TABLE(terms jsonb,approved_at timestamptz,is_current boolean,generation integer,state jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT t.terms,r.approved_at,d.revision=r.revision AND r.singleton AND r.sales_enabled,r.generation,
 CASE WHEN r.singleton THEN (r.state-'history') || jsonb_build_object('history',
   coalesce((SELECT jsonb_agg(jsonb_build_object(
     'version',h.drop_id::text||':'||h.revision::text,
     'quantity',20,'opened',floor(extract(epoch FROM h.approved_at)*1000),
     'pickupSlot',jsonb_build_object('start',extract(epoch FROM h.cutoff+interval '2 hours')*1000,
                                   'end',extract(epoch FROM h.cutoff+interval '4 hours')*1000),
     'orders',jsonb_path_query_array(h.state,'$.orders[*] ? (exists(@.paid))'),
     'audit','[]'::jsonb,'visits','{}'::jsonb,'misses','[]'::jsonb
   ) ORDER BY h.cutoff) FROM hd_studio.test_run h WHERE NOT h.singleton),'[]'::jsonb))
   ELSE r.state-'history' END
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
  PERFORM 1 FROM hd_studio.test_run WHERE drop_id=target AND revision=v AND singleton FOR UPDATE;
  IF NOT FOUND OR changes ? 'history' THEN RETURN false; END IF;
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
