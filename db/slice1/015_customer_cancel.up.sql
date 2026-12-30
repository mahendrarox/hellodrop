-- Private synthetic staging only. Candidate migration; no hosted installation.
SET LOCAL lock_timeout='3s';
CREATE FUNCTION hd_studio.cancel_test_order(target uuid,v integer,expected integer,order_id text,buyer_hash text,
  requested_at bigint,refund_total integer,refund_tax integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE active hd_studio.test_run%ROWTYPE; snap record; o jsonb; pos integer; matches integer;
  base integer; rate integer; tax_cents integer; total_cents integer; stamp bigint; updated jsonb;
BEGIN
  -- Same lock ordering as save_test; never accept arbitrary replacement state.
  IF order_id IS NULL OR order_id !~ '^[a-f0-9-]{36}$' OR buyer_hash IS NULL OR buyer_hash !~ '^[a-f0-9]{64}$'
    OR requested_at IS NULL OR refund_total IS NULL OR refund_tax IS NULL THEN RETURN false; END IF;
  PERFORM 1 FROM hd_studio.drop_draft WHERE id=target FOR UPDATE;
  SELECT * INTO active FROM hd_studio.test_run WHERE drop_id=target AND revision=v AND singleton FOR UPDATE;
  IF NOT FOUND OR active.generation IS DISTINCT FROM expected OR NOT active.flexible
    OR active.state ?| ARRAY['mode','cancelled'] THEN RETURN false; END IF;
  SELECT * INTO snap FROM hd_studio.test_snapshot(target,v);
  IF NOT FOUND OR snap.state->'flexible' IS DISTINCT FROM 'true'::jsonb THEN RETURN false; END IF;
  stamp:=floor(extract(epoch FROM clock_timestamp())*1000);
  IF clock_timestamp()>=hd_studio.offer_cutoff(snap.terms) OR clock_timestamp()>=active.cutoff
    OR requested_at>stamp OR requested_at<floor(extract(epoch FROM hd_studio.central_wall(snap.terms->>'opens'))*1000)
    OR requested_at>=floor(extract(epoch FROM hd_studio.offer_cutoff(snap.terms))*1000) THEN RETURN false; END IF;
  SELECT count(*) INTO matches FROM jsonb_array_elements(active.state->'orders') n WHERE n->>'id'=order_id;
  IF matches<>1 THEN RETURN false; END IF;
  SELECT item,(ordinality-1)::integer INTO o,pos FROM jsonb_array_elements(active.state->'orders') WITH ORDINALITY n(item,ordinality)
    WHERE item->>'id'=order_id AND item->>'buyer'=buyer_hash;
  IF NOT FOUND OR o ?| ARRAY['used','refund','stripe','customerRefund'] OR NOT o ?& ARRAY['paid','code','phone','units']
    OR coalesce(o->>'phone','') !~ '^\+1(202|214)55501[0-9]{2}$' OR coalesce(o->>'code','')=''
    OR (o->>'paid')::bigint>requested_at OR (o->>'paid')::bigint<floor(extract(epoch FROM hd_studio.central_wall(snap.terms->>'opens'))*1000)
    OR ((o->>'units')::integer BETWEEN 1 AND (snap.terms->>'limit')::integer) IS NOT TRUE THEN RETURN false; END IF;
  -- The current revision is locked above. A replay is handled by the application
  -- before writing. Only original, completed customer refunds use the allowance.
  IF (SELECT count(DISTINCT n->>'id') FROM jsonb_array_elements(active.state->'orders') n
      WHERE n->>'phone'=o->>'phone' AND n ? 'paid' AND NOT n ? 'stripe'
        AND n->'refund'=n->'customerRefund'->'at')>=2 THEN RETURN false; END IF;
  -- Integer cents, original immutable approved terms, same positive half-up rounding as quote().
  base:=(snap.terms->>'price')::integer*100*(o->>'units')::integer;
  rate:=((snap.terms->>'tax')::numeric*100)::integer;
  IF snap.terms->>'mode'='added' THEN
    tax_cents:=round(base::numeric*rate/10000); total_cents:=base+tax_cents;
  ELSIF snap.terms->>'mode'='included' THEN
    tax_cents:=round(base::numeric*rate/(10000+rate)); total_cents:=base;
  ELSE RETURN false; END IF;
  IF refund_total IS DISTINCT FROM total_cents OR refund_tax IS DISTINCT FROM tax_cents THEN RETURN false; END IF;
  o:=o||jsonb_build_object('refund',requested_at,'customerRefund',jsonb_build_object('at',requested_at,'total',total_cents,'tax',tax_cents));
  updated:=jsonb_set(active.state,ARRAY['orders',pos::text],o,false);
  updated:=jsonb_set(updated,'{audit}',coalesce(updated->'audit','[]'::jsonb)||jsonb_build_array(
    jsonb_build_object('at',requested_at,'role','customer','action','customer-cancel','version',target::text||':'||v::text,
      'quantity',(snap.terms->>'stock')::integer,'order',order_id)));
  -- Check again directly at mutation, so waiting for a lock cannot extend claims.
  UPDATE hd_studio.test_run SET state=updated,generation=generation+1
    WHERE drop_id=target AND revision=v AND singleton AND generation=expected
      AND clock_timestamp()<hd_studio.offer_cutoff(snap.terms) AND clock_timestamp()<cutoff;
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION hd_studio.cancel_test_order(uuid,integer,integer,text,text,bigint,integer,integer)
 FROM PUBLIC,anon,authenticated,service_role,hd_studio_app,hd_run_app;
GRANT EXECUTE ON FUNCTION hd_studio.cancel_test_order(uuid,integer,integer,text,text,bigint,integer,integer) TO hd_run_app;
