-- Proposed only. Run inside a transaction after 013. Staging test numbers only.
SET LOCAL lock_timeout='3s';
CREATE TABLE hd_studio.alert_member (
  phone text PRIMARY KEY CHECK(phone ~ '^[+]1(202|214)55501[0-9]{2}$'),
  stopped_at timestamptz,
  joined_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE hd_studio.alert_receipt (
  request_id uuid PRIMARY KEY,
  phone text NOT NULL REFERENCES hd_studio.alert_member,
  zip text CHECK(zip ~ '^[0-9]{5}$' AND zip <> '00000'),
  area text NOT NULL CHECK(length(area) BETWEEN 1 AND 64),
  surface text NOT NULL CHECK(surface IN ('homepage','alerts','sold_out','closed','stopped','held','gone',
    'empty_tab','passes','failed','checkout','purchased','empty','sheet','zip')),
  page text NOT NULL CHECK(length(page) BETWEEN 1 AND 160),
  creator text CHECK(creator IN ('maya','leo')),
  accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  wording_version text NOT NULL, wording text NOT NULL
);
CREATE TABLE hd_studio.alert_browser (
  token text PRIMARY KEY CHECK(token ~ '^[0-9a-f]{64}$'),
  phone text NOT NULL REFERENCES hd_studio.alert_member,
  expires_at timestamptz NOT NULL
);
CREATE TABLE hd_studio.alert_attempt (
  bucket text PRIMARY KEY, started timestamptz NOT NULL, hits integer NOT NULL
);
ALTER TABLE hd_studio.alert_member ENABLE ROW LEVEL SECURITY;
ALTER TABLE hd_studio.alert_receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE hd_studio.alert_browser ENABLE ROW LEVEL SECURITY;
ALTER TABLE hd_studio.alert_attempt ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hd_studio.alert_member,hd_studio.alert_receipt,hd_studio.alert_browser,hd_studio.alert_attempt
 FROM PUBLIC,anon,authenticated,service_role,hd_run_app,hd_studio_app;

CREATE FUNCTION hd_studio.alert_check(p_token text) RETURNS boolean
 LANGUAGE sql SECURITY DEFINER STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM hd_studio.alert_browser b JOIN hd_studio.alert_member m USING(phone)
  WHERE token=p_token AND expires_at>now() AND stopped_at IS NULL)
$$;
CREATE FUNCTION hd_studio.alert_limit(device text, address text) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE k text; allowed boolean:=true; attempts integer;
BEGIN
 DELETE FROM hd_studio.alert_attempt WHERE started < now()-interval '2 minutes';
 FOREACH k IN ARRAY ARRAY['d'||device,'a'||address] LOOP
   INSERT INTO hd_studio.alert_attempt AS b VALUES (k,now(),1)
   ON CONFLICT(bucket) DO UPDATE SET
    hits=CASE WHEN b.started<=now()-interval '1 minute' THEN 1 ELSE b.hits+1 END,
    started=CASE WHEN b.started<=now()-interval '1 minute' THEN now() ELSE b.started END
   RETURNING hits INTO attempts;
   IF attempts>(CASE WHEN left(k,1)='d' THEN 8 ELSE 30 END) THEN allowed:=false; END IF;
 END LOOP;
 RETURN allowed;
END $$;
CREATE FUNCTION hd_studio.alert_join(req uuid, num text, postal text, region text, surface_name text,
  page_name text, creator_name text, version_name text, copy_text text, device text, consent boolean)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE fresh boolean;
BEGIN
 IF consent IS DISTINCT FROM true OR version_name IS DISTINCT FROM '2026-12-29-v4'
   OR copy_text IS NULL OR length(copy_text)<100 THEN RETURN false; END IF;
 INSERT INTO hd_studio.alert_member(phone) VALUES(num) ON CONFLICT DO NOTHING;
 PERFORM 1 FROM hd_studio.alert_member WHERE phone=num FOR UPDATE;
 INSERT INTO hd_studio.alert_receipt(request_id,phone,zip,area,surface,page,creator,wording_version,wording)
 VALUES(req,num,nullif(postal,''),region,surface_name,page_name,nullif(creator_name,''),version_name,copy_text)
 ON CONFLICT DO NOTHING;
 fresh:=FOUND;
 IF NOT fresh AND NOT EXISTS(SELECT FROM hd_studio.alert_receipt r WHERE r.request_id=req AND
   r.phone=num AND r.zip IS NOT DISTINCT FROM nullif(postal,'') AND r.surface=surface_name AND
   r.area=region AND r.page=page_name AND r.creator IS NOT DISTINCT FROM nullif(creator_name,'')) THEN
   RAISE EXCEPTION 'Invalid receipt';
 END IF;
 -- Replays cannot undo a later STOP. A new explicit tick can.
 IF fresh THEN
   UPDATE hd_studio.alert_member SET stopped_at=NULL, joined_at=clock_timestamp() WHERE phone=num;
 END IF;
 DELETE FROM hd_studio.alert_browser WHERE expires_at<=now();
 INSERT INTO hd_studio.alert_browser VALUES(device,num,now()+interval '90 days')
 ON CONFLICT(token) DO UPDATE SET phone=num,expires_at=excluded.expires_at;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION hd_studio.alert_join(uuid,text,text,text,text,text,text,text,text,text,boolean),
 hd_studio.alert_check(text),hd_studio.alert_limit(text,text) FROM PUBLIC,anon,authenticated,service_role,hd_studio_app;
GRANT EXECUTE ON FUNCTION hd_studio.alert_join(uuid,text,text,text,text,text,text,text,text,text,boolean),
 hd_studio.alert_check(text),hd_studio.alert_limit(text,text) TO hd_run_app;
