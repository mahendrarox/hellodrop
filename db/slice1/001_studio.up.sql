CREATE SCHEMA hd_studio;
REVOKE ALL ON SCHEMA hd_studio FROM PUBLIC;

CREATE TABLE hd_studio.restaurant (
  id uuid PRIMARY KEY,
  defaults jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(defaults) = 'object')
);
CREATE TABLE hd_studio.drop_draft (
  id uuid PRIMARY KEY,
  restaurant_id uuid NOT NULL REFERENCES hd_studio.restaurant,
  revision integer NOT NULL CHECK (revision > 0),
  UNIQUE (id, restaurant_id)
);
CREATE TABLE hd_studio.drop_version (
  drop_id uuid NOT NULL REFERENCES hd_studio.drop_draft,
  revision integer NOT NULL,
  terms jsonb NOT NULL CHECK (jsonb_typeof(terms) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (drop_id, revision)
);
CREATE TABLE hd_studio.restaurant_confirmation (
  drop_id uuid NOT NULL,
  revision integer NOT NULL,
  actor uuid NOT NULL,
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (drop_id, revision),
  FOREIGN KEY (drop_id, revision) REFERENCES hd_studio.drop_version
);
CREATE TABLE hd_studio.customer_order (
  id uuid PRIMARY KEY,
  drop_id uuid NOT NULL,
  revision integer NOT NULL,
  restaurant_id uuid NOT NULL,
  held_terms jsonb NOT NULL CHECK (jsonb_typeof(held_terms) = 'object'),
  FOREIGN KEY (drop_id, revision) REFERENCES hd_studio.drop_version,
  FOREIGN KEY (drop_id, restaurant_id) REFERENCES hd_studio.drop_draft (id, restaurant_id)
);

-- Only the authenticated server supplies the restaurant scope. No client grants.
CREATE FUNCTION hd_studio.save_draft(scope uuid, target uuid, expected integer, changes jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  terms jsonb;
  next_revision integer;
BEGIN
  IF changes IS NULL OR jsonb_typeof(changes) <> 'object' THEN
    RAISE EXCEPTION 'Invalid draft fields';
  END IF;
  IF expected = 0 THEN
    SELECT defaults INTO STRICT terms FROM hd_studio.restaurant WHERE id = scope;
    INSERT INTO hd_studio.drop_draft VALUES (target, scope, 1)
      ON CONFLICT DO NOTHING RETURNING revision INTO next_revision;
  ELSE
    UPDATE hd_studio.drop_draft SET revision = revision + 1
      WHERE id = target AND restaurant_id = scope AND revision = expected
      RETURNING revision INTO next_revision;
    SELECT v.terms INTO terms FROM hd_studio.drop_version v WHERE v.drop_id = target AND v.revision = expected;
  END IF;
  IF next_revision IS NULL THEN RAISE EXCEPTION 'This Drop changed. Reload.'; END IF;
  INSERT INTO hd_studio.drop_version VALUES (target, next_revision, terms || changes, now());
  RETURN next_revision;
END $$;
REVOKE ALL ON FUNCTION hd_studio.save_draft(uuid,uuid,integer,jsonb) FROM PUBLIC;
GRANT USAGE ON SCHEMA hd_studio TO service_role;
GRANT EXECUTE ON FUNCTION hd_studio.save_draft(uuid,uuid,integer,jsonb) TO service_role;

CREATE FUNCTION hd_studio.read_draft(scope uuid, target uuid)
RETURNS TABLE(revision integer, terms jsonb, restaurant_confirmed boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT d.revision, v.terms, c.drop_id IS NOT NULL
    FROM hd_studio.drop_draft d
    JOIN hd_studio.drop_version v ON (v.drop_id,v.revision) = (d.id,d.revision)
    LEFT JOIN hd_studio.restaurant_confirmation c ON (c.drop_id,c.revision) = (d.id,d.revision)
   WHERE d.id = target AND d.restaurant_id = scope;
$$;
CREATE FUNCTION hd_studio.confirm_draft(scope uuid, target uuid, expected integer, actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM 1 FROM hd_studio.drop_draft
   WHERE id = target AND restaurant_id = scope AND revision = expected FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This Drop changed. Reload.'; END IF;
  INSERT INTO hd_studio.restaurant_confirmation VALUES (target,expected,actor,now())
    ON CONFLICT (drop_id,revision) DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION hd_studio.read_draft(uuid,uuid), hd_studio.confirm_draft(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION hd_studio.read_draft(uuid,uuid), hd_studio.confirm_draft(uuid,uuid,integer,uuid) TO service_role;
