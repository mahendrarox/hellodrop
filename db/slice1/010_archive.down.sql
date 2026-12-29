-- Retain historical decisions after first use. Roll back only before archiving.
SET LOCAL lock_timeout='3s';
LOCK TABLE hd_studio.archived_drop IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT FROM hd_studio.archived_drop) THEN RAISE EXCEPTION 'Preserve archive history'; END IF;
END $$;
DROP TRIGGER prevent_archived_changes ON hd_studio.drop_draft;
DROP TRIGGER prevent_archived_sales ON hd_studio.test_run;
DROP FUNCTION hd_studio.prevent_reopening();
DROP FUNCTION hd_studio.archive_drop(uuid,uuid,integer);
CREATE OR REPLACE VIEW hd_studio.index AS
  SELECT d.restaurant_id, d.id, d.revision, v.terms->>'name' AS name,
    v.terms->>'restaurant' AS restaurant, v.created_at
  FROM hd_studio.drop_draft d JOIN hd_studio.drop_version v
    ON v.drop_id=d.id AND v.revision=d.revision;
CREATE OR REPLACE FUNCTION hd_studio.read_draft(scope uuid, target uuid)
RETURNS TABLE(revision integer, terms jsonb, restaurant_confirmed boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT d.revision, v.terms, c.drop_id IS NOT NULL
    FROM hd_studio.drop_draft d
    JOIN hd_studio.drop_version v ON (v.drop_id,v.revision) = (d.id,d.revision)
    LEFT JOIN hd_studio.restaurant_confirmation c ON (c.drop_id,c.revision) = (d.id,d.revision)
   WHERE d.id = target AND d.restaurant_id = scope;
$$;
DROP TABLE hd_studio.archived_drop;
