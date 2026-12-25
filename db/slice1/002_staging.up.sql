-- Staging only. Apply in the same transaction as 001, never during startup.
-- Provision LOGIN and an independent random password outside source control.
CREATE ROLE hd_studio_app NOLOGIN NOINHERIT NOBYPASSRLS CONNECTION LIMIT 4;

CREATE TABLE hd_studio.media (
  id uuid PRIMARY KEY,
  mime text NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp','video/mp4')),
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 4194304)
);
CREATE VIEW hd_studio.index AS
  SELECT d.restaurant_id, d.id, d.revision, v.terms->>'name' AS name,
    v.terms->>'restaurant' AS restaurant, v.created_at
  FROM hd_studio.drop_draft d JOIN hd_studio.drop_version v
    ON v.drop_id=d.id AND v.revision=d.revision;

-- Clear inherited object grants after every table, view and function exists.
REVOKE ALL ON SCHEMA hd_studio FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hd_studio FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA hd_studio FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA hd_studio TO hd_studio_app;
GRANT EXECUTE ON FUNCTION hd_studio.save_draft(uuid,uuid,integer,jsonb),
  hd_studio.read_draft(uuid,uuid) TO hd_studio_app;
GRANT SELECT ON hd_studio.index TO hd_studio_app;
GRANT SELECT, INSERT ON hd_studio.media TO hd_studio_app;
-- One synthetic workspace shared by the signed-in staging Studio operator.
INSERT INTO hd_studio.restaurant(id) VALUES ('00000000-0000-4000-8000-000000000441');
