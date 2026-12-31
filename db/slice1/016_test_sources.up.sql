-- Candidate only, for the pinned synthetic run. No new grants or records.
CREATE FUNCTION hd_studio.keep_test_sources() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE prior record;
BEGIN
  IF NOT OLD.flexible OR OLD.state ? 'mode' THEN RETURN NEW; END IF;
  -- Equal IDs identify the same hold. Only completion can attach the
  -- operator-verified synthetic identity already bound to that buyer.
  IF EXISTS (
    SELECT FROM jsonb_array_elements(OLD.state->'orders') o
      JOIN jsonb_array_elements(NEW.state->'orders') n ON n->>'id'=o->>'id'
    WHERE o->'reportingSource' IS DISTINCT FROM n->'reportingSource'
       OR o->'testCredit' IS DISTINCT FROM n->'testCredit'
       OR o->'buyer' IS DISTINCT FROM n->'buyer'
       OR o->'expires' IS DISTINCT FROM n->'expires'
       OR o->'units' IS DISTINCT FROM n->'units'
       OR (n->'verifiedCustomer' IS DISTINCT FROM o->'verifiedCustomer' AND
         (o ? 'paid' OR NOT n ? 'paid' OR n->'verifiedCustomer' IS DISTINCT FROM
          (OLD.state->'attributionPolicy'->'identities'->(o->>'buyer'))))
  ) OR EXISTS (
    SELECT FROM jsonb_array_elements(NEW.state->'orders') n
    WHERE n ? 'verifiedCustomer' AND NOT EXISTS (
      SELECT FROM jsonb_array_elements(OLD.state->'orders') o WHERE o->>'id'=n->>'id')
  ) THEN RAISE EXCEPTION 'Test order attribution changed'; END IF;
  FOR prior IN SELECT * FROM jsonb_each(OLD.state->'sourceVisits') LOOP
    IF (NEW.state->'sourceVisits'->prior.key->'seen' @> (prior.value->'seen')) IS NOT TRUE OR
       (NEW.state->'sourceVisits'->prior.key->>'seen' = prior.value->>'seen'
        AND NEW.state->'sourceVisits'->prior.key IS DISTINCT FROM prior.value)
       THEN RAISE EXCEPTION 'Test arrival replay'; END IF;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION hd_studio.keep_test_sources() FROM PUBLIC,anon,authenticated,service_role,hd_studio_app,hd_run_app;
CREATE TRIGGER keep_test_sources BEFORE UPDATE OF state ON hd_studio.test_run
 FOR EACH ROW EXECUTE FUNCTION hd_studio.keep_test_sources();
