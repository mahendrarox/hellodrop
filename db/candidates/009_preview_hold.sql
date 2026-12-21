-- #387 N-10, R-20, C-7–9. Review candidate only. Apply after 001–008
-- in an isolated transaction. The caller must provision a dedicated, empty
-- hd_preview_buyer login separately. No grant to browser or service roles.
do $$ begin
  if not exists (select from pg_roles where rolname='hd_preview_buyer' and rolcanlogin
      and not (rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))
      or exists (select from pg_auth_members where member='hd_preview_buyer'::regrole)
    then raise exception 'Need dedicated preview login'; end if;
end $$;

-- One synthetic Prosper run, disabled by default. No auto-seeding or publication.
create table hd_inventory.preview_selection (
  singleton boolean primary key default true check(singleton),
  run_id uuid unique not null references hd_inventory.drop_runs,
  version uuid not null
);
alter table hd_inventory.preview_selection enable row level security;
revoke all on hd_inventory.preview_selection from public,anon,authenticated,service_role,hd_preview_buyer;

create function hd_inventory.preview_offer(visitor text) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'version',r.offer_version,'name',r.name,'seller',s.name,'address',s.address,
    'description',r.description,'includes',r.includes,'allergens',r.allergens,
    'pickupStart',r.use_starts_at,'pickupEnd',r.use_ends_at,'zone',a.time_zone,
    'cents',r.price_cents,'free',r.quantity-r.held_units-r.paid_units,
    'limit',r.max_units_per_phone,'soldOut',r.paid_units=r.quantity,
    'own',(select jsonb_build_object('units',c.units,'expiresAt',c.hold_expires_at,
             'pending',c.hold_expires_at<=statement_timestamp())
      from hd_inventory.claims c where c.run_id=r.id and c.browser_hash=visitor and c.state='held')
  )
  from hd_inventory.preview_selection p
  join hd_inventory.drop_runs r on r.id=p.run_id and r.offer_version=p.version
  join hd_inventory.drops d on r.drop_id=d.id join hd_inventory.restaurants s on s.id=d.restaurant_id
  join hd_inventory.areas a on a.id=s.area_id cross join hd_inventory.checkout_control g
  where visitor ~ '^[0-9a-f]{64}$' and a.slug='prosper' and d.slug='family-tray'
    and s.slug='preview-kitchen' and d.status='active' and s.status='active'
    and r.approved_at is not null and r.approved_version=r.offer_version and r.cancelled_at is null
    and r.opens_at<=statement_timestamp() and r.closes_at>statement_timestamp()
    and g.singleton and g.test_enabled and not g.paused
    and not (r.id=any(g.paused_runs)) and not (s.area_id=any(g.paused_areas))
$$;

create function hd_inventory.preview_hold(visitor text, mobile text, units integer, expected uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare selection hd_inventory.preview_selection%rowtype; receipt jsonb;
begin
  if mobile is null or mobile !~ '^\+120255501[0-9]{2}$' or visitor is null or visitor !~ '^[0-9a-f]{64}$'
    or units is null or units not between 1 and 4 then raise exception 'Invalid preview input'; end if;
  select * into selection from hd_inventory.preview_selection where singleton and version=expected for share;
  if not found or hd_inventory.preview_offer(visitor) is null then raise exception 'Preview unavailable'; end if;
  -- One stable request key per browser and run. No caller-selected identity,
  -- referral, claim, amount, session or run id. The ledger serializes capacity.
  receipt := hd_inventory.reserve_test_hold(selection.run_id, mobile, visitor,
    substr(encode(sha256(convert_to(visitor || ':' || selection.run_id::text,'UTF8')),'hex'),1,32)::uuid, units);
  if (receipt->>'units')::int is distinct from units or receipt ? 'referral' then
    raise exception 'Preview mismatch';
  end if;
  receipt := hd_inventory.preview_offer(visitor);
  if receipt->'own'->>'units' is null then raise exception 'Preview unavailable'; end if;
  return receipt;
end $$;

revoke all on function hd_inventory.preview_offer(text),hd_inventory.preview_hold(text,text,integer,uuid)
  from public,anon,authenticated,service_role;
grant usage on schema hd_inventory to hd_preview_buyer;
grant execute on function hd_inventory.preview_offer(text),hd_inventory.preview_hold(text,text,integer,uuid)
  to hd_preview_buyer;

-- Refuse to inherit wider application access through legacy/default grants.
do $$ begin
  if exists (select from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname in ('hd_inventory','hd_list','hd_creator','hd_demand')
        and c.relkind in ('r','v','m','f','p')
        and has_table_privilege('hd_preview_buyer',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
    or exists (select from pg_proc f join pg_namespace n on n.oid=f.pronamespace
      where n.nspname in ('hd_inventory','hd_list','hd_creator','hd_demand')
        and f.oid not in ('hd_inventory.preview_offer(text)'::regprocedure,
          'hd_inventory.preview_hold(text,text,integer,uuid)'::regprocedure)
        and has_function_privilege('hd_preview_buyer',f.oid,'EXECUTE'))
    then raise exception 'Preview buyer has excess privileges'; end if;
end $$;
