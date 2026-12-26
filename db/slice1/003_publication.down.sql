-- For an empty disposable rehearsal database only. Never discard audit evidence.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM hd_studio.decision_audit) THEN RAISE EXCEPTION 'Export decisions before rollback'; END IF;
END $$;
DROP FUNCTION hd_studio.decide(uuid,uuid,integer,text,uuid,timestamptz);
GRANT EXECUTE ON FUNCTION hd_studio.confirm_draft(uuid,uuid,integer,uuid) TO service_role;
DROP VIEW hd_studio.decision_audit, hd_studio.current_offer;
DROP TABLE hd_studio.publication,hd_studio.submission;
