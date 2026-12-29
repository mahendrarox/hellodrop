-- Disposable, private TEST sessions only. No changes to existing approvals or runs.
SET LOCAL lock_timeout='3s';
-- Same operator and two decisions as open_offer, but a separate entry point.
-- A card run cannot be made by upgrading an existing simulation.
CREATE FUNCTION hd_studio.open_card(previous_id uuid,target uuid,v integer,restaurant_actor uuid,
  restaurant_digest text,founder_actor uuid,founder_digest text,approved_cutoff timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  PERFORM hd_studio.open_offer(previous_id,target,v,restaurant_actor,restaurant_digest,
    founder_actor,founder_digest,approved_cutoff);
  UPDATE hd_studio.test_run SET state='{"mode":"test"}'::jsonb
    WHERE drop_id=target AND revision=v AND flexible AND generation=0 AND state='{}'::jsonb AND singleton;
  IF NOT FOUND THEN RAISE EXCEPTION 'Fresh test offer required'; END IF;
END $$;
REVOKE ALL ON FUNCTION hd_studio.open_card(uuid,uuid,integer,uuid,text,uuid,text,timestamptz)
 FROM PUBLIC,anon,authenticated,service_role,hd_studio_app,hd_run_app;

-- Application code verifies provider evidence. Database writes must preserve
-- every prior paid order and pickup and keep pending refunds unredeemable.
CREATE FUNCTION hd_studio.card_transition(prev jsonb,n jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE a jsonb:=prev->'stripe'; b jsonb:=n->'stripe';
BEGIN
  IF (prev - ARRAY['code','paid','used','refund','stripe']) IS DISTINCT FROM
     (n - ARRAY['code','paid','used','refund','stripe']) OR
     (a ? 'session' AND a->'session' IS DISTINCT FROM b->'session') THEN RETURN false; END IF;
  IF prev ? 'used' OR prev ? 'refund' THEN RETURN prev=n; END IF;
  IF NOT prev ? 'paid' THEN
    IF n ? 'used' OR n ? 'refund' THEN RETURN false; END IF;
    IF NOT n ? 'paid' THEN RETURN NOT n ? 'code' AND (b-ARRAY['session','checked'])='{}'; END IF;
    RETURN a ? 'session' AND b ?& ARRAY['event','intent'] AND
      ((n ? 'code' AND NOT b ? 'refundDue') OR
        (NOT n ? 'code' AND b @> '{"refundDue":true}' AND b ? 'refundRequestedAt'));
  END IF;
  IF prev->'paid' IS DISTINCT FROM n->'paid' OR prev->'code' IS DISTINCT FROM n->'code'
    OR a->'event' IS DISTINCT FROM b->'event' OR a->'intent' IS DISTINCT FROM b->'intent' THEN RETURN false; END IF;
  IF n ? 'used' THEN RETURN NOT a ? 'refundDue' AND prev ? 'code' AND prev=n-'used'; END IF;
  IF NOT a ? 'refundDue' THEN
    RETURN b=a OR (b @> '{"refundDue":true}' AND b ? 'refundRequestedAt'
      AND b-ARRAY['refundDue','refundRequestedAt']=a AND NOT n ? 'refund');
  END IF;
  IF a @> '{"failed":true}' THEN
    RETURN a=b OR ((a ? 'refundId') AND b @> '{"refundDue":true,"failed":false}'
      AND NOT b ? 'refundId' AND NOT n ? 'refund' AND b ? 'refundRequestedAt'
      AND (b->>'attempt')::integer=coalesce((a->>'attempt')::integer,0)+1
      AND (b->>'attempt')::integer<=3
      AND b->'failedRefunds'=coalesce(a->'failedRefunds','[]')||jsonb_build_array(a->'refundId'));
  END IF;
  IF a-'checked'-'refundId'-'refundDue'-'failed' IS DISTINCT FROM b-'checked'-'refundId'-'refundDue'-'failed'
    OR (a ? 'refundId' AND b->'refundId' IS DISTINCT FROM a->'refundId') THEN RETURN false; END IF;
  IF n ? 'refund' THEN RETURN b ? 'refundId' AND b @> '{"refundDue":false}' AND NOT b @> '{"failed":true}'; END IF;
  RETURN b @> '{"refundDue":true}' AND (NOT b @> '{"failed":true}' OR b ? 'refundId');
END $$;
REVOKE ALL ON FUNCTION hd_studio.card_transition(jsonb,jsonb)
 FROM PUBLIC,anon,authenticated,service_role,hd_studio_app,hd_run_app;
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
  IF (changes->'mode') IS DISTINCT FROM (snap.state->'mode') THEN RETURN false; END IF;
  IF snap.state ? 'mode' THEN
    IF NOT snap.state @> '{"mode":"test","flexible":true}' OR purchase IS NOT FALSE OR
      (changes-ARRAY['mode','orders','audit','misses','lastCustomerSweep','cancelled'])<>'{}'
      OR jsonb_typeof(changes->'audit') IS DISTINCT FROM 'array'
      OR (snap.state ? 'cancelled' AND snap.state->'cancelled' IS DISTINCT FROM changes->'cancelled')
      OR EXISTS(SELECT FROM jsonb_array_elements(snap.state->'audit') WITH ORDINALITY s(item,pos)
        WHERE changes->'audit'->(pos::integer-1) IS DISTINCT FROM item)
      OR jsonb_array_length(changes->'orders')>200 THEN RETURN false; END IF;
    IF EXISTS(SELECT FROM jsonb_array_elements(changes->'orders') n
      WHERE jsonb_typeof(n->'stripe') IS DISTINCT FROM 'object'
        OR NOT n ?& ARRAY['buyer','phone','expires','units','pickupCode']
        OR (n ? 'refund' AND NOT (n->'stripe' @> '{"refundDue":false}' AND n->'stripe' ? 'refundId'))
        OR (n ? 'used' AND (NOT n ? 'code' OR n->'stripe' ? 'refundDue' OR n ? 'refund'))
        OR (n ? 'paid' AND NOT n ? 'code' AND NOT n->'stripe' ? 'refundDue')
        OR ((n->>'units')::integer BETWEEN 1 AND (snap.terms->>'limit')::integer) IS NOT TRUE)
      OR EXISTS(SELECT FROM jsonb_array_elements(changes->'orders') a,
               jsonb_array_elements(changes->'orders') b
        WHERE a->>'id'<>b->>'id' AND (a->>'code'=b->>'code' OR a->>'pickupCode'=b->>'pickupCode'
          OR a->'stripe'->>'intent'=b->'stripe'->>'intent' OR a->'stripe'->>'session'=b->'stripe'->>'session'))
      OR EXISTS(SELECT FROM jsonb_array_elements(snap.state->'orders') o
        LEFT JOIN jsonb_array_elements(changes->'orders') n ON n->>'id'=o->>'id'
        WHERE CASE WHEN n IS NULL THEN o ? 'paid' OR o ? 'used' OR NOT o->'stripe' ? 'session'
          ELSE hd_studio.card_transition(o,n) IS NOT TRUE END)
      THEN RETURN false; END IF;
    -- Only a new hold requires an open, current offer. Existing sessions can
    -- still be resolved after cutoff or after an edit pauses new sales.
    IF EXISTS(SELECT FROM jsonb_array_elements(changes->'orders') n
      WHERE NOT EXISTS(SELECT FROM jsonb_array_elements(snap.state->'orders') o WHERE o->>'id'=n->>'id')
        AND (NOT snap.is_current OR changes ? 'cancelled' OR n ?| ARRAY['paid','used','refund','code']
          OR n->'stripe'<>'{}' OR clock_timestamp()<hd_studio.central_wall(snap.terms->>'opens')
          OR clock_timestamp()>=hd_studio.offer_cutoff(snap.terms)))
      OR (SELECT sum((n->>'units')::integer) FROM jsonb_array_elements(changes->'orders') n
          WHERE NOT n ? 'refund')>(snap.terms->>'stock')::integer THEN RETURN false; END IF;
    UPDATE hd_studio.test_run SET state=changes,generation=generation+1
      WHERE drop_id=target AND revision=v AND singleton AND generation=expected;
    RETURN FOUND;
  END IF;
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
