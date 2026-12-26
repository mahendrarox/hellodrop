-- Disposable local rehearsal only. All decisions are append-only and bound to
-- the version under lock. The current revision join invalidates prior decisions.
CREATE TABLE hd_studio.submission (
  drop_id uuid NOT NULL, revision integer NOT NULL,
  actor uuid NOT NULL, sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (drop_id,revision),
  FOREIGN KEY (drop_id,revision) REFERENCES hd_studio.drop_version
);
CREATE TABLE hd_studio.publication (
  drop_id uuid NOT NULL, revision integer NOT NULL,
  actor uuid NOT NULL, approved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (drop_id,revision),
  FOREIGN KEY (drop_id,revision) REFERENCES hd_studio.restaurant_confirmation,
  FOREIGN KEY (drop_id,revision) REFERENCES hd_studio.submission
);
CREATE VIEW hd_studio.current_offer AS
  SELECT d.restaurant_id,d.id,d.revision,v.terms AS draft,s.sent_at,
    c.confirmed_at,p.approved_at
  FROM hd_studio.drop_draft d
  JOIN hd_studio.drop_version v ON (d.id,d.revision)=(v.drop_id,v.revision)
  LEFT JOIN hd_studio.submission s ON (d.id,d.revision)=(s.drop_id,s.revision)
  LEFT JOIN hd_studio.restaurant_confirmation c ON (d.id,d.revision)=(c.drop_id,c.revision)
  LEFT JOIN hd_studio.publication p ON (d.id,d.revision)=(p.drop_id,p.revision);
CREATE VIEW hd_studio.decision_audit AS
  SELECT drop_id,revision,actor,sent_at AS decided_at,'studio' AS channel FROM hd_studio.submission
  UNION ALL SELECT drop_id,revision,actor,confirmed_at,'restaurant board' FROM hd_studio.restaurant_confirmation
  UNION ALL SELECT drop_id,revision,actor,approved_at,'founder' FROM hd_studio.publication;
GRANT SELECT ON hd_studio.current_offer,hd_studio.decision_audit TO service_role;
CREATE FUNCTION hd_studio.decide(scope uuid,target uuid,expected integer,decision text,principal uuid,cutoff timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM 1 FROM hd_studio.drop_draft
   WHERE restaurant_id=scope AND id=target AND revision=expected FOR UPDATE;
  IF NOT FOUND OR cutoff IS NULL OR cutoff <= clock_timestamp() THEN
    RAISE EXCEPTION 'This Drop changed. Reload.';
  END IF;
  IF decision='submit' THEN
    INSERT INTO hd_studio.submission VALUES(target,expected,principal,clock_timestamp()) ON CONFLICT DO NOTHING;
  ELSIF decision='confirm' AND EXISTS (
    SELECT 1 FROM hd_studio.submission WHERE drop_id=target AND revision=expected AND actor<>principal
  ) THEN
    PERFORM hd_studio.confirm_draft(scope,target,expected,principal);
  ELSIF decision='publish' AND EXISTS (
    SELECT 1 FROM hd_studio.restaurant_confirmation c JOIN hd_studio.submission s USING(drop_id,revision)
    WHERE c.drop_id=target AND c.revision=expected AND c.actor<>principal AND s.actor<>principal
  ) THEN
    INSERT INTO hd_studio.publication VALUES(target,expected,principal,clock_timestamp()) ON CONFLICT DO NOTHING;
  ELSE
    RAISE EXCEPTION 'Missing approval';
  END IF;
END $$;
REVOKE ALL ON FUNCTION hd_studio.decide(uuid,uuid,integer,text,uuid,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION hd_studio.decide(uuid,uuid,integer,text,uuid,timestamptz) TO service_role;
REVOKE EXECUTE ON FUNCTION hd_studio.confirm_draft(uuid,uuid,integer,uuid) FROM service_role;
