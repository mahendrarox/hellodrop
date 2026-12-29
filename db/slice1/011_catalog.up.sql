-- DRAFT. Staging only, in a transaction after 010. No automatic publication.
SET LOCAL lock_timeout='3s';
-- Keep the old single-run path intact. A catalog publication is always
-- an independently stored, approved, TEST-only card run.
ALTER TABLE hd_studio.test_run ADD COLUMN catalog boolean NOT NULL DEFAULT false,
 ADD CONSTRAINT catalog_test_only CHECK(NOT catalog OR
  (singleton AND flexible AND state @> '{"mode":"test"}'));
DROP INDEX hd_studio.test_run_one_current;
CREATE UNIQUE INDEX test_run_one_current ON hd_studio.test_run(singleton) WHERE singleton AND NOT catalog;

-- Both save_draft (including save_checked_offer) and publish_review lock
-- the same draft row. Check after acquiring it, even for stale editors.
-- Stopping sales never unlocks a published revision.
CREATE FUNCTION hd_studio.lock_published_draft() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF EXISTS (SELECT FROM hd_studio.test_run WHERE drop_id=OLD.id AND catalog) THEN
   RAISE EXCEPTION 'Published Drop is locked. Make a copy.';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION hd_studio.lock_published_draft() FROM PUBLIC,anon,authenticated,service_role,hd_studio_app,hd_run_app;
CREATE TRIGGER lock_published_draft BEFORE UPDATE OF revision ON hd_studio.drop_draft
 FOR EACH ROW EXECUTE FUNCTION hd_studio.lock_published_draft();

CREATE TABLE hd_studio.review_offer(
 drop_id uuid NOT NULL, revision integer NOT NULL, digest text NOT NULL,
 submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(drop_id,revision), FOREIGN KEY(drop_id,revision) REFERENCES hd_studio.offer_check
);
ALTER TABLE hd_studio.review_offer ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hd_studio.review_offer FROM PUBLIC,anon,authenticated,service_role,hd_studio_app,hd_run_app;

-- All transitions use the saved revision, not form values. A new save
-- invalidates review. The authorizing role is selected by the grant.
CREATE FUNCTION hd_studio.review_terms(target uuid,v integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE d jsonb; starts timestamptz; ends timestamptz; opens timestamptz; approved_cutoff timestamptz;
BEGIN
 PERFORM 1 FROM hd_studio.drop_draft WHERE id=target AND revision=v
   AND restaurant_id='00000000-0000-4000-8000-000000000441' FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT FROM hd_studio.archived_drop WHERE drop_id=target)
   OR EXISTS(SELECT FROM hd_studio.test_run WHERE drop_id=target) THEN RAISE EXCEPTION 'Offer unavailable'; END IF;
 SELECT t.terms INTO STRICT d FROM hd_studio.offer_check c JOIN hd_studio.drop_version t USING(drop_id,revision)
   WHERE c.drop_id=target AND c.revision=v AND c.digest=encode(sha256(convert_to(t.terms::text,'UTF8')),'hex');
 approved_cutoff:=hd_studio.offer_cutoff(d);
 IF approved_cutoff IS NULL OR clock_timestamp()>=approved_cutoff THEN RAISE EXCEPTION 'Cutoff passed'; END IF;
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
 RETURN d;
END $$;
CREATE FUNCTION hd_studio.request_review(target uuid,v integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM hd_studio.review_terms(target,v);
 INSERT INTO hd_studio.review_offer(drop_id,revision,digest)
   SELECT drop_id,revision,digest FROM hd_studio.offer_check WHERE drop_id=target AND revision=v
   ON CONFLICT DO NOTHING;
END $$;
-- One private restaurant test sign-in. Only explicitly submitted, current
-- versions are visible. No other draft, order or buyer data is returned.
CREATE FUNCTION hd_studio.review_queue()
RETURNS TABLE(id uuid,version integer,terms jsonb,confirmed boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT s.drop_id,s.revision,t.terms,c.actor IS NOT NULL
 FROM hd_studio.review_offer s JOIN hd_studio.drop_version t USING(drop_id,revision)
 JOIN hd_studio.drop_draft d ON d.id=s.drop_id AND d.revision=s.revision
 LEFT JOIN hd_studio.restaurant_confirmation c ON c.drop_id=s.drop_id AND c.revision=s.revision
 WHERE NOT EXISTS(SELECT FROM hd_studio.archived_drop WHERE drop_id=s.drop_id)
 AND NOT EXISTS(SELECT FROM hd_studio.test_run WHERE drop_id=s.drop_id)
 AND s.digest=encode(sha256(convert_to(t.terms::text,'UTF8')),'hex')
 AND hd_studio.offer_cutoff(t.terms)>statement_timestamp()
 ORDER BY s.submitted_at
$$;
CREATE FUNCTION hd_studio.accept_review(target uuid,v integer,principal uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM hd_studio.review_terms(target,v);
 IF principal IS NULL OR NOT EXISTS(SELECT FROM hd_studio.review_queue() WHERE id=target AND version=v)
   THEN RAISE EXCEPTION 'Review unavailable'; END IF;
 PERFORM hd_studio.confirm_draft('00000000-0000-4000-8000-000000000441',target,v,principal);
END $$;

CREATE FUNCTION hd_studio.publish_review(target uuid,v integer,principal uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE d jsonb; approved timestamptz;
BEGIN
 d:=hd_studio.review_terms(target,v);
 approved:=clock_timestamp();
 INSERT INTO hd_studio.test_run(drop_id,revision,terms_digest,cutoff,founder,approved_at,flexible,state,catalog)
 SELECT s.drop_id,s.revision,s.digest,hd_studio.offer_cutoff(d),principal,approved,true,'{"mode":"test"}',true
 FROM hd_studio.review_offer s JOIN hd_studio.restaurant_confirmation c USING(drop_id,revision)
 WHERE s.drop_id=target AND s.revision=v AND s.digest=encode(sha256(convert_to(d::text,'UTF8')),'hex')
   AND c.actor<>principal AND c.confirmed_at<=approved;
 IF NOT FOUND THEN RAISE EXCEPTION 'Approval required'; END IF;
END $$;
CREATE FUNCTION hd_studio.stop_sales(target uuid,v integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE hd_studio.test_run SET sales_enabled=false,generation=generation+1
 WHERE catalog AND drop_id=target AND revision=v AND sales_enabled;
 RETURN FOUND;
END $$;
CREATE FUNCTION hd_studio.market_versions()
RETURNS TABLE(id uuid,version integer,selling boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT r.drop_id,r.revision,
   s.is_current AND NOT s.state ? 'cancelled' AND
   statement_timestamp()>=hd_studio.central_wall(s.terms->>'opens') AND statement_timestamp()<r.cutoff
 FROM hd_studio.test_run r CROSS JOIN LATERAL hd_studio.test_snapshot(r.drop_id,r.revision) s
 WHERE r.catalog AND NOT EXISTS(SELECT FROM hd_studio.archived_drop a WHERE a.drop_id=r.drop_id)
 ORDER BY r.approved_at DESC,r.drop_id
$$;
REVOKE ALL ON FUNCTION hd_studio.review_terms(uuid,integer),hd_studio.request_review(uuid,integer),
 hd_studio.review_queue(),hd_studio.accept_review(uuid,integer,uuid),hd_studio.publish_review(uuid,integer,uuid),
 hd_studio.stop_sales(uuid,integer),hd_studio.market_versions()
 FROM PUBLIC,anon,authenticated,service_role,hd_run_app,hd_studio_app;
GRANT EXECUTE ON FUNCTION hd_studio.request_review(uuid,integer),hd_studio.publish_review(uuid,integer,uuid),
 hd_studio.stop_sales(uuid,integer) TO hd_studio_app;
GRANT EXECUTE ON FUNCTION hd_studio.review_queue(),hd_studio.accept_review(uuid,integer,uuid),
 hd_studio.market_versions() TO hd_run_app;

-- A shared constraint, not a check against a stale snapshot. Each
-- transaction owns only its Drop's rows. A competing hold must retry
-- with a fresh code before a checkout session is created.
CREATE TABLE hd_studio.catalog_identity(
 order_id uuid PRIMARY KEY,
 drop_id uuid NOT NULL REFERENCES hd_studio.test_run,
 pickup_code text NOT NULL CHECK(pickup_code ~ '^[0-9]{4}$'),
 checkout text UNIQUE,
 intent text UNIQUE,
 refund text UNIQUE,
 qr_fingerprint bytea UNIQUE
);
ALTER TABLE hd_studio.catalog_identity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hd_studio.catalog_identity FROM PUBLIC,anon,authenticated,service_role,hd_studio_app,hd_run_app;
-- The pilot shares one staff workspace. Reserve a number across the whole
-- workspace, including still-valid legacy passes. Release after the end of
-- pickup without mutating the order or forgetting a used pass.
CREATE TABLE hd_studio.active_pickup(
 pickup_code text PRIMARY KEY CHECK(pickup_code ~ '^[0-9]{4}$'),
 order_id uuid NOT NULL UNIQUE,
 drop_id uuid NOT NULL REFERENCES hd_studio.test_run,
 ends_at timestamptz NOT NULL
);
ALTER TABLE hd_studio.active_pickup ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hd_studio.active_pickup FROM PUBLIC,anon,authenticated,service_role,hd_studio_app,hd_run_app;
INSERT INTO hd_studio.active_pickup
 SELECT n->>'pickupCode',(n->>'id')::uuid,r.drop_id,w.ends_at
 FROM hd_studio.test_run r JOIN hd_studio.drop_version v USING(drop_id,revision)
 CROSS JOIN LATERAL (SELECT coalesce(hd_studio.central_wall((v.terms->>'date')||'T'||(v.terms->>'end')),'infinity') ends_at) w
 CROSS JOIN LATERAL jsonb_array_elements(r.state->'orders') n
 WHERE w.ends_at>statement_timestamp() AND n ? 'pickupCode';
CREATE FUNCTION hd_studio.bind_catalog_orders() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE finish timestamptz;
BEGIN
 SELECT hd_studio.central_wall((terms->>'date')||'T'||(terms->>'end')) INTO STRICT finish
   FROM hd_studio.drop_version WHERE drop_id=NEW.drop_id AND revision=NEW.revision;
 -- Remove only releases verified by save_test or the fixed pickup end.
 DELETE FROM hd_studio.active_pickup b
 WHERE b.ends_at<=statement_timestamp() OR (b.drop_id=NEW.drop_id AND
   NOT EXISTS(SELECT FROM jsonb_array_elements(NEW.state->'orders') n
     WHERE (n->>'id')::uuid=b.order_id AND n->>'pickupCode'=b.pickup_code));
 IF coalesce(finish,'infinity')>statement_timestamp() THEN
   INSERT INTO hd_studio.active_pickup
   SELECT n->>'pickupCode',(n->>'id')::uuid,NEW.drop_id,coalesce(finish,'infinity')
   FROM jsonb_array_elements(NEW.state->'orders') n
   WHERE n ? 'pickupCode' AND NOT EXISTS(SELECT FROM hd_studio.active_pickup b
     WHERE b.order_id=(n->>'id')::uuid AND b.drop_id=NEW.drop_id AND b.pickup_code=n->>'pickupCode')
   ORDER BY n->>'pickupCode';
 END IF;
 IF NOT NEW.catalog THEN RETURN NEW; END IF;
 -- A held code can be released only when save_test accepted removal of
 -- the unpaid hold. Retain every paid identity, including used passes.
 DELETE FROM hd_studio.catalog_identity b WHERE b.drop_id=NEW.drop_id
   AND NOT EXISTS(SELECT FROM jsonb_array_elements(NEW.state->'orders') n WHERE (n->>'id')::uuid=b.order_id);
 INSERT INTO hd_studio.catalog_identity AS b
   (order_id,drop_id,pickup_code,checkout,intent,refund,qr_fingerprint)
 SELECT (n->>'id')::uuid,NEW.drop_id,n->>'pickupCode',n->'stripe'->>'session',
   n->'stripe'->>'intent',n->'stripe'->>'refundId',sha256(convert_to(n->>'code','UTF8'))
 FROM jsonb_array_elements(NEW.state->'orders') n ORDER BY n->>'id'
 ON CONFLICT(order_id) DO UPDATE SET checkout=excluded.checkout,intent=excluded.intent,
    refund=excluded.refund,qr_fingerprint=excluded.qr_fingerprint
 WHERE b.drop_id=excluded.drop_id AND b.pickup_code=excluded.pickup_code;
 IF EXISTS(SELECT FROM jsonb_array_elements(NEW.state->'orders') n
   LEFT JOIN hd_studio.catalog_identity b ON b.order_id=(n->>'id')::uuid
   WHERE b.drop_id IS DISTINCT FROM NEW.drop_id OR b.pickup_code IS DISTINCT FROM n->>'pickupCode')
   THEN RAISE EXCEPTION 'Order already assigned'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION hd_studio.bind_catalog_orders()
 FROM PUBLIC,anon,authenticated,service_role,hd_run_app,hd_studio_app;
CREATE TRIGGER match_catalog_orders AFTER INSERT OR UPDATE OF state ON hd_studio.test_run
 FOR EACH ROW EXECUTE FUNCTION hd_studio.bind_catalog_orders();
CREATE FUNCTION hd_studio.checkout_target(session_id text)
RETURNS TABLE(id uuid,version integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT r.drop_id,r.revision FROM hd_studio.catalog_identity c
 JOIN hd_studio.test_run r ON r.drop_id=c.drop_id
 WHERE r.catalog AND c.checkout=session_id
$$;
REVOKE ALL ON FUNCTION hd_studio.checkout_target(text) FROM PUBLIC,anon,authenticated,service_role,hd_studio_app;
GRANT EXECUTE ON FUNCTION hd_studio.checkout_target(text) TO hd_run_app;

-- The restaurant can fetch only the media in its review queue. No raw ID lookup.
CREATE FUNCTION hd_studio.review_media(target uuid,v integer,kind text)
RETURNS TABLE(mime text,bytes bytea) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.mime,m.bytes FROM hd_studio.review_queue() s JOIN hd_studio.media m ON m.id::text=s.terms->>kind
 WHERE s.id=target AND s.version=v AND kind IN ('poster','video')
$$;
REVOKE ALL ON FUNCTION hd_studio.review_media(uuid,integer,text) FROM PUBLIC,anon,authenticated,service_role,hd_studio_app;
GRANT EXECUTE ON FUNCTION hd_studio.review_media(uuid,integer,text) TO hd_run_app;

-- Quantity mirrors liveOrders. A provider hold stays reserved until reconciled.
-- No order contents, contact details or customer identifiers reach Studio.
CREATE FUNCTION hd_studio.publication_list()
RETURNS TABLE(id uuid,version integer,terms jsonb,status text,remaining integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT d.id,v.revision,v.terms,
 CASE WHEN r.drop_id IS NOT NULL THEN
   CASE WHEN NOT r.sales_enabled OR r.state ? 'cancelled' THEN 'Stopped'
   WHEN statement_timestamp()>=r.cutoff THEN 'Closed'
   WHEN hd_studio.central_wall(v.terms->>'opens')>statement_timestamp() THEN 'Scheduled'
   WHEN inventory.left_now<=0 THEN 'All claimed' ELSE 'Open' END
 WHEN s.drop_id IS NULL THEN 'Draft'
 WHEN hd_studio.offer_cutoff(v.terms)<=statement_timestamp() THEN 'Expired'
 WHEN c.actor IS NOT NULL THEN 'Approved' ELSE 'In review' END,
 inventory.left_now
 FROM hd_studio.index d
 LEFT JOIN hd_studio.test_run r ON r.drop_id=d.id AND r.catalog
 JOIN hd_studio.drop_version v ON v.drop_id=d.id AND v.revision=coalesce(r.revision,d.revision)
 LEFT JOIN hd_studio.review_offer s ON s.drop_id=d.id AND s.revision=v.revision
 LEFT JOIN hd_studio.restaurant_confirmation c ON c.drop_id=s.drop_id AND c.revision=s.revision
 LEFT JOIN LATERAL (SELECT CASE WHEN r.catalog THEN (v.terms->>'stock')::integer-coalesce(sum((o->>'units')::integer),0)::integer END left_now
   FROM jsonb_array_elements(r.state->'orders') o WHERE NOT o ? 'refund'
   AND (o ? 'paid' OR o ? 'stripe' OR (o->>'expires')::numeric>extract(epoch FROM statement_timestamp())*1000)) inventory ON true
 WHERE d.restaurant_id='00000000-0000-4000-8000-000000000441'
 AND NOT EXISTS(SELECT FROM hd_studio.test_run other WHERE other.drop_id=d.id AND NOT other.catalog)
 ORDER BY d.created_at DESC,d.id
$$;
REVOKE ALL ON FUNCTION hd_studio.publication_list() FROM PUBLIC,anon,authenticated,service_role,hd_run_app;
GRANT EXECUTE ON FUNCTION hd_studio.publication_list() TO hd_studio_app;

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
  SELECT * INTO prior FROM hd_studio.test_run WHERE singleton AND NOT catalog FOR UPDATE;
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
      WHERE singleton AND NOT catalog;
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
    WHERE singleton AND NOT catalog AND drop_id=previous_id AND revision=previous_rev FOR UPDATE;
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
  UPDATE hd_studio.test_run SET singleton=false WHERE singleton AND NOT catalog AND drop_id=previous_id;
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
  SELECT * INTO prior FROM hd_studio.test_run WHERE singleton AND NOT catalog FOR UPDATE;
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
    UPDATE hd_studio.test_run SET singleton=false WHERE singleton AND NOT catalog AND drop_id=previous_id;
  END IF;
  IF clock_timestamp()>=approved_cutoff THEN RAISE EXCEPTION 'Cutoff passed'; END IF;
  PERFORM hd_studio.confirm_draft(workspace,target,v,restaurant_actor);
  INSERT INTO hd_studio.test_run(drop_id,revision,terms_digest,cutoff,founder,approved_at,flexible)
    VALUES(target,v,founder_digest,approved_cutoff,founder_actor,clock_timestamp(),true);
END $$;
