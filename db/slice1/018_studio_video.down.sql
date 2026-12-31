-- #533. Operator transaction only. Validating the old constraint first
-- refuses rollback if any stored media would be stranded. No media deletion.
SET LOCAL lock_timeout='3s';
ALTER TABLE hd_studio.media DROP CONSTRAINT media_bytes_check,
  ADD CONSTRAINT media_bytes_check CHECK (octet_length(bytes) BETWEEN 1 AND 4194304);
DO $guard$
BEGIN
  LOCK TABLE hd_studio.video_prefix IN ACCESS EXCLUSIVE MODE;
  IF EXISTS (SELECT FROM hd_studio.video_prefix WHERE expires>clock_timestamp())
    THEN RAISE EXCEPTION 'Wait for video uploads to finish or expire'; END IF;
END $guard$;
DROP TABLE hd_studio.video_prefix;
