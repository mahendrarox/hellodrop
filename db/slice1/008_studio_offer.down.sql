-- Roll back before activation only. Once in use, keep the new receipt reader.
SET LOCAL lock_timeout='3s';
LOCK TABLE hd_studio.test_run IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS (SELECT FROM hd_studio.test_run WHERE flexible) THEN
   RAISE EXCEPTION 'Retain approved Studio offers and passes';
 END IF;
END $$;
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

DROP FUNCTION hd_studio.open_offer(uuid,uuid,integer,uuid,text,uuid,text,timestamptz);
DROP FUNCTION hd_studio.save_checked_offer(uuid,uuid,integer,jsonb);
DROP TABLE hd_studio.offer_check;
DROP FUNCTION hd_studio.offer_cutoff(jsonb);
DROP FUNCTION hd_studio.central_wall(text);
ALTER TABLE hd_studio.test_run DROP COLUMN flexible;
