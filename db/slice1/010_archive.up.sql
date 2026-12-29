-- Private staging only, after 009. Installation does not archive any records.
SET LOCAL lock_timeout='3s';
CREATE TABLE hd_studio.archived_drop(
 drop_id uuid PRIMARY KEY,
 revision integer NOT NULL,
 archived_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(drop_id,revision) REFERENCES hd_studio.drop_version
);
ALTER TABLE hd_studio.archived_drop ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hd_studio.archived_drop FROM PUBLIC,anon,authenticated,service_role,hd_run_app,hd_studio_app;

CREATE FUNCTION hd_studio.archive_drop(workspace uuid,target uuid,expected integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE active hd_studio.test_run%ROWTYPE; pickup_end timestamptz;
BEGIN
  -- Lock in save_test order. Never use dates supplied by the browser or a later edit.
  IF workspace IS DISTINCT FROM '00000000-0000-4000-8000-000000000441'::uuid THEN RETURN false; END IF;
  PERFORM FROM hd_studio.drop_draft d WHERE d.id=target AND d.restaurant_id=workspace
    AND d.revision=expected FOR UPDATE;
  IF NOT FOUND OR EXISTS(SELECT FROM hd_studio.archived_drop WHERE drop_id=target)
    OR EXISTS(SELECT FROM hd_studio.customer_order WHERE drop_id=target) THEN RETURN false; END IF;
  SELECT * INTO active FROM hd_studio.test_run WHERE drop_id=target FOR UPDATE;
  IF FOUND THEN
    SELECT hd_studio.central_wall((v.terms->>'date')||'T'||(v.terms->>'end')) INTO pickup_end
      FROM hd_studio.drop_version v WHERE v.drop_id=target AND v.revision=active.revision;
    IF pickup_end IS NULL OR clock_timestamp()<pickup_end
      OR EXISTS(SELECT FROM jsonb_array_elements(active.state->'orders') o WHERE
          (o->'stripe'->>'refundDue'='true' AND NOT o ? 'refund')
          OR (NOT o ? 'paid' AND (o ? 'stripe' OR o->>'expires' IS NULL
            OR (o->>'expires')::bigint>extract(epoch FROM clock_timestamp())*1000)))
      THEN RETURN false; END IF;
    UPDATE hd_studio.test_run SET sales_enabled=false WHERE drop_id=target;
  END IF;
  INSERT INTO hd_studio.archived_drop(drop_id,revision) VALUES(target,expected);
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION hd_studio.archive_drop(uuid,uuid,integer)
 FROM PUBLIC,anon,authenticated,service_role,hd_run_app;
GRANT EXECUTE ON FUNCTION hd_studio.archive_drop(uuid,uuid,integer) TO hd_studio_app;

CREATE FUNCTION hd_studio.prevent_reopening() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target uuid;
BEGIN
  IF TG_TABLE_NAME='drop_draft' THEN target:=NEW.id; ELSE target:=NEW.drop_id; END IF;
  IF EXISTS(SELECT FROM hd_studio.archived_drop WHERE drop_id=target)
    THEN RAISE EXCEPTION 'This Drop changed. Reload.'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION hd_studio.prevent_reopening() FROM PUBLIC,anon,authenticated,service_role,hd_run_app,hd_studio_app;
CREATE TRIGGER prevent_archived_changes BEFORE UPDATE ON hd_studio.drop_draft
 FOR EACH ROW EXECUTE FUNCTION hd_studio.prevent_reopening();
CREATE TRIGGER prevent_archived_sales BEFORE INSERT OR UPDATE OF revision,sales_enabled ON hd_studio.test_run
 FOR EACH ROW EXECUTE FUNCTION hd_studio.prevent_reopening();

CREATE OR REPLACE VIEW hd_studio.index AS
 SELECT d.restaurant_id,d.id,d.revision,v.terms->>'name' AS name,v.terms->>'restaurant' AS restaurant,v.created_at
 FROM hd_studio.drop_draft d JOIN hd_studio.drop_version v ON v.drop_id=d.id AND v.revision=d.revision
 WHERE NOT EXISTS(SELECT FROM hd_studio.archived_drop a WHERE a.drop_id=d.id);
CREATE OR REPLACE FUNCTION hd_studio.read_draft(scope uuid,target uuid)
RETURNS TABLE(revision integer,terms jsonb,restaurant_confirmed boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT d.revision,v.terms,c.drop_id IS NOT NULL FROM hd_studio.drop_draft d
 JOIN hd_studio.drop_version v ON (v.drop_id,v.revision)=(d.id,d.revision)
 LEFT JOIN hd_studio.restaurant_confirmation c ON (c.drop_id,c.revision)=(d.id,d.revision)
 WHERE d.id=target AND d.restaurant_id=scope
 AND NOT EXISTS(SELECT FROM hd_studio.archived_drop a WHERE a.drop_id=d.id);
$$;
