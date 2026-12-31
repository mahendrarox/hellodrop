-- #530. Private staging only. Run as owner in one transaction after 016.
-- Replace only the expected guard text, retaining function signatures,
-- security settings, ownership and grants. Unexpected definitions abort.
SET LOCAL lock_timeout='3s';
SET LOCAL search_path=pg_catalog;
DO $limits$
DECLARE
  item record;
  definition text;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('hd_studio.review_terms(uuid,integer)'::regprocedure,
      $from$(d->>'price')::integer BETWEEN 5 AND 200 AND (d->>'stock')::integer BETWEEN 5 AND 200$from$,
      $to$(d->>'price')::integer BETWEEN 5 AND 750 AND (d->>'stock')::integer BETWEEN 5 AND 300$to$),
    ('hd_studio.open_offer(uuid,uuid,integer,uuid,text,uuid,text,timestamptz)'::regprocedure,
      $from$(d->>'price')::integer BETWEEN 5 AND 200 AND (d->>'stock')::integer BETWEEN 5 AND 200$from$,
      $to$(d->>'price')::integer BETWEEN 5 AND 750 AND (d->>'stock')::integer BETWEEN 5 AND 300$to$),
    ('hd_studio.save_test(uuid,integer,integer,jsonb,boolean)'::regprocedure,
      $from$jsonb_array_length(changes->'orders')>200$from$,
      $to$jsonb_array_length(changes->'orders')>300$to$),
    ('hd_studio.cancel_test_order(uuid,integer,integer,text,text,bigint,integer,integer)'::regprocedure,
      $from$(202|214)55501$from$, $to$(202|214|972)55501$to$)
  ) AS guards(proc,before_text,after_text) LOOP
    definition:=pg_get_functiondef(item.proc);
    IF coalesce(cardinality(string_to_array(definition,item.before_text)),0)<>2 THEN
      RAISE EXCEPTION 'Unexpected offer guard on %',item.proc;
    END IF;
    EXECUTE replace(definition,item.before_text,item.after_text);
  END LOOP;
END $limits$;

-- 300 distinct fictional buyers even at a one-per-phone limit.
-- Revalidate all rows, including on rollback. Never discard consent history.
ALTER TABLE hd_studio.drop_list_intent DROP CONSTRAINT drop_list_intent_phone_check,
  ADD CONSTRAINT drop_list_intent_phone_check CHECK (phone ~ '^[+]1(202|214|972)55501[0-9]{2}$');
ALTER TABLE hd_studio.alert_member DROP CONSTRAINT alert_member_phone_check,
  ADD CONSTRAINT alert_member_phone_check CHECK (phone ~ '^[+]1(202|214|972)55501[0-9]{2}$');
