SET LOCAL lock_timeout='3s';
LOCK TABLE hd_studio.test_run,hd_studio.review_offer IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM hd_studio.review_offer) OR EXISTS(SELECT FROM hd_studio.test_run WHERE catalog)
 THEN RAISE EXCEPTION 'Preserve decisions and orders'; END IF;
END $$;
DROP TRIGGER lock_published_draft ON hd_studio.drop_draft;
DROP FUNCTION hd_studio.lock_published_draft();
DROP FUNCTION hd_studio.publication_list(),hd_studio.review_media(uuid,integer,text);
DROP FUNCTION hd_studio.checkout_target(text);
DROP TRIGGER match_catalog_orders ON hd_studio.test_run;
DROP FUNCTION hd_studio.bind_catalog_orders();
DROP TABLE hd_studio.active_pickup;
DROP TABLE hd_studio.catalog_identity;
DROP FUNCTION hd_studio.market_versions(),hd_studio.stop_sales(uuid,integer),hd_studio.publish_review(uuid,integer,uuid),
 hd_studio.accept_review(uuid,integer,uuid),hd_studio.review_queue(),hd_studio.request_review(uuid,integer),
 hd_studio.review_terms(uuid,integer);
DROP TABLE hd_studio.review_offer;
DROP INDEX hd_studio.test_run_one_current;
ALTER TABLE hd_studio.test_run DROP COLUMN catalog;
CREATE UNIQUE INDEX test_run_one_current ON hd_studio.test_run(singleton) WHERE singleton;

-- Preserve operator-only privileges with CREATE OR REPLACE. Restore the original
-- 005, 007 and 008 bodies on rollback. A legacy switch must never lock or change
-- a published catalog offer, even when the old pinned run has just retired.
CREATE OR REPLACE FUNCTION hd_studio.activate_test(scope_id uuid,target uuid,v integer,approved_digest text,
  approved_cutoff timestamptz,restaurant_actor uuid,founder_actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE prior hd_studio.test_run%ROWTYPE; proposed jsonb;
BEGIN
  SELECT t.terms INTO proposed FROM hd_studio.drop_draft d
    JOIN hd_studio.drop_version t ON t.drop_id=d.id AND t.revision=d.revision
    WHERE d.id=target AND d.revision=v AND v>0
    AND d.restaurant_id=scope_id AND scope_id='00000000-0000-4000-8000-000000000441'
    AND restaurant_actor<>founder_actor
    AND t.terms @> '{"restaurant":"Saffron Table","city":"Prosper","name":"Biryani Test Tray",
      "price":"32","mode":"included","limit":"2","stock":"20","address":"123 Sample Way",
      "start":"18:00","end":"20:00","contains":["Milk"]}'::jsonb
    AND t.terms->>'cutoff'=(t.terms->>'date')||'T16:00'
    AND t.terms->>'contents' ILIKE '%raita%'
    AND EXISTS(SELECT FROM hd_studio.media WHERE id::text=t.terms->>'poster' AND mime LIKE 'image/%')
    AND (t.terms->>'video'='' OR EXISTS(SELECT FROM hd_studio.media WHERE id::text=t.terms->>'video' AND mime='video/mp4'))
    AND encode(sha256(convert_to(t.terms::text,'UTF8')),'hex')=approved_digest
    AND ((t.terms->>'cutoff')::timestamp AT TIME ZONE 'America/Chicago')=approved_cutoff
    AND clock_timestamp()<approved_cutoff FOR UPDATE OF d;
  IF NOT FOUND OR clock_timestamp()>=approved_cutoff
     OR EXISTS(SELECT FROM hd_studio.restaurant_confirmation WHERE drop_id=target AND revision=v)
    THEN RAISE EXCEPTION 'Approval mismatch'; END IF;
  -- Same lock order as save_test. A switch moves the approval only. Orders,
  -- pickup codes, inventory, audit, abuse counters and the pause flag stay put.
  SELECT * INTO prior FROM hd_studio.test_run WHERE singleton FOR UPDATE;
  IF FOUND THEN
    IF prior.drop_id<>target OR v<=prior.revision OR prior.cutoff<>approved_cutoff
      OR coalesce(proposed->>'video','')=''
      OR NOT EXISTS (SELECT FROM hd_studio.test_snapshot(target,prior.revision) s
        WHERE (s.terms-'poster'-'video')=(proposed-'poster'-'video')
          AND s.terms->>'video' IS DISTINCT FROM proposed->>'video')
      OR EXISTS (SELECT FROM jsonb_array_elements(prior.state->'orders') o
        WHERE NOT (o ? 'paid') AND (o->>'expires')::bigint>extract(epoch FROM clock_timestamp())*1000)
    THEN RAISE EXCEPTION 'Approval mismatch or pending hold'; END IF;
    INSERT INTO hd_studio.test_run_history(drop_id,revision,terms_digest,cutoff,founder,approved_at,generation)
      VALUES(prior.drop_id,prior.revision,prior.terms_digest,prior.cutoff,prior.founder,prior.approved_at,prior.generation);
  END IF;
  IF clock_timestamp()>=approved_cutoff THEN RAISE EXCEPTION 'Approval mismatch'; END IF;
  PERFORM hd_studio.confirm_draft(scope_id,target,v,restaurant_actor);
  IF prior.drop_id IS NULL THEN
    INSERT INTO hd_studio.test_run(drop_id,revision,terms_digest,cutoff,founder,approved_at)
      VALUES(target,v,approved_digest,approved_cutoff,founder_actor,clock_timestamp());
  ELSE
    UPDATE hd_studio.test_run
      SET revision=v,terms_digest=approved_digest,founder=founder_actor,
          approved_at=clock_timestamp(),generation=generation+1
      WHERE singleton;
  END IF;
END $$;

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

CREATE OR REPLACE FUNCTION hd_studio.open_offer(previous_id uuid, target uuid, v integer,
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
