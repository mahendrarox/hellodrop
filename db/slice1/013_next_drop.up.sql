-- Proposed private staging migration. Apply after 012 inside a transaction.
-- This table records unverified intent only. No sender or subscription.
SET LOCAL lock_timeout='3s';
CREATE TABLE hd_studio.next_drop_intent (
  order_id uuid PRIMARY KEY,
  drop_id uuid NOT NULL,
  revision integer NOT NULL,
  phone text NOT NULL CHECK (phone ~ '^[+]1(202|214)55501[0-9]{2}$'),
  accepted_at timestamptz NOT NULL,
  wording text NOT NULL CHECK (wording='Text me when the next Drop opens.'),
  FOREIGN KEY (drop_id,revision) REFERENCES hd_studio.drop_version(drop_id,revision)
);
ALTER TABLE hd_studio.next_drop_intent ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hd_studio.next_drop_intent FROM PUBLIC,anon,authenticated,service_role,hd_studio_app,hd_run_app;

CREATE FUNCTION hd_studio.keep_next_drop_intent() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  -- Only a new hold can opt in. A retry, payment, pickup or refund cannot
  -- create or update an earlier record. Keep it when unpaid holds expire.
  INSERT INTO hd_studio.next_drop_intent(order_id,drop_id,revision,phone,accepted_at,wording)
  SELECT (n->>'id')::uuid,NEW.drop_id,NEW.revision,n->>'phone',
    to_timestamp((n->'nextDrop'->>'at')::bigint/1000.0),n->'nextDrop'->>'wording'
  FROM jsonb_array_elements(NEW.state->'orders') n
  WHERE n ? 'nextDrop' AND NOT n ? 'paid'
    AND NOT EXISTS (SELECT FROM jsonb_array_elements(OLD.state->'orders') o WHERE o->>'id'=n->>'id');
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION hd_studio.keep_next_drop_intent() FROM PUBLIC,anon,authenticated,service_role,hd_studio_app,hd_run_app;
CREATE TRIGGER keep_next_drop_intent AFTER UPDATE OF state ON hd_studio.test_run
  FOR EACH ROW EXECUTE FUNCTION hd_studio.keep_next_drop_intent();
