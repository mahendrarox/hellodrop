-- #325 / #344 | v9 §§4,12. Review candidate only. The caller owns the transaction.
-- Keep outside auto-discovered migrations until the #296 staging gate.
-- Fail on an existing schema rather than adopting unknown objects.
create schema hd_inventory;
revoke all on schema hd_inventory from public, anon, authenticated, service_role;

-- Pilot settings. Change alongside the launch configuration and constraints.
create function hd_inventory.max_restaurants_per_area() returns int
language sql immutable set search_path = '' as 'select 7';
create function hd_inventory.count_confirm_minutes() returns int
language sql immutable set search_path = '' as 'select 15';
create function hd_inventory.max_units_per_phone() returns int
language sql immutable set search_path = '' as 'select 4';

create domain hd_inventory.slug as text check (value ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
create table hd_inventory.areas (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  slug hd_inventory.slug unique not null,
  name text not null check (btrim(name) <> ''),
  time_zone text not null check (btrim(time_zone) <> ''),
  is_default boolean not null default false
);
create unique index one_default_area on hd_inventory.areas (is_default) where is_default;

create table hd_inventory.cuisines (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  slug hd_inventory.slug unique not null,
  label text not null check (length(label) between 1 and 12 and btrim(label) <> '')
);

create table hd_inventory.restaurants (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  area_id uuid not null references hd_inventory.areas,
  cuisine_id uuid not null references hd_inventory.cuisines,
  slug hd_inventory.slug not null,
  name text not null check (btrim(name) <> ''),
  address text not null check (btrim(address) <> ''),
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  contact_phone text, payout_account_ref text, terms_accepted_at timestamptz,
  status text not null default 'draft' check (status in ('draft','active','paused')),
  pilot_slot integer check (pilot_slot between 1 and hd_inventory.max_restaurants_per_area()),
  unique (area_id,slug),
  unique (area_id,pilot_slot),
  check ((status = 'active') = (pilot_slot is not null)),
  check (status <> 'active' or terms_accepted_at is not null)
);
create index restaurants_cuisine on hd_inventory.restaurants (cuisine_id);
create unique index pilot_cuisine on hd_inventory.restaurants (area_id,cuisine_id)
  where status = 'active';

-- R-5. Slot uniqueness makes concurrent allocations fail closed, even on a
-- stale snapshot. Slots are internal capacity tokens, never a public ranking.
create function hd_inventory.reserve_slot() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status <> 'active' then
    new.pilot_slot := null;
  elsif new.terms_accepted_at is null or new.terms_accepted_at > clock_timestamp() then
    raise exception 'Restaurant must accept terms before activation';
  elsif tg_op = 'UPDATE' and old.status = 'active' and old.area_id = new.area_id then
    new.pilot_slot := old.pilot_slot;
  else
    perform 1 from hd_inventory.areas where id = new.area_id for update;
    select n into new.pilot_slot
      from generate_series(1,hd_inventory.max_restaurants_per_area()) n
      where not exists (select from hd_inventory.restaurants r
                        where r.area_id = new.area_id and r.pilot_slot = n)
      order by n limit 1;
    if new.pilot_slot is null then raise exception 'Area has no available pilot slot'; end if;
  end if;
  return new;
end $$;
create trigger allocate_slot before insert or update on hd_inventory.restaurants
  for each row execute function hd_inventory.reserve_slot();

create table hd_inventory.drops (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  restaurant_id uuid not null references hd_inventory.restaurants,
  slug hd_inventory.slug not null unique,
  dish_key text not null check (btrim(dish_key) <> ''),
  status text not null default 'draft' check (status in ('draft','active','retired')),
  redirect_drop_id uuid references hd_inventory.drops,
  check (redirect_drop_id <> id)
);
create index drops_restaurant on hd_inventory.drops (restaurant_id);
create index drops_redirect on hd_inventory.drops (redirect_drop_id);

create table hd_inventory.drop_runs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  drop_id uuid not null references hd_inventory.drops,
  run_number integer not null check (run_number > 0),
  unique (drop_id,run_number),
  name text not null check (length(name) between 1 and 28 and btrim(name) <> ''
    and name !~ '[!$]' and name <> upper(name)
    and cardinality(regexp_split_to_array(btrim(name), '[[:space:]]+')) <= 4),
  short_name text check (length(short_name) between 1 and 10 and btrim(short_name) <> ''),
  description text not null check (length(description) between 1 and 120 and btrim(description) <> ''),
  includes text[] not null check (array_ndims(includes) = 1 and cardinality(includes) > 0
    and array_position(includes,null) is null and array_position(includes,'') is null),
  allergens text[] not null check (array_ndims(allergens) = 1 and cardinality(allergens) > 0
    and (allergens = array['None declared'] or
      allergens <@ array['milk','egg','wheat','soy','peanut','tree nut','fish','shellfish','sesame'])),
  price_cents integer not null check (price_cents between 500 and 20000 and price_cents % 100 = 0),
  quantity integer not null check (quantity between 5 and 500),
  paid_units integer not null default 0 check (paid_units >= 0),
  held_units integer not null default 0 check (held_units >= 0),
  constraint inventory_capacity check (paid_units + held_units <= quantity),
  max_units_per_phone integer not null default hd_inventory.max_units_per_phone()
    check (max_units_per_phone between 1 and hd_inventory.max_units_per_phone()),
  format text not null default 'pickup' check (format = 'pickup'),
  opens_at timestamptz not null, closes_at timestamptz not null,
  use_starts_at timestamptz not null, use_ends_at timestamptz not null,
  use_window_text text not null check (btrim(use_window_text) <> ''),
  prep_lead_minutes integer not null check (prep_lead_minutes >= 0),
  check (isfinite(opens_at) and isfinite(use_ends_at) and opens_at < closes_at
    and closes_at + make_interval(mins => prep_lead_minutes + hd_inventory.count_confirm_minutes())
        <= use_starts_at and use_starts_at < use_ends_at),
  video_url text, poster_url text not null check (btrim(poster_url) <> ''),
  cancelled_at timestamptz, first_sold_out_at timestamptz, final_count_sent_at timestamptz,
  offer_version uuid not null default gen_random_uuid(),
  confirmed_version uuid, confirmed_by text, confirmed_at timestamptz,
  confirmation_channel text, confirmation_caller text,
  check (case
    when confirmed_at is null then confirmation_channel is null and confirmation_caller is null
    when confirmation_channel = 'link' then confirmation_caller is null
    when confirmation_channel = 'phone' then nullif(btrim(confirmation_caller),'') is not null
    else false end),
  approved_version uuid, approved_by text, approved_at timestamptz,
  check ((confirmed_by is null) = (confirmed_at is null)
    and (confirmed_version is null) = (confirmed_at is null)
    and confirmed_version is not distinct from (case when confirmed_at is not null then offer_version end)),
  check ((approved_by is null) = (approved_at is null)
    and (approved_version is null) = (approved_at is null)
    and approved_version is not distinct from (case when approved_at is not null then offer_version end)
    and (approved_at is null or (confirmed_at is not null and approved_at >= confirmed_at
      and approved_by <> confirmed_by)))
);
create index run_schedule on hd_inventory.drop_runs (drop_id,closes_at)
  where approved_at is not null and cancelled_at is null;

-- Identity and timestamps are server-owned. R-8 fixes the restaurant, dish and link.
create function hd_inventory.touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.id <> old.id then raise exception 'Immutable id'; end if;
    if tg_table_name = 'drops' then
      if (new.restaurant_id,new.slug,new.dish_key) is distinct from
         (old.restaurant_id,old.slug,old.dish_key) then raise exception 'Create a new Drop'; end if;
    end if;
    new.created_at := old.created_at;
  else
    new.created_at := clock_timestamp();
  end if;
  new.updated_at := clock_timestamp();
  return new;
end $$;

-- #344 R-1/R-20/N-10. Isolated login-bound identity candidate. A distinct
-- authenticated database login binds to a stable application principal and
-- one decision scope. No role provisioning or API grants in this candidate.
-- The future trusted auth adapter must establish the corresponding identity;
-- client-set GUCs, SET ROLE, request actor strings and phone logs are not proof.
create table hd_inventory.approval_principals (
  login_oid oid primary key,
  login_name name not null unique,
  principal_id uuid not null,
  decision_role text not null check (decision_role in ('restaurant','founder')),
  restaurant_id uuid references hd_inventory.restaurants,
  valid_from timestamptz not null default clock_timestamp(),
  valid_until timestamptz not null check (isfinite(valid_until)),
  revoked_at timestamptz,
  check (valid_until > valid_from),
  check ((decision_role = 'restaurant') = (restaurant_id is not null))
);
alter table hd_inventory.approval_principals enable row level security;

create function hd_inventory.approval_actor(target_drop uuid, required_role text) returns uuid
language plpgsql volatile set search_path = '' as $$
declare actor uuid;
begin
  -- SECURITY DEFINER callers change current_user, but never session_user.
  -- Check both OID and name, so dropping/recreating a role does not inherit
  -- authority. Lock authority against concurrent revocation until commit.
  select p.principal_id into actor
  from hd_inventory.approval_principals p
  join pg_catalog.pg_roles l on l.oid = p.login_oid and l.rolname = p.login_name
  join hd_inventory.drops d on d.id = target_drop
  where l.rolname = session_user and l.rolcanlogin
    and p.decision_role = required_role
    and (required_role = 'founder' or p.restaurant_id = d.restaurant_id)
    and p.valid_from <= clock_timestamp() and clock_timestamp() < p.valid_until
    and p.revoked_at is null
  for share of p;
  if not found then raise exception 'No active approval authority for this offer'; end if;
  return actor;
end $$;

-- R-1/R-20. Decisions are separate, current-version and bound to the
-- independently authenticated session principal, including direct writes.
create function hd_inventory.guard_offer() returns trigger
language plpgsql set search_path = '' as $$
declare
  changed boolean;
  confirming boolean;
  approving boolean;
  at_time timestamptz := clock_timestamp();
begin
  if tg_op = 'INSERT' then
    if new.opens_at <= at_time then raise exception 'Opening must be in the future'; end if;
    if num_nonnulls(new.confirmed_at,new.confirmed_by,new.confirmed_version,new.confirmation_channel,new.confirmation_caller,
                    new.approved_at,new.approved_by,new.approved_version,new.cancelled_at) > 0
       or new.held_units <> 0 or new.paid_units <> 0 then
      raise exception 'New run must be an empty draft';
    end if;
    new.offer_version := gen_random_uuid();
    return new;
  end if;
  if (new.drop_id,new.run_number,new.offer_version,new.confirmed_at,new.approved_at)
    is distinct from (old.drop_id,old.run_number,old.offer_version,old.confirmed_at,old.approved_at)
    then raise exception 'Identity, version and decision times are immutable'; end if;
  if old.cancelled_at is not null and new.cancelled_at is distinct from old.cancelled_at
    then raise exception 'Cancellation is final'; end if;
  if new.cancelled_at is not null and old.cancelled_at is null then new.cancelled_at := at_time; end if;

  confirming := (new.confirmed_by,new.confirmed_version,new.confirmation_channel,new.confirmation_caller)
    is distinct from (old.confirmed_by,old.confirmed_version,old.confirmation_channel,old.confirmation_caller);
  approving := (new.approved_by,new.approved_version) is distinct from
               (old.approved_by,old.approved_version);
  changed := (new.name,new.short_name,new.description,new.includes,new.allergens,new.price_cents,
              new.format,new.opens_at,new.closes_at,new.use_starts_at,new.use_ends_at,
              new.use_window_text,new.prep_lead_minutes,new.video_url,new.poster_url)
    is distinct from
             (old.name,old.short_name,old.description,old.includes,old.allergens,old.price_cents,
              old.format,old.opens_at,old.closes_at,old.use_starts_at,old.use_ends_at,
              old.use_window_text,old.prep_lead_minutes,old.video_url,old.poster_url)
    or new.quantity > old.quantity or new.max_units_per_phone > old.max_units_per_phone;

  if changed or new.quantity <> old.quantity or new.max_units_per_phone <> old.max_units_per_phone then
    if new.cancelled_at is not null then raise exception 'Cancelled run is frozen'; end if;
    if old.approved_at is not null and old.opens_at <= at_time then
      if changed or new.max_units_per_phone <> old.max_units_per_phone then
        raise exception 'Opened offer is frozen';
      end if;
    elsif new.opens_at <= at_time then raise exception 'Reschedule in the future'; end if;
    if confirming or approving then raise exception 'Edit and approve separately'; end if;
    if changed then
      new.offer_version := gen_random_uuid();
      new.confirmation_channel := null; new.confirmation_caller := null;
      new.confirmed_at := null; new.confirmed_by := null; new.confirmed_version := null;
      new.approved_at := null; new.approved_by := null; new.approved_version := null;
    end if;
  end if;

  if confirming or approving then
    if new.cancelled_at is not null or old.approved_at is not null
      or nullif(btrim(new.video_url),'') is null then raise exception 'Run is not reviewable'; end if;
    if confirming then
      if approving or old.confirmed_at is not null or nullif(btrim(new.confirmed_by),'') is null
        or new.confirmed_version is distinct from old.offer_version then
        raise exception 'Restaurant must confirm the current version separately';
      end if;
      if new.confirmed_by is distinct from hd_inventory.approval_actor(old.drop_id,'restaurant')::text
        or new.confirmation_channel is distinct from 'link' or new.confirmation_caller is not null then
        raise exception 'Restaurant decision must use the verified principal and channel';
      end if;
      new.confirmed_at := clock_timestamp();
    else
      if old.confirmed_at is null or nullif(btrim(new.approved_by),'') is null
        or new.approved_version is distinct from old.offer_version then
        raise exception 'Founder needs a confirmed current version';
      end if;
      if new.approved_by is distinct from hd_inventory.approval_actor(old.drop_id,'founder')::text
        or new.approved_by = old.confirmed_by then
        raise exception 'Founder decision requires a distinct verified principal';
      end if;
      -- Serialize approvals at the parent. This write also detects conflicting
      -- approvals on repeatable-read snapshots. Re-check after waiting.
      update hd_inventory.drops set updated_at = clock_timestamp()
        where id = new.drop_id and status = 'active';
      if not found then raise exception 'Drop is not active'; end if;
      perform 1 from hd_inventory.restaurants r join hd_inventory.drops d on d.restaurant_id=r.id
        where d.id = new.drop_id and r.status='active' for update of r;
      if not found then raise exception 'Restaurant is not active'; end if;
      if exists (select from hd_inventory.drop_runs other
          where other.drop_id=new.drop_id and other.id<>old.id and other.approved_at is not null
            and other.cancelled_at is null and other.closes_at > clock_timestamp()) then
        raise exception 'Drop already has a scheduled or open run';
      end if;
      -- Authority can expire while waiting on the parent/restaurant locks.
      -- Capture the decision time first, then validate authority at a time
      -- no earlier than that stamp (the first check locked the authority row).
      new.approved_at := clock_timestamp();
      if new.approved_by is distinct from hd_inventory.approval_actor(old.drop_id,'founder')::text then
        raise exception 'Founder decision requires a distinct verified principal';
      end if;
    end if;
    if new.opens_at <= clock_timestamp() then raise exception 'Reschedule in the future'; end if;
  end if;
  if (new.paid_units > old.paid_units or new.held_units > old.held_units)
     and (old.approved_at is null or old.opens_at > at_time) then
    raise exception 'Cannot allocate against a draft or scheduled run';
  end if;
  if new.held_units > old.held_units and (new.cancelled_at is not null or old.closes_at <= at_time)
    then raise exception 'No new holds'; end if;
  return new;
end $$;
create trigger guard_offer before insert or update on hd_inventory.drop_runs
  for each row execute function hd_inventory.guard_offer();

-- Only these two narrow decision operations may be exposed to isolated
-- role fixtures. The version must come from the submitted interaction, never
-- from an implicit refresh. No actor, timestamp, channel or counter input.
create function hd_inventory.decide_offer(target_run uuid, submitted_version uuid, decision_role text) returns boolean
language plpgsql set search_path = '' as $$
declare offer hd_inventory.drop_runs%rowtype;
        actor uuid;
begin
  select * into offer from hd_inventory.drop_runs where id = target_run for update;
  if not found then raise exception 'Offer is not reviewable'; end if;
  actor := hd_inventory.approval_actor(offer.drop_id,decision_role);
  if submitted_version is distinct from offer.offer_version then
    raise exception 'Submitted offer version is stale';
  end if;
  if offer.cancelled_at is not null or offer.approved_at is not null then
    raise exception 'Run is not reviewable';
  end if;
  if decision_role = 'restaurant' then
    if offer.confirmed_at is not null then raise exception 'Offer already confirmed'; end if;
    update hd_inventory.drop_runs set confirmed_by=actor::text,
      confirmed_version=submitted_version,confirmation_channel='link' where id=target_run;
  elsif decision_role = 'founder' then
    if offer.confirmed_at is null then raise exception 'Founder needs a confirmed current version'; end if;
    if offer.confirmed_by=actor::text then raise exception 'Founder decision requires a distinct verified principal'; end if;
    update hd_inventory.drop_runs set approved_by=actor::text,approved_version=submitted_version where id=target_run;
  else
    raise exception 'Invalid decision role';
  end if;
  return true;
end $$;
create function hd_inventory.confirm_offer(target_run uuid, submitted_version uuid) returns boolean
language sql security definer set search_path = '' as $$
  select hd_inventory.decide_offer(target_run,submitted_version,'restaurant')
$$;
create function hd_inventory.authorize_offer(target_run uuid, submitted_version uuid) returns boolean
language sql security definer set search_path = '' as $$
  select hd_inventory.decide_offer(target_run,submitted_version,'founder')
$$;

-- O-9: retain both decisions across edits. Capture only offer data, no
-- restaurant contact details or payout references. No client writes here.
create table hd_inventory.audit (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  actor text not null,
  actor_login name not null,
  actor_role text not null,
  restaurant_id uuid not null,
  offer_version uuid not null,
  action text not null,
  target uuid not null,
  before_data jsonb not null,
  after_data jsonb not null
);
create index audit_history on hd_inventory.audit(target,created_at);

create function hd_inventory.audit_gate() returns trigger
language plpgsql set search_path = '' as $$
declare who text; decision text;
begin
  if new.confirmed_at is not null and old.confirmed_at is null then
    who := new.confirmed_by;
    decision := 'restaurant_confirmed';
  elsif new.approved_at is not null and old.approved_at is null then
    who := new.approved_by;
    decision := 'founder_approved';
  elsif old.confirmed_at is not null and new.confirmed_at is null then
    who := session_user;
    decision := 'offer_invalidated';
  else return null;
  end if;
  insert into hd_inventory.audit(actor,actor_login,actor_role,restaurant_id,offer_version,action,target,before_data,after_data)
    select who,session_user,
      case decision when 'restaurant_confirmed' then 'restaurant' when 'founder_approved' then 'founder' else 'editor' end,
      d.restaurant_id,case when decision='offer_invalidated' then old.offer_version else new.offer_version end,
      decision,new.id,to_jsonb(old),to_jsonb(new) from hd_inventory.drops d where d.id=new.drop_id;
  return null;
end $$;
create trigger audit_gate after update on hd_inventory.drop_runs
  for each row execute function hd_inventory.audit_gate();
alter table hd_inventory.audit enable row level security;

do $$
declare rel text;
begin
  foreach rel in array array['areas','cuisines','restaurants','drops','drop_runs'] loop
    execute format('alter table hd_inventory.%I enable row level security',rel);
    execute format('create trigger touch before insert or update on hd_inventory.%I
                    for each row execute function hd_inventory.touch()',rel);
  end loop;
end $$;
revoke all on all tables in schema hd_inventory from public, anon, authenticated, service_role;
revoke all on all functions in schema hd_inventory from public, anon, authenticated, service_role;
