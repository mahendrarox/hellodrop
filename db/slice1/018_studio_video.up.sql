-- #533. Private staging proposal only. Operator transaction after 017.
SET LOCAL lock_timeout='3s';
ALTER TABLE hd_studio.media DROP CONSTRAINT media_bytes_check,
  ADD CONSTRAINT media_bytes_check CHECK (octet_length(bytes) BETWEEN 1 AND
    CASE WHEN mime='video/mp4' THEN 8000000 ELSE 4194304 END);

-- One short-lived first part per upload. No read path through any media ID,
-- publication view, public API, customer login or restaurant login.
CREATE TABLE hd_studio.video_prefix (
  id uuid PRIMARY KEY,
  bytes bytea NOT NULL CHECK (octet_length(bytes)=4000000),
  expires timestamptz NOT NULL DEFAULT (clock_timestamp()+interval '15 minutes')
);
REVOKE ALL ON hd_studio.video_prefix FROM PUBLIC,anon,authenticated,service_role,hd_run_app,hd_studio_app;
GRANT SELECT,INSERT,DELETE ON hd_studio.video_prefix TO hd_studio_app;
