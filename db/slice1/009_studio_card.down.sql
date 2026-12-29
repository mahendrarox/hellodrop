SET LOCAL lock_timeout='3s';
LOCK TABLE hd_studio.test_run IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM hd_studio.test_run WHERE state ? 'mode') THEN
   RAISE EXCEPTION 'Preserve all test card records';
 END IF;
END $$;
DROP FUNCTION hd_studio.open_card(uuid,uuid,integer,uuid,text,uuid,text,timestamptz);
DROP FUNCTION hd_studio.card_transition(jsonb,jsonb);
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
