-- Staging only after 006, in one transaction. Replace in place to retain grants.
SET LOCAL lock_timeout='3s';

CREATE OR REPLACE FUNCTION hd_studio.next_test(previous_id uuid, previous_rev integer,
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
  -- Occasion may change, but remains part of the full approval digest.
  IF original IS NULL OR proposed IS NULL OR coalesce(proposed->>'video','')=''
    OR (proposed-'date'-'cutoff'-'opens'-'occasion') IS DISTINCT FROM (original-'date'-'cutoff'-'opens'-'occasion')
    OR NOT (coalesce(proposed->>'opens','') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$')
    OR ((proposed->>'opens')::timestamp AT TIME ZONE 'America/Chicago')<prior.cutoff+interval '4 hours'
    OR ((proposed->>'opens')::timestamp AT TIME ZONE 'America/Chicago')>=approved_cutoff
    THEN RAISE EXCEPTION 'Different contract or invalid window'; END IF;
  UPDATE hd_studio.test_run SET singleton=false WHERE drop_id=previous_id;
  PERFORM hd_studio.activate_test(scope_id,target,v,approved_digest,approved_cutoff,restaurant_actor,founder_actor);
END $$;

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
  -- A matching paid row must not conceal a second, redeemable copy.
  -- Check the whole proposed snapshot before either kind of write.
  IF jsonb_typeof(changes->'orders') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF EXISTS(SELECT FROM jsonb_array_elements(changes->'orders') n
      WHERE jsonb_typeof(n->'id') IS DISTINCT FROM 'string' OR btrim(n->>'id')='')
    OR EXISTS(SELECT FROM jsonb_array_elements(changes->'orders') n
      GROUP BY lower(btrim(n->>'id')) HAVING count(*)>1)
    OR EXISTS(SELECT FROM jsonb_array_elements(snap.state->'history') h,
        jsonb_array_elements(h->'orders') o, jsonb_array_elements(changes->'orders') n
      WHERE lower(btrim(n->>'id'))=lower(btrim(o->>'id')) OR n->>'code'=o->>'code')
  THEN RETURN false; END IF;
  -- Compare proposed rows so even the first handover cannot introduce
  -- another usable copy of the same QR or pickup code under a fresh ID.
  IF EXISTS(SELECT FROM jsonb_array_elements(changes->'orders') o,
      jsonb_array_elements(changes->'orders') n
    WHERE o ? 'used' AND o<>n AND
      (o->>'code'=n->>'code' OR o->>'pickupCode'=n->>'pickupCode'))
  THEN RETURN false; END IF;
  -- A pickup/maintenance write cannot introduce a new hold or payment,
  -- even if a caller passes false in place of the purchase flag.
  IF purchase IS FALSE AND EXISTS(
    SELECT FROM jsonb_array_elements(changes->'orders') n
    WHERE NOT EXISTS(SELECT FROM jsonb_array_elements(snap.state->'orders') o
      WHERE (o-'used')=(n-'used'))
  ) THEN RETURN false; END IF;
  -- Preserve every paid order, including any existing pickup time.
  IF EXISTS(SELECT FROM jsonb_array_elements(snap.state->'orders') o WHERE (o ? 'paid' OR o ? 'used')
    AND NOT EXISTS(SELECT FROM jsonb_array_elements(changes->'orders') n
      WHERE o=n OR (NOT o ? 'used' AND o=(n-'used'))))
  THEN RETURN false; END IF;
  UPDATE hd_studio.test_run SET state=changes,generation=generation+1
    WHERE drop_id=target AND revision=v AND generation=expected
      AND (purchase IS FALSE OR (sales_enabled AND clock_timestamp()<cutoff));
  RETURN FOUND;
END $$;
