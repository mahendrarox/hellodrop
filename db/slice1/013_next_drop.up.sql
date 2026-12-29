-- Proposed private staging migration. Apply after 012 inside a transaction.
-- One shared DropList captures checkout, homepage, sold-out and alert-form
-- interest. This table records unverified intent only. No sender or subscription.
SET LOCAL lock_timeout='3s';
CREATE TABLE hd_studio.drop_list_intent (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid,
  drop_id uuid,
  revision integer,
  source text NOT NULL DEFAULT 'checkout'
    CHECK (source IN ('checkout','homepage','sold_out','alerts')),
  phone text NOT NULL CHECK (phone ~ '^[+]1(202|214)55501[0-9]{2}$'),
  accepted_at timestamptz NOT NULL,
  wording_version text NOT NULL,
  wording text NOT NULL,
  FOREIGN KEY (drop_id,revision) REFERENCES hd_studio.drop_version(drop_id,revision),
  CHECK ((source='checkout' AND order_id IS NOT NULL AND drop_id IS NOT NULL AND revision IS NOT NULL)
      OR (source<>'checkout' AND order_id IS NULL))
);
CREATE UNIQUE INDEX drop_list_intent_order ON hd_studio.drop_list_intent(order_id)
  WHERE order_id IS NOT NULL;
ALTER TABLE hd_studio.drop_list_intent ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hd_studio.drop_list_intent FROM PUBLIC,anon,authenticated,service_role,hd_studio_app,hd_run_app;

CREATE FUNCTION hd_studio.keep_next_drop_intent() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  -- Only a new hold can opt in. A retry, payment, pickup or refund cannot
  -- create or update an earlier record. Keep it when unpaid holds expire.
  -- Keep the submitted version and copy together. Older tabs without a
  -- version cannot create a marketing receipt.
  INSERT INTO hd_studio.drop_list_intent(order_id,drop_id,revision,source,phone,accepted_at,wording_version,wording)
  SELECT (n->>'id')::uuid,NEW.drop_id,NEW.revision,'checkout',n->>'phone',
    to_timestamp((n->'nextDrop'->>'at')::bigint/1000.0),
    n->'nextDrop'->>'version',
    n->'nextDrop'->>'wording'
  FROM jsonb_array_elements(NEW.state->'orders') n
  WHERE n ? 'nextDrop' AND NOT n ? 'paid'
    AND nullif(n->'nextDrop'->>'version','') IS NOT NULL
    AND nullif(n->'nextDrop'->>'wording','') IS NOT NULL
    AND n->'nextDrop'->>'at' ~ '^[0-9]+$'
    AND NOT EXISTS (SELECT FROM jsonb_array_elements(OLD.state->'orders') o WHERE o->>'id'=n->>'id');
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Isolate this optional receipt only. Never swallow errors from the
  -- inventory or payment write, or log phone numbers or order data.
  RAISE WARNING 'DropList receipt unavailable (%)',SQLSTATE;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION hd_studio.keep_next_drop_intent() FROM PUBLIC,anon,authenticated,service_role,hd_studio_app,hd_run_app;
CREATE TRIGGER keep_next_drop_intent AFTER UPDATE OF state ON hd_studio.test_run
  FOR EACH ROW EXECUTE FUNCTION hd_studio.keep_next_drop_intent();
