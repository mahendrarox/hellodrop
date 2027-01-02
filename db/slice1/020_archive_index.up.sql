-- #535 Part 4: read-only archive index candidate. Requires 010, not 019.
-- Private staging proposal only; no install or application wiring without approval.
SET LOCAL lock_timeout='3s';
CREATE FUNCTION hd_studio.archived_index(workspace uuid)
RETURNS TABLE(id uuid,revision integer,name text,restaurant text,city text,address text,
  pickup_date text,pickup_start text,pickup_end text,price text,format text,archived_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT a.drop_id,a.revision,v.terms->>'name',v.terms->>'restaurant',
    v.terms->>'city',v.terms->>'address',v.terms->>'date',v.terms->>'start',
    v.terms->>'end',v.terms->>'price',v.terms->>'format',a.archived_at
  FROM hd_studio.archived_drop a
  JOIN hd_studio.drop_draft d ON d.id=a.drop_id AND d.revision=a.revision
  JOIN hd_studio.drop_version v ON v.drop_id=a.drop_id AND v.revision=a.revision
  WHERE workspace='00000000-0000-4000-8000-000000000441'::uuid
    AND d.restaurant_id=workspace
  ORDER BY a.archived_at DESC,a.drop_id;
$$;
REVOKE ALL ON FUNCTION hd_studio.archived_index(uuid)
 FROM PUBLIC,anon,authenticated,service_role,hd_run_app;
GRANT EXECUTE ON FUNCTION hd_studio.archived_index(uuid) TO hd_studio_app;
