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
  confirmed_ticket_id uuid,
  confirmation_channel text, confirmation_caller text,
  check (case
    when confirmed_at is null then confirmation_channel is null and confirmation_caller is null
    when confirmation_channel = 'link' then confirmation_caller is null
    when confirmation_channel = 'phone' then nullif(btrim(confirmation_caller),'') is not null
    else false end),
  approved_version uuid, approved_by text, approved_at timestamptz,
  approved_ticket_id uuid,
  check ((confirmed_by is null) = (confirmed_at is null)
    and (confirmed_version is null) = (confirmed_at is null)
    and (confirmed_ticket_id is null) = (confirmed_at is null)
    and confirmed_version is not distinct from (case when confirmed_at is not null then offer_version end)),
  check ((approved_by is null) = (approved_at is null)
    and (approved_version is null) = (approved_at is null)
    and (approved_ticket_id is null) = (approved_at is null)
    and approved_version is not distinct from (case when approved_at is not null then offer_version end)
    and (approved_at is null or (confirmed_at is not null and approved_at >= confirmed_at
      and approved_by <> confirmed_by)))
);
create index run_schedule on hd_inventory.drop_runs (drop_id,closes_at)
  where approved_at is not null and cancelled_at is null;

-- #344: private authority is provisioned separately by a privileged operator.
-- Stable UUID = canonical verified auth subject, not an editable display name,
-- email, user_metadata, caller name or a role asserted in a form.
create table hd_inventory.approval_authorities (
  id uuid primary key default gen_random_uuid(),
  principal_id uuid not null,
  gate text not null check (gate in ('restaurant','founder')),
  restaurant_id uuid references hd_inventory.restaurants,
  valid_from timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  check ((gate = 'restaurant') = (restaurant_id is not null)),
  check (isfinite(valid_from) and isfinite(expires_at) and valid_from < expires_at)
);
create index approval_authority_lookup
  on hd_inventory.approval_authorities(principal_id,gate,restaurant_id)
  where revoked_at is null;

-- Only the trusted authentication bridge may record a confirmed provider
-- session. Registration is NOT a login endpoint. The hosted bridge and
-- separate narrowly granted connection roles belong to #296 RD-03.
create table hd_inventory.verified_gate_sessions (
  id uuid primary key,
  principal_id uuid not null,
  verified_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  check (isfinite(expires_at) and expires_at > verified_at)
);

-- One use, one role, one run, one exact version. Raw bearer never stored,
-- audited or returned to a public route. Only its SHA-256 digest is stored.
create table hd_inventory.approval_tickets (
  id uuid primary key default gen_random_uuid(),
  token_digest bytea unique not null check (octet_length(token_digest)=32),
  authority_id uuid not null references hd_inventory.approval_authorities,
  session_id uuid not null references hd_inventory.verified_gate_sessions,
  principal_id uuid not null,
  gate text not null check (gate in ('restaurant','founder')),
  restaurant_id uuid not null references hd_inventory.restaurants,
  run_id uuid not null references hd_inventory.drop_runs,
  offer_version uuid not null,
  issued_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  consumed_tx bigint,
  check (isfinite(expires_at) and expires_at > issued_at),
  check ((consumed_at is null) = (consumed_tx is null))
);
create index approval_tickets_run on hd_inventory.approval_tickets(run_id);
alter table hd_inventory.drop_runs
  add foreign key (confirmed_ticket_id) references hd_inventory.approval_tickets,
  add foreign key (approved_ticket_id) references hd_inventory.approval_tickets;
alter table hd_inventory.approval_authorities enable row level security;
alter table hd_inventory.verified_gate_sessions enable row level security;
alter table hd_inventory.approval_tickets enable row level security;

-- Trusted verifier-only surface. Never grant these functions to anon,
-- authenticated, service_role, the decision executor, or a browser.
create function hd_inventory.record_verified_gate_session(
  p_session_id uuid, p_verified_principal uuid, p_expires_at timestamptz
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_session_id is null or p_verified_principal is null or p_expires_at is null
     or not isfinite(p_expires_at) or p_expires_at <= clock_timestamp() then
    raise exception 'Invalid verified session';
  end if;
  insert into hd_inventory.verified_gate_sessions(id,principal_id,expires_at)
    values(p_session_id,p_verified_principal,p_expires_at)
    on conflict (id) do update set verified_at=clock_timestamp(),expires_at=excluded.expires_at
       where hd_inventory.verified_gate_sessions.principal_id=excluded.principal_id
         and hd_inventory.verified_gate_sessions.revoked_at is null;
  if not found then raise exception 'Verified session is revoked or belongs to another principal'; end if;
end $$;

create function hd_inventory.revoke_verified_gate_session(p_session_id uuid) returns void
language sql security definer set search_path = '' as $$
  update hd_inventory.verified_gate_sessions set revoked_at=clock_timestamp()
    where id=p_session_id and revoked_at is null
$$;

-- Caller passes a provider session identifier ONLY after the trusted bridge
-- independently verifies it. A request parameter must never supply this
-- identifier unchecked. Session and authority are locked in common order
-- with consumption so concurrent revocation is serialized.
create function hd_inventory.issue_gate_ticket(
  p_verified_session uuid, p_run uuid, p_version uuid, p_gate text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  v_run hd_inventory.drop_runs%rowtype;
  v_session hd_inventory.verified_gate_sessions%rowtype;
  v_authority hd_inventory.approval_authorities%rowtype;
  v_restaurant uuid;
  v_token text;
  v_deadline timestamptz;
begin
  if p_gate is null or p_gate not in ('restaurant','founder') then
    raise exception 'Invalid gate';
  end if;
  select * into v_run from hd_inventory.drop_runs where id=p_run for update;
  if not found or v_run.offer_version is distinct from p_version then
    raise exception 'Stale or unknown offer version';
  end if;
  if v_run.cancelled_at is not null or v_run.opens_at <= clock_timestamp() then
    raise exception 'Run is not reviewable';
  end if;
  select restaurant_id into strict v_restaurant from hd_inventory.drops where id=v_run.drop_id;
  select * into v_session from hd_inventory.verified_gate_sessions
    where id=p_verified_session for update;
  if not found or v_session.revoked_at is not null or v_session.expires_at <= clock_timestamp() then
    raise exception 'Verified session is missing, expired or revoked';
  end if;
  select * into v_authority from hd_inventory.approval_authorities
    where principal_id=v_session.principal_id and gate=p_gate
      and restaurant_id is not distinct from (case when p_gate='restaurant' then v_restaurant end)
      and revoked_at is null and valid_from <= clock_timestamp() and expires_at > clock_timestamp()
    order by expires_at desc,id limit 1 for update;
  if not found then raise exception 'No active authority for gate and restaurant'; end if;
  if p_gate='founder' and (v_run.confirmed_at is null or v_run.confirmed_version is distinct from p_version) then
    raise exception 'Founder needs a confirmed current version';
  end if;
  v_deadline := least(clock_timestamp()+interval '5 minutes',v_session.expires_at,
                      v_authority.expires_at,v_run.opens_at);
  if v_deadline <= clock_timestamp() then raise exception 'Approval authority expired'; end if;
  v_token := replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','');
  insert into hd_inventory.approval_tickets(
    token_digest,authority_id,session_id,principal_id,gate,restaurant_id,run_id,offer_version,expires_at)
    values(sha256(convert_to(v_token,'UTF8')),v_authority.id,v_session.id,v_session.principal_id,
           p_gate,v_restaurant,p_run,p_version,v_deadline);
  return v_token;
end $$;

-- This private entry point accepts only the bearer plus the version/action
-- submitted with the decision, NEVER a caller-supplied actor, role claim,
-- channel or caller name. The issuer and executor are different capabilities.
-- The transaction-bound consumption marker is checked by guard_offer;
-- a failed UPDATE rolls it back, so a failed decision does not consume a ticket.
create function hd_inventory.decide_offer(
  p_token text, p_run uuid, p_version uuid, p_gate text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_run hd_inventory.drop_runs%rowtype;
  v_ticket hd_inventory.approval_tickets%rowtype;
  v_session hd_inventory.verified_gate_sessions%rowtype;
  v_authority hd_inventory.approval_authorities%rowtype;
  v_restaurant uuid;
  v_now timestamptz;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'Invalid approval ticket'; end if;
  select * into v_run from hd_inventory.drop_runs where id=p_run for update;
  if not found or v_run.offer_version is distinct from p_version then raise exception 'Stale or unknown offer version'; end if;
  select restaurant_id into strict v_restaurant from hd_inventory.drops where id=v_run.drop_id;
  select * into v_ticket from hd_inventory.approval_tickets
    where token_digest=sha256(convert_to(p_token,'UTF8')) for update;
  if not found or v_ticket.run_id is distinct from p_run or v_ticket.offer_version is distinct from p_version
    or v_ticket.gate is distinct from p_gate or v_ticket.restaurant_id is distinct from v_restaurant
    or v_ticket.consumed_at is not null then raise exception 'Invalid or consumed approval ticket'; end if;
  select * into strict v_session from hd_inventory.verified_gate_sessions where id=v_ticket.session_id for update;
  select * into strict v_authority from hd_inventory.approval_authorities where id=v_ticket.authority_id for update;
  v_now := clock_timestamp();
  if v_ticket.expires_at <= v_now or v_session.revoked_at is not null or v_session.expires_at <= v_now
    or v_session.principal_id <> v_ticket.principal_id
    or v_authority.revoked_at is not null or v_authority.valid_from > v_now or v_authority.expires_at <= v_now
    or v_authority.principal_id <> v_ticket.principal_id or v_authority.gate <> v_ticket.gate
    or v_authority.restaurant_id is distinct from (case when p_gate='restaurant' then v_restaurant end) then
      raise exception 'Approval authority or session expired, revoked or invalid';
  end if;
  if v_run.cancelled_at is not null or v_run.opens_at <= v_now then raise exception 'Run is not reviewable'; end if;
  if p_gate='founder' and v_run.confirmed_by=v_ticket.principal_id::text then
    raise exception 'Restaurant and founder must be distinct principals';
  end if;
  update hd_inventory.approval_tickets set consumed_at=v_now,consumed_tx=txid_current() where id=v_ticket.id;
  if p_gate='restaurant' then
    if v_run.confirmed_at is not null then raise exception 'Restaurant has already confirmed this version'; end if;
    update hd_inventory.drop_runs set confirmed_ticket_id=v_ticket.id,
      confirmed_by=v_ticket.principal_id::text,confirmed_version=p_version,
      confirmation_channel='link',confirmation_caller=null where id=p_run;
  elsif p_gate='founder' then
    if v_run.approved_at is not null then raise exception 'Founder has already approved this version'; end if;
    update hd_inventory.drop_runs set approved_ticket_id=v_ticket.id,
      approved_by=v_ticket.principal_id::text,approved_version=p_version where id=p_run;
  else raise exception 'Invalid gate';
  end if;
end $$;

-- A direct mutation of decision fields is not a decision. Only a ticket
-- consumed for this exact transition in this transaction can stamp the row.
create function hd_inventory.require_decision_ticket(
  p_ticket uuid,p_run uuid,p_version uuid,p_gate text,p_actor text,p_restaurant uuid
) returns void language plpgsql set search_path = '' as $$
begin
  if not exists (select from hd_inventory.approval_tickets t
    join hd_inventory.approval_authorities a on a.id=t.authority_id
    join hd_inventory.verified_gate_sessions s on s.id=t.session_id
    where t.id=p_ticket and t.run_id=p_run and t.offer_version=p_version
      and t.gate=p_gate and t.principal_id::text=p_actor and t.restaurant_id=p_restaurant
      and t.consumed_at is not null and t.consumed_tx=txid_current()
      and t.expires_at > clock_timestamp() and s.revoked_at is null and s.expires_at > clock_timestamp()
      and s.principal_id=t.principal_id and a.revoked_at is null
      and a.valid_from <= clock_timestamp() and a.expires_at > clock_timestamp()
      and a.principal_id=t.principal_id and a.gate=t.gate
      and a.restaurant_id is not distinct from (case when t.gate='restaurant' then t.restaurant_id end)) then
    raise exception 'Approval requires a current verified decision ticket';
  end if;
end $$;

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

-- R-1/R-20. Only the private, ticket-validated decision boundary stamps
-- verified actors. No browser grants, hosted integration or automatic publish.
create function hd_inventory.guard_offer() returns trigger
language plpgsql set search_path = '' as $$
declare
  changed boolean;
  confirming boolean;
  approving boolean;
  at_time timestamptz := clock_timestamp();
  v_restaurant uuid;
begin
  if tg_op = 'INSERT' then
    if new.opens_at <= at_time then raise exception 'Opening must be in the future'; end if;
    if num_nonnulls(new.confirmed_at,new.confirmed_by,new.confirmed_version,new.confirmation_channel,new.confirmation_caller,
                    new.approved_at,new.approved_by,new.approved_version,new.confirmed_ticket_id,new.approved_ticket_id,new.cancelled_at) > 0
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

  confirming := (new.confirmed_by,new.confirmed_version,new.confirmation_channel,new.confirmation_caller,new.confirmed_ticket_id)
    is distinct from (old.confirmed_by,old.confirmed_version,old.confirmation_channel,old.confirmation_caller,old.confirmed_ticket_id);
  approving := (new.approved_by,new.approved_version,new.approved_ticket_id) is distinct from
               (old.approved_by,old.approved_version,old.approved_ticket_id);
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
      new.confirmed_at := null; new.confirmed_by := null; new.confirmed_version := null; new.confirmed_ticket_id := null;
      new.approved_at := null; new.approved_by := null; new.approved_version := null; new.approved_ticket_id := null;
    end if;
  end if;

  if confirming or approving then
    select restaurant_id into strict v_restaurant from hd_inventory.drops where id=new.drop_id;
    if new.cancelled_at is not null or old.approved_at is not null
      or nullif(btrim(new.video_url),'') is null then raise exception 'Run is not reviewable'; end if;
    if confirming then
      if approving or old.confirmed_at is not null or nullif(btrim(new.confirmed_by),'') is null
        or new.confirmed_version is distinct from old.offer_version then
        raise exception 'Restaurant must confirm the current version separately';
      end if;
      perform hd_inventory.require_decision_ticket(new.confirmed_ticket_id,new.id,new.offer_version,
        'restaurant',new.confirmed_by,v_restaurant);
      if new.confirmation_channel is distinct from 'link' or new.confirmation_caller is not null then
        raise exception 'Confirmation channel must come from the verified interaction';
      end if;
      new.confirmed_at := clock_timestamp();
    else
      if old.confirmed_at is null or nullif(btrim(new.approved_by),'') is null
        or new.approved_version is distinct from old.offer_version then
        raise exception 'Founder needs a confirmed current version';
      end if;
      if new.approved_by = old.confirmed_by then
        raise exception 'Restaurant and founder must be distinct principals';
      end if;
      perform hd_inventory.require_decision_ticket(new.approved_ticket_id,new.id,new.offer_version,
        'founder',new.approved_by,v_restaurant);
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
      -- The parent/seller locks may have waited past the ticket deadline.
      perform hd_inventory.require_decision_ticket(new.approved_ticket_id,new.id,new.offer_version,
        'founder',new.approved_by,v_restaurant);
      new.approved_at := clock_timestamp();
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

-- O-9: retain both decisions across edits. Capture only offer data, no
-- restaurant contact details or payout references. No client writes here.
create table hd_inventory.audit (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  actor text not null,
  action text not null,
  target uuid not null,
  gate_role text, restaurant_scope uuid, decision_version uuid, decision_channel text,
  decision_ticket_id uuid, authority_id uuid, verified_session_id uuid,
  before_data jsonb not null,
  after_data jsonb not null
);
create index audit_history on hd_inventory.audit(target,created_at);

create function hd_inventory.audit_gate() returns trigger
language plpgsql set search_path = '' as $$
declare who text; decision text; v_ticket hd_inventory.approval_tickets%rowtype;
begin
  if new.confirmed_at is not null and old.confirmed_at is null then
    who := new.confirmed_by;
    decision := 'restaurant_confirmed';
    select * into strict v_ticket from hd_inventory.approval_tickets where id=new.confirmed_ticket_id;
  elsif new.approved_at is not null and old.approved_at is null then
    who := new.approved_by;
    decision := 'founder_approved';
    select * into strict v_ticket from hd_inventory.approval_tickets where id=new.approved_ticket_id;
  elsif old.confirmed_at is not null and new.confirmed_at is null then
    who := current_user;
    decision := 'offer_invalidated';
  else return null;
  end if;
  insert into hd_inventory.audit(actor,action,target,gate_role,restaurant_scope,decision_version,
    decision_channel,decision_ticket_id,authority_id,verified_session_id,before_data,after_data)
    values(who,decision,new.id,v_ticket.gate,v_ticket.restaurant_id,
      case when decision='offer_invalidated' then old.offer_version else v_ticket.offer_version end,
      case when decision='restaurant_confirmed' then 'link' when decision='founder_approved' then 'authenticated' end,
      v_ticket.id,v_ticket.authority_id,v_ticket.session_id,to_jsonb(old),to_jsonb(new));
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
