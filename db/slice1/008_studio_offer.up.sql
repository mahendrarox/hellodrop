-- Protected staging, one operator-managed restaurant workspace. No activation on install.
-- Run inside a transaction following 007. Neither app login holds decision rights.
SET LOCAL lock_timeout='3s';
ALTER TABLE hd_studio.test_run ADD COLUMN flexible boolean NOT NULL DEFAULT false;

-- A check is not approval. Only the trusted Studio backend, using the
-- same validator as the reader, can register a fully checked revision.
-- Raw draft saves and all pre-008 drafts have no such record.
CREATE TABLE hd_studio.offer_check(
  drop_id uuid NOT NULL, revision integer NOT NULL, digest text NOT NULL,
  PRIMARY KEY(drop_id,revision),
  FOREIGN KEY(drop_id,revision) REFERENCES hd_studio.drop_version
);
ALTER TABLE hd_studio.offer_check ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hd_studio.offer_check FROM PUBLIC,anon,authenticated,service_role,hd_run_app,hd_studio_app;

CREATE FUNCTION hd_studio.save_checked_offer(workspace uuid,target uuid,expected integer,checked jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v integer;
BEGIN
  IF workspace IS DISTINCT FROM '00000000-0000-4000-8000-000000000441'::uuid
    THEN RAISE EXCEPTION 'Wrong workspace'; END IF;
  v:=hd_studio.save_draft(workspace,target,expected,checked);
  INSERT INTO hd_studio.offer_check(drop_id,revision,digest)
    SELECT t.drop_id,t.revision,encode(sha256(convert_to(t.terms::text,'UTF8')),'hex')
    FROM hd_studio.drop_version t WHERE t.drop_id=target AND t.revision=v AND t.terms=checked;
  IF NOT FOUND THEN RAISE EXCEPTION 'Checked terms differ'; END IF;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION hd_studio.save_checked_offer(uuid,uuid,integer,jsonb)
 FROM PUBLIC,anon,authenticated,service_role,hd_run_app;
GRANT EXECUTE ON FUNCTION hd_studio.save_checked_offer(uuid,uuid,integer,jsonb) TO hd_studio_app;

CREATE FUNCTION hd_studio.central_wall(w text) RETURNS timestamptz
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path=pg_catalog AS $$
DECLARE t timestamptz;
BEGIN
  IF w !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$' THEN RAISE EXCEPTION 'Invalid wall time'; END IF;
  t:=w::timestamp AT TIME ZONE 'America/Chicago';
  IF to_char(t AT TIME ZONE 'America/Chicago','YYYY-MM-DD"T"HH24:MI')<>w
    OR (t-interval '1 hour') AT TIME ZONE 'America/Chicago'=w::timestamp
    OR (t+interval '1 hour') AT TIME ZONE 'America/Chicago'=w::timestamp
    THEN RAISE EXCEPTION 'Invalid wall time'; END IF;
  RETURN t;
END $$;

CREATE FUNCTION hd_studio.offer_cutoff(d jsonb) RETURNS timestamptz
LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog AS $$
  SELECT coalesce(hd_studio.central_wall(nullif(d->>'cutoff','')),
    hd_studio.central_wall((d->>'date')||'T'||(d->>'start'))-
      make_interval(mins=>(d->>'prep')::integer+15));
$$;

-- The operator supplies independently recorded approval digests, never a
-- latest-version lookup. The previous ID prevents two concurrent swaps.
CREATE FUNCTION hd_studio.open_offer(previous_id uuid, target uuid, v integer,
  restaurant_actor uuid, restaurant_digest text, founder_actor uuid, founder_digest text,
  approved_cutoff timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE prior hd_studio.test_run%ROWTYPE; d jsonb; previous_terms jsonb;
  starts timestamptz; ends timestamptz; opens timestamptz;
  workspace constant uuid:='00000000-0000-4000-8000-000000000441';
BEGIN
  IF target IS NULL OR target=previous_id OR restaurant_actor IS NULL OR founder_actor IS NULL
     OR restaurant_actor=founder_actor OR approved_cutoff IS NULL OR restaurant_digest IS NULL
     OR restaurant_digest IS DISTINCT FROM founder_digest THEN RAISE EXCEPTION 'Approval mismatch'; END IF;
  PERFORM 1 FROM hd_studio.drop_draft WHERE id IN (target,previous_id) ORDER BY id FOR UPDATE;
  SELECT t.terms INTO d FROM hd_studio.drop_draft a JOIN hd_studio.drop_version t
    ON a.id=t.drop_id AND a.revision=t.revision
    WHERE a.id=target AND a.restaurant_id=workspace AND a.revision=v
      AND encode(sha256(convert_to(t.terms::text,'UTF8')),'hex')=founder_digest;
  IF NOT FOUND OR EXISTS(SELECT FROM hd_studio.restaurant_confirmation WHERE drop_id=target AND revision=v)
    THEN RAISE EXCEPTION 'Approval mismatch'; END IF;
  IF NOT EXISTS(SELECT FROM hd_studio.offer_check c
     WHERE c.drop_id=target AND c.revision=v AND c.digest=founder_digest)
     THEN RAISE EXCEPTION 'Invalid offer. Re-save in Studio before approval'; END IF;
  starts:=hd_studio.central_wall((d->>'date')||'T'||(d->>'start'));
  ends:=hd_studio.central_wall((d->>'date')||'T'||(d->>'end'));
  opens:=hd_studio.central_wall(d->>'opens');
  IF (starts<ends AND opens<approved_cutoff AND hd_studio.offer_cutoff(d)=approved_cutoff
    AND approved_cutoff<=starts-make_interval(mins=>(d->>'prep')::integer+15)
    AND (d->>'prep')::integer BETWEEN 0 AND 1440
    AND (d->>'price')::integer BETWEEN 5 AND 200 AND (d->>'stock')::integer BETWEEN 5 AND 200
    AND (d->>'limit')::integer BETWEEN 1 AND 4 AND (d->>'mode') IN ('added','included')
    AND (d->>'tax') ~ '^(0|[1-9][0-9]{0,2})([.][0-9]{1,2})?$' AND (d->>'tax')::numeric BETWEEN 0 AND 100 AND jsonb_array_length(d->'contains')>0
    AND NOT EXISTS (SELECT FROM unnest(ARRAY['name','restaurant','contents','address','city']) k
      WHERE coalesce(btrim(d->>k),'')='')
    AND EXISTS(SELECT FROM hd_studio.media WHERE id::text=d->>'poster' AND mime LIKE 'image/%')
    AND (d->>'video'='' OR EXISTS(SELECT FROM hd_studio.media WHERE id::text=d->>'video' AND mime='video/mp4'))
    ) IS NOT TRUE THEN RAISE EXCEPTION 'Invalid offer'; END IF;
  SELECT * INTO prior FROM hd_studio.test_run WHERE singleton FOR UPDATE;
  IF prior.drop_id IS DISTINCT FROM previous_id THEN RAISE EXCEPTION 'Wrong previous run'; END IF;
  IF previous_id IS NOT NULL THEN
    SELECT terms INTO STRICT previous_terms FROM hd_studio.drop_version
      WHERE drop_id=previous_id AND revision=prior.revision;
    IF clock_timestamp()<hd_studio.central_wall((previous_terms->>'date')||'T'||(previous_terms->>'end'))
      OR opens<hd_studio.central_wall((previous_terms->>'date')||'T'||(previous_terms->>'end'))
      OR EXISTS(SELECT FROM jsonb_array_elements(prior.state->'orders') o
        WHERE (NOT o ? 'paid' AND ((o->>'expires')::bigint>extract(epoch FROM clock_timestamp())*1000 OR o ? 'stripe'))
          OR o->'stripe'->>'refundDue'='true')
      THEN RAISE EXCEPTION 'Previous run still active'; END IF;
    UPDATE hd_studio.test_run SET singleton=false WHERE drop_id=previous_id;
  END IF;
  IF clock_timestamp()>=approved_cutoff THEN RAISE EXCEPTION 'Cutoff passed'; END IF;
  PERFORM hd_studio.confirm_draft(workspace,target,v,restaurant_actor);
  INSERT INTO hd_studio.test_run(drop_id,revision,terms_digest,cutoff,founder,approved_at,flexible)
    VALUES(target,v,founder_digest,approved_cutoff,founder_actor,clock_timestamp(),true);
END $$;
REVOKE ALL ON FUNCTION hd_studio.open_offer(uuid,uuid,integer,uuid,text,uuid,text,timestamptz),
  hd_studio.central_wall(text),hd_studio.offer_cutoff(jsonb)
  FROM PUBLIC,anon,authenticated,service_role,hd_studio_app,hd_run_app;
CREATE OR REPLACE FUNCTION hd_studio.test_snapshot(target uuid,v integer)
RETURNS TABLE(terms jsonb,approved_at timestamptz,is_current boolean,generation integer,state jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT t.terms,r.approved_at,d.revision=r.revision AND r.singleton AND r.sales_enabled,r.generation,
 CASE WHEN r.singleton THEN (r.state-'history') || jsonb_build_object('history',
   coalesce((SELECT jsonb_agg(jsonb_build_object(
     'version',h.drop_id::text||':'||h.revision::text,
     -- No casts from untrusted historical terms in the live query.
     'archivedTerms',t0.terms,'opened',floor(extract(epoch FROM h.approved_at)*1000),
     'orders',jsonb_path_query_array(h.state,'$.orders[*] ? (exists(@.paid))'),
     'audit','[]'::jsonb,'visits','{}'::jsonb,'misses','[]'::jsonb
   ) ORDER BY h.cutoff) FROM hd_studio.test_run h JOIN hd_studio.drop_version t0 ON t0.drop_id=h.drop_id AND t0.revision=h.revision WHERE NOT h.singleton),'[]'::jsonb))
   ELSE r.state-'history' END || jsonb_build_object('flexible',r.flexible)
 FROM hd_studio.test_run r
 JOIN hd_studio.drop_version t USING(drop_id,revision)
 JOIN hd_studio.restaurant_confirmation c USING(drop_id,revision)
 JOIN hd_studio.drop_draft d ON d.id=r.drop_id
 WHERE r.drop_id=target AND r.revision=v AND c.actor<>r.founder AND c.confirmed_at<=r.approved_at
 AND r.terms_digest=encode(sha256(convert_to(t.terms::text,'UTF8')),'hex')
 AND r.approved_at<r.cutoff AND hd_studio.offer_cutoff(t.terms)=r.cutoff
 AND d.restaurant_id='00000000-0000-4000-8000-000000000441';
$$;

