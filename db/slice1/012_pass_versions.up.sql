-- Private staging only, after 011. Do not publish an archived or legacy run.
-- Return only revision identities. Buyer is the server-derived device HMAC.
SET LOCAL lock_timeout='3s';
CREATE FUNCTION hd_studio.pass_versions(buyer_hash text)
RETURNS TABLE(id uuid,version integer,card boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT r.drop_id,r.revision,coalesce(r.state->>'mode'='test',false)
 FROM hd_studio.test_run r JOIN hd_studio.drop_draft d ON d.id=r.drop_id
 WHERE d.restaurant_id='00000000-0000-4000-8000-000000000441'
 AND buyer_hash~'^[0-9a-f]{64}$' AND NOT r.state ? 'cancelled'
 AND EXISTS(SELECT FROM jsonb_array_elements(r.state->'orders') o
   WHERE o->>'buyer'=buyer_hash AND o ? 'paid' AND o ? 'code'
   AND NOT o ? 'refund' AND NOT o @> '{"stripe":{"refundDue":true}}')
 ORDER BY r.approved_at DESC,r.drop_id
$$;
REVOKE ALL ON FUNCTION hd_studio.pass_versions(text) FROM PUBLIC,anon,authenticated,service_role,hd_studio_app;
GRANT EXECUTE ON FUNCTION hd_studio.pass_versions(text) TO hd_run_app;
