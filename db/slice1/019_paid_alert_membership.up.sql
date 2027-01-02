-- REVIEW CANDIDATE ONLY. Private synthetic staging, never install without separate founder approval.
-- Server derives buyer_hash from authenticated device cookie; never accept these arguments from an HTTP request.
SET LOCAL lock_timeout='3s';
CREATE FUNCTION hd_studio.paid_alert_member(target uuid,v integer,order_id uuid,buyer_hash text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH matched AS (
   SELECT o AS item
   FROM hd_studio.test_run r JOIN hd_studio.drop_draft d ON d.id=r.drop_id
   CROSS JOIN LATERAL jsonb_array_elements(
     CASE WHEN jsonb_typeof(r.state->'orders')='array' THEN r.state->'orders' ELSE '[]'::jsonb END
   ) o
   WHERE r.drop_id=target AND r.revision=v
   AND d.restaurant_id='00000000-0000-4000-8000-000000000441'
   AND buyer_hash~'^[0-9a-f]{64}$' AND NOT r.state ? 'cancelled'
   AND o->>'id'=order_id::text
 )
 SELECT (SELECT count(*) FROM matched)=1 AND EXISTS(
   SELECT FROM matched x JOIN hd_studio.alert_member m ON m.phone=x.item->>'phone'
   WHERE x.item->>'buyer'=buyer_hash
   AND jsonb_typeof(x.item->'paid')='number' AND x.item->'paid'>'0'::jsonb
   AND coalesce(x.item->>'code','')<>''
   AND NOT x.item ? 'refund' AND NOT x.item ? 'customerRefund'
   AND NOT x.item @> '{"stripe":{"refundDue":true}}'
   AND m.stopped_at IS NULL
 )
$$;
REVOKE ALL ON FUNCTION hd_studio.paid_alert_member(uuid,integer,uuid,text)
 FROM PUBLIC,anon,authenticated,service_role,hd_studio_app;
GRANT EXECUTE ON FUNCTION hd_studio.paid_alert_member(uuid,integer,uuid,text) TO hd_run_app;
