-- #319 | C-6–C-12/C-27/O-10. Offline test-checkout candidate, after 001 only.
-- This is deliberately outside hosted migrations. No live payment operation.
-- Existing counts cannot be silently adopted without a claim ledger.
do $$ begin
  if exists (select from hd_inventory.drop_runs where held_units<>0 or paid_units<>0) then
    raise exception 'Existing inventory requires reconciliation before ledger adoption';
  end if;
end $$;

create table hd_inventory.checkout_control (
  singleton boolean primary key default true check (singleton),
  test_enabled boolean not null default false,
  paused boolean not null default true,
  paused_areas uuid[] not null default '{}',
  paused_runs uuid[] not null default '{}',
  check (array_position(paused_areas,null) is null and array_position(paused_runs,null) is null)
);
insert into hd_inventory.checkout_control default values;

create table hd_inventory.claims (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references hd_inventory.drop_runs,
  phone text not null check (phone ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'),
  browser_hash text not null check (browser_hash ~ '^[0-9a-f]{64}$'),
  units integer not null check (units between 1 and 4),
  name text not null,
  unit_cents integer not null check (unit_cents between 500 and 20000 and unit_cents % 100=0),
  offer_version uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  hold_expires_at timestamptz not null,
  state text not null default 'held' check (state in ('held','paid','expired')),
  provider_paid_at timestamptz,
  test_session_id text unique check (test_session_id ~ '^cs_test_[A-Za-z0-9]+$'),
  checkout_url text,
  check (test_session_id is not null or checkout_url is null),
  check ((state='paid')=(provider_paid_at is not null)),
  check (state<>'paid' or test_session_id is not null),
  check (checkout_url is null or checkout_url ~ '^https://checkout[.]stripe[.]com/[cg]/pay/cs_test_[A-Za-z0-9]+([?#].*)?$'),
  check (hold_expires_at > created_at)
);
create unique index one_active_phone_checkout on hd_inventory.claims(run_id,phone) where state='held';
create index claims_phone_rate on hd_inventory.claims(phone,created_at);
create index claims_browser_rate on hd_inventory.claims(browser_hash,created_at);
create index claims_recovery on hd_inventory.claims(hold_expires_at) where state='held';
create table hd_inventory.checkout_attempts (
  browser_hash text not null,
  request_id uuid not null,
  claim_id uuid not null references hd_inventory.claims,
  requested_units integer not null check (requested_units between 1 and 4),
  primary key(browser_hash,request_id)
);

-- Counters are a cached projection of the claim ledger. Paid rows support
-- the per-phone limit in fixtures; only #320 may expose a verified payment
-- transition and #321 must extend the projection for refunds/redemption.
create function hd_inventory.guard_ledger_counts() returns trigger
language plpgsql set search_path='' as $$
declare held int;
        paid int;
begin
  select coalesce(sum(units) filter(where state='held'),0)::int,
         coalesce(sum(units) filter(where state='paid'),0)::int into held,paid
    from hd_inventory.claims where run_id=new.id;
  if new.held_units<>held or new.paid_units<>paid then
    raise exception 'Inventory counters must match the claim ledger';
  end if;
  return new;
end $$;
create trigger guard_ledger_counts before insert or update on hd_inventory.drop_runs
  for each row execute function hd_inventory.guard_ledger_counts();

-- All writes use the run lock before mutating the ledger. The trigger derives
-- both counters in the same transaction, including privileged synthetic tests.
create function hd_inventory.refresh_claim_counts() returns trigger
language plpgsql set search_path='' as $$
begin
  update hd_inventory.drop_runs set
    held_units=(select coalesce(sum(units),0)::int from hd_inventory.claims where run_id=new.run_id and state='held'),
    paid_units=(select coalesce(sum(units),0)::int from hd_inventory.claims where run_id=new.run_id and state='paid')
  where id=new.run_id;
  return null;
end $$;
create trigger refresh_claim_counts after insert or update of state on hd_inventory.claims
  for each row execute function hd_inventory.refresh_claim_counts();

create function hd_inventory.checkout_claim(c hd_inventory.claims) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('id',c.id,'name',c.name,'unitCents',c.unit_cents,'units',c.units,
    'createdAt',c.created_at,'expiresAt',c.hold_expires_at,'sessionId',c.test_session_id,'url',c.checkout_url)
$$;

-- Only a future trusted server adapter can supply an authenticated browser
-- token hash. Never make this callable by a browser, anon or service_role.
-- Phone and browser locks serialize rate limits across runs, followed by the
-- run lock for capacity. Lock order is fixed everywhere this operation runs.
create function hd_inventory.reserve_test_hold(target_run uuid, phone_number text,
  browser_token_hash text, request_key uuid, requested_units int) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  gate hd_inventory.checkout_control%rowtype;
  offer hd_inventory.drop_runs%rowtype;
  existing hd_inventory.claims%rowtype;
  attempt hd_inventory.checkout_attempts%rowtype;
  used int;
  now_at timestamptz;
  run_area uuid;
  restaurant_active boolean;
  drop_active boolean;
begin
  if target_run is null or request_key is null or phone_number is null
    or phone_number !~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'
    or browser_token_hash is null or browser_token_hash !~ '^[0-9a-f]{64}$'
    or requested_units is null or requested_units not between 1 and 4 then
    raise exception 'Invalid reservation input';
  end if;
  select * into gate from hd_inventory.checkout_control where singleton for share;
  if not found or not gate.test_enabled then raise exception 'Test checkout disabled'; end if;
  perform pg_advisory_xact_lock(31901,hashtext(phone_number));
  perform pg_advisory_xact_lock(31902,hashtext(browser_token_hash));
  select * into offer from hd_inventory.drop_runs where id=target_run for update;
  if not found or offer.cancelled_at is not null then raise exception 'Run not available'; end if;
  select r.area_id,r.status='active',d.status='active' into run_area,restaurant_active,drop_active
    from hd_inventory.drops d join hd_inventory.restaurants r on d.restaurant_id=r.id where d.id=offer.drop_id for share of d,r;
  if not found or not restaurant_active or not drop_active then raise exception 'Run not available'; end if;
  now_at := clock_timestamp();
  select * into attempt from hd_inventory.checkout_attempts a
    where a.browser_hash=browser_token_hash and a.request_id=request_key;
  if found then
    select * into existing from hd_inventory.claims where id=attempt.claim_id;
    if existing.run_id<>target_run or existing.phone<>phone_number or attempt.requested_units<>requested_units then
      raise exception 'Reservation retry conflicts with original request';
    end if;
    if existing.state<>'held' or existing.hold_expires_at<=now_at then raise exception 'Reservation awaiting resolution or ended'; end if;
    return hd_inventory.checkout_claim(existing);
  end if;
  select * into existing from hd_inventory.claims where run_id=target_run and phone=phone_number and state='held';
  if found then
    if existing.browser_hash<>browser_token_hash or existing.hold_expires_at<=now_at then
      raise exception 'Checkout already open for this number';
    end if;
    insert into hd_inventory.checkout_attempts values(browser_token_hash,request_key,existing.id,requested_units);
    return hd_inventory.checkout_claim(existing);
  end if;
  if gate.paused or target_run=any(gate.paused_runs) or run_area=any(gate.paused_areas) then raise exception 'Claims paused'; end if;
  if offer.approved_at is null or offer.approved_version is distinct from offer.offer_version
    or offer.opens_at>now_at or offer.closes_at<=now_at then raise exception 'Run not live'; end if;
  if (select count(*) from hd_inventory.claims where phone=phone_number and created_at>now_at-interval '10 minutes')>=3
    or (select count(*) from hd_inventory.claims where browser_hash=browser_token_hash and created_at>now_at-interval '10 minutes')>=3
    then raise exception 'Reservation rate limited'; end if;
  select coalesce(sum(units),0)::int into used from hd_inventory.claims where run_id=target_run and phone=phone_number and state in ('held','paid');
  if used+requested_units>offer.max_units_per_phone then raise exception 'Phone limit exceeded'; end if;
  if offer.held_units+offer.paid_units+requested_units>offer.quantity then raise exception 'No free units'; end if;
  insert into hd_inventory.claims(run_id,phone,browser_hash,units,name,unit_cents,offer_version,created_at,hold_expires_at)
    values(target_run,phone_number,browser_token_hash,requested_units,offer.name,offer.price_cents,offer.offer_version,now_at,now_at+interval '5 minutes')
    returning * into existing;
  insert into hd_inventory.checkout_attempts values(browser_token_hash,request_key,existing.id,requested_units);
  return hd_inventory.checkout_claim(existing);
end $$;

-- Worker only. Identity and price are already fixed in the hold; a retry
-- can record the same Stripe session, never replace it with a different one.
create function hd_inventory.attach_test_session(claim_id uuid, session_ref text, url text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c hd_inventory.claims%rowtype;
begin
  select * into c from hd_inventory.claims where id=claim_id for update;
  if not found or c.state<>'held' then raise exception 'Claim not held'; end if;
  if session_ref is null or session_ref !~ '^cs_test_[A-Za-z0-9]+$'
    or (url is not null and url !~ '^https://checkout[.]stripe[.]com/[cg]/pay/cs_test_[A-Za-z0-9]+([?#].*)?$') then raise exception 'Invalid test session'; end if;
  if c.test_session_id is not null and (c.test_session_id<>session_ref
    or (c.checkout_url is not null and url is not null and c.checkout_url<>url)) then
    raise exception 'Claim already has a different session';
  end if;
  update hd_inventory.claims set test_session_id=session_ref,checkout_url=coalesce(c.checkout_url,url) where id=claim_id returning * into c;
  return hd_inventory.checkout_claim(c)||jsonb_build_object('cancelled',
    (select cancelled_at is not null from hd_inventory.drop_runs where id=c.run_id));
end $$;

-- Trusted recovery worker may release only after the provider has confirmed
-- terminal UNPAID expiry. Time alone never releases a claim. Paid and ambiguous
-- sessions stay held for #320 fulfilment/refund/reconciliation.
create function hd_inventory.release_expired_test_session(claim_id uuid, session_ref text) returns boolean
language plpgsql security definer set search_path='' as $$
declare c hd_inventory.claims%rowtype;
begin
  select * into c from hd_inventory.claims where id=claim_id;
  if not found then raise exception 'Claim not found'; end if;
  perform 1 from hd_inventory.drop_runs where id=c.run_id for update;
  select * into c from hd_inventory.claims where id=claim_id for update;
  if c.test_session_id is null or c.test_session_id is distinct from session_ref then raise exception 'Session mismatch'; end if;
  if c.state='expired' then return false; end if;
  if c.state<>'held' then raise exception 'Claim is not an unpaid hold'; end if;
  update hd_inventory.claims set state='expired' where id=claim_id;
  return true;
end $$;

create function hd_inventory.test_recovery_candidates() returns setof jsonb
language sql security definer set search_path='' as $$
  select hd_inventory.checkout_claim(c)||jsonb_build_object('cancelled',r.cancelled_at is not null) from hd_inventory.claims c join hd_inventory.drop_runs r on r.id=c.run_id
  where c.state='held' and (c.hold_expires_at<=clock_timestamp() or r.cancelled_at is not null
    or (c.test_session_id is null and c.created_at<=clock_timestamp()-interval '1 minute'))
  order by c.hold_expires_at,c.id limit 100
$$;

-- No production grants; fixture caller/worker roles are granted individual
-- operations only by tests. No browser/browser API access or generic writes.
alter table hd_inventory.checkout_control enable row level security;
alter table hd_inventory.claims enable row level security;
alter table hd_inventory.checkout_attempts enable row level security;
revoke all on all tables in schema hd_inventory from public,anon,authenticated,service_role;
revoke all on all functions in schema hd_inventory from public,anon,authenticated,service_role;
