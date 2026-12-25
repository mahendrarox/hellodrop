-- Rehearsal only. Run with 001 down in one transaction. Never discard drafts.
DO $$ BEGIN
  IF EXISTS (SELECT FROM hd_studio.media) OR EXISTS (SELECT FROM hd_studio.drop_draft)
     OR EXISTS (SELECT FROM hd_studio.restaurant WHERE id <> '00000000-0000-4000-8000-000000000441'
                OR defaults <> '{}'::jsonb) THEN
    RAISE EXCEPTION 'Rollback would discard Studio records';
  END IF;
END $$;
DELETE FROM hd_studio.restaurant WHERE id='00000000-0000-4000-8000-000000000441';
DROP VIEW hd_studio.index;
DROP TABLE hd_studio.media;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA hd_studio FROM hd_studio_app;
REVOKE USAGE ON SCHEMA hd_studio FROM hd_studio_app;
DROP ROLE hd_studio_app;
