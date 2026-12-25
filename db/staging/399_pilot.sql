-- Staging only. Additive. Owner seeds exactly one row *after* this migration,
-- with the SHA-256 digest of an independent 256-bit server capability.
set local lock_timeout='3s';
create table public.hd_pilot_runs (
  id integer primary key check(id=1),
  capability_hash text not null check(capability_hash ~ '^[0-9a-f]{64}$'),
  revision integer not null default 0 check(revision>=0),
  batch jsonb not null check(jsonb_typeof(batch)='object' and octet_length(batch::text)<1048576)
);
revoke all on public.hd_pilot_runs from public, anon, authenticated, service_role;
alter table public.hd_pilot_runs enable row level security;
alter table public.hd_pilot_runs force row level security;
-- PostgREST uses the publishable key plus a server-only second factor.
-- Neither the digest nor the capability is ever returned over the API.
grant select(id,revision,batch),update(revision,batch) on public.hd_pilot_runs to anon;
create policy pilot_server on public.hd_pilot_runs to anon using (
  capability_hash = encode(sha256(convert_to(
    nullif(current_setting('request.headers',true),'')::jsonb->>'x-hd-pilot','UTF8')),'hex')
);
do $$
begin
  if has_column_privilege('anon','public.hd_pilot_runs','capability_hash','select')
     or has_table_privilege('anon','public.hd_pilot_runs','insert,delete,truncate')
     or has_any_column_privilege('authenticated','public.hd_pilot_runs','select,update')
     or has_any_column_privilege('service_role','public.hd_pilot_runs','select,update')
  then raise exception 'unexpected grants'; end if;
end $$;
