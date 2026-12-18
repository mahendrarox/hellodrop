-- #296 RD-02 / #319 | v9 C-6–C-14,C-17,C-26–C-28,N-10.
-- Offline candidate only, after 001_inventory.sql, one transaction.
-- Refuse to adopt preexisting unaudited counters rather than invent orders.
do $$ begin
  if exists (select from hd_inventory.drop_runs where held_units<>0 or paid_units<>0)
    then raise exception 'Cannot adopt counters without a claim ledger'; end if;
end $$;

create table hd_inventory.checkout_settings (
  singleton boolean primary key default true check(singleton),
  test_checkout_enabled boolean not null default false,
  claims_paused boolean not null default false
);
insert into hd_inventory.checkout_settings default values;
create table hd_inventory.checkout_area_pauses (
  area_id uuid primary key references hd_inventory.areas
);
create table hd_inventory.checkout_run_pauses (
  run_id uuid primary key references hd_inventory.drop_runs
);
-- Pause changes serialize with hold admission, including inserts/removals.
create function hd_inventory.lock_checkout_settings() returns trigger
language plpgsql set search_path='' as $$
begin
  perform 1 from hd_inventory.checkout_settings where singleton for update;
  return null;
end $$;
create trigger pause_area_lock before insert or update or delete on hd_inventory.checkout_area_pauses
  for each statement execute function hd_inventory.lock_checkout_settings();
create trigger pause_run_lock before insert or update or delete on hd_inventory.checkout_run_pauses
  for each statement execute function hd_inventory.lock_checkout_settings();

create table hd_inventory.customers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  phone text unique not null check(phone ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'),
  phone_verified_at timestamptz
);
-- Browser IDs must come from a server-issued HttpOnly cookie, never request JSON.
-- This record is NOT a signed-in browser session or proof of phone ownership.
create table hd_inventory.checkout_browsers (
  id uuid primary key,
  created_at timestamptz not null default clock_timestamp()
);
create table hd_inventory.claims (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  run_id uuid not null references hd_inventory.drop_runs,
  offer_version uuid not null,
  customer_id uuid not null references hd_inventory.customers,
  browser_id uuid not null references hd_inventory.checkout_browsers,
  title text not null,
  units integer not null check(units between 1 and 4),
  unit_amount_cents integer not null check(unit_amount_cents>0),
  amount_cents integer generated always as (units*unit_amount_cents) stored,
  status text not null default 'held' check(status in ('held','paid','expired','refund_pending','refunded','used')),
  -- Distinguish expired holds from paid no-shows, and post-close refunds.
  capacity_committed boolean not null default false,
  hold_expires_at timestamptz not null,
  next_check_at timestamptz not null default (clock_timestamp()+interval '1 minute'),
  session_ref text unique check(session_ref ~ '^cs_test_[A-Za-z0-9_]+$'),
  payment_ref text unique check(payment_ref ~ '^pi_[A-Za-z0-9_]+$'),
  provider_completed_at timestamptz, paid_at timestamptz,
  pass_token text unique, pass_code text unique,
  -- These are fixed NULL until the server-side creator resolver is integrated.
  attributed_creator_id uuid, visit_id uuid, attribution_source text,
  refund_reason text,
  check (hold_expires_at > created_at),
  check ((payment_ref is null)=(provider_completed_at is null)),
  check ((payment_ref is null)=(paid_at is null)),
  check (not capacity_committed or payment_ref is not null),
  check (status not in ('paid','used') or (capacity_committed and pass_token is not null and pass_code is not null)),
  check (status<>'held' or (not capacity_committed and payment_ref is null and pass_token is null)),
  check ((pass_token is null)=(pass_code is null))
);
create unique index one_phone_hold on hd_inventory.claims(run_id,customer_id) where status='held';
create index claim_run on hd_inventory.claims(run_id);
create index claim_customer_time on hd_inventory.claims(customer_id,created_at);
create index claim_browser_time on hd_inventory.claims(browser_id,created_at);
create index claim_held_work on hd_inventory.claims(next_check_at,created_at) where status='held';

-- Deny arbitrary counter increments as well as decrements. Each claim
-- transition updates the run cache from actual rows in the same run lock.
create function hd_inventory.assert_ledger_counts() returns trigger
language plpgsql set search_path='' as $$
declare h int; p int;
begin
  select coalesce(sum(units) filter(where status='held'),0),
         coalesce(sum(units) filter(where capacity_committed),0)
    into h,p from hd_inventory.claims where run_id=new.id;
  if (new.held_units,new.paid_units) is distinct from (h,p) then
    raise exception 'Counters must match claim ledger'; end if;
  if tg_op='INSERT' then
    if new.first_sold_out_at is not null then raise exception 'Sold out timestamp is ledger owned'; end if;
  else
    if new.first_sold_out_at is distinct from old.first_sold_out_at
      then raise exception 'Sold out timestamp is ledger owned'; end if;
    if old.first_sold_out_at is null and p=new.quantity then new.first_sold_out_at:=clock_timestamp(); end if;
  end if;
  return new;
end $$;
create trigger z_ledger_counts before insert or update on hd_inventory.drop_runs
  for each row execute function hd_inventory.assert_ledger_counts();
create function hd_inventory.refresh_ledger_counts() returns trigger
language plpgsql set search_path='' as $$
begin
  update hd_inventory.drop_runs r set
    held_units=(select coalesce(sum(c.units),0) from hd_inventory.claims c where c.run_id=r.id and c.status='held'),
    paid_units=(select coalesce(sum(c.units),0) from hd_inventory.claims c where c.run_id=r.id and c.capacity_committed)
  where r.id=new.run_id;
  return null;
end $$;
create trigger refresh_ledger after insert or update on hd_inventory.claims
  for each row execute function hd_inventory.refresh_ledger_counts();

-- Ledger mutation is limited to reviewed commands. No delete or alteration of
-- the recorded price, owner, attribution, offer, quantity or provider binding.
create function hd_inventory.guard_claim() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op='DELETE' then raise exception 'Claim history cannot be deleted'; end if;
  if tg_op='INSERT' then
    if new.status<>'held' or new.session_ref is not null or new.payment_ref is not null
      then raise exception 'New claim must be a hold'; end if;
    return new;
  end if;
  if (new.id,new.run_id,new.offer_version,new.customer_id,new.browser_id,new.title,new.units,
      new.unit_amount_cents,new.created_at,new.hold_expires_at,new.attributed_creator_id,new.visit_id,new.attribution_source)
    is distinct from (old.id,old.run_id,old.offer_version,old.customer_id,old.browser_id,old.title,old.units,
      old.unit_amount_cents,old.created_at,old.hold_expires_at,old.attributed_creator_id,old.visit_id,old.attribution_source)
    then raise exception 'Immutable claim terms'; end if;
  if (old.session_ref is not null and new.session_ref is distinct from old.session_ref)
    or (old.payment_ref is not null and
      (new.payment_ref,new.provider_completed_at,new.paid_at) is distinct from (old.payment_ref,old.provider_completed_at,old.paid_at))
    or (old.pass_token is not null and (new.pass_token,new.pass_code) is distinct from (old.pass_token,old.pass_code))
    then raise exception 'Immutable provider or pass binding'; end if;
  if new.status<>old.status and not (
    (old.status='held' and new.status in ('paid','expired','refund_pending')) or
    (old.status='paid' and new.status in ('used','expired','refund_pending')) or
    (old.status='used' and new.status='refund_pending') or
    (old.status='expired' and old.payment_ref is not null and new.status='refund_pending') or
    (old.status='refund_pending' and new.status='refunded')
  ) then raise exception 'Invalid claim transition'; end if;
  new.updated_at:=clock_timestamp();
  return new;
end $$;
create trigger guard_claim before insert or update or delete on hd_inventory.claims
  for each row execute function hd_inventory.guard_claim();

create function hd_inventory.audit_claim() returns trigger
language plpgsql set search_path='' as $$
declare action_name text; prev jsonb:='{}'::jsonb;
begin
  if tg_op='INSERT' then action_name:='claim_held';
  else
    if (new.status,new.session_ref) is not distinct from (old.status,old.session_ref) then return null; end if;
    action_name:=case when new.status<>old.status then 'claim_'||new.status else 'checkout_session_bound' end;
    prev:=jsonb_build_object('status',old.status,'units',old.units,'amount_cents',old.amount_cents);
  end if;
  insert into hd_inventory.audit(actor,action,target,decision_version,before_data,after_data)
    values(case when tg_op='INSERT' then 'checkout_boundary' else 'provider_boundary' end,
      action_name,new.id,new.offer_version,prev,jsonb_build_object('status',new.status,'run_id',new.run_id,
      'units',new.units,'amount_cents',new.amount_cents,'provider_completed_at',new.provider_completed_at,
      'refund_reason',new.refund_reason));
  return null;
end $$;
create trigger claim_audit after insert or update on hd_inventory.claims
  for each row execute function hd_inventory.audit_claim();

-- A minimal internal projection; no phone, customer id, pass secrets or raw row.
create type hd_inventory.checkout_claim as (
  id uuid,run_id uuid,offer_version uuid,title text,units int,unit_amount_cents int,
  amount_cents int,status text,created_at timestamptz,hold_expires_at timestamptz,
  session_ref text,payment_ref text,cancelled boolean
);
create function hd_inventory.checkout_snapshot(p_claim uuid) returns hd_inventory.checkout_claim
language sql stable set search_path='' as $$
  select c.id,c.run_id,c.offer_version,c.title,c.units,c.unit_amount_cents,c.amount_cents,c.status,
    c.created_at,c.hold_expires_at,c.session_ref,c.payment_ref,(r.cancelled_at is not null)
    from hd_inventory.claims c join hd_inventory.drop_runs r on c.run_id=r.id where c.id=p_claim
$$;

-- Trusted buyer boundary; the typed number is NOT a verified identity.
create function hd_inventory.take_hold(p_run uuid,p_version uuid,p_phone text,p_browser uuid,p_units int)
returns hd_inventory.checkout_claim language plpgsql security definer set search_path='' as $$
declare r hd_inventory.drop_runs%rowtype; c hd_inventory.claims%rowtype;
  cust uuid; ar uuid; cfg hd_inventory.checkout_settings%rowtype; t timestamptz; bought int; claim_id uuid;
begin
  if p_browser is null or p_phone is null or p_phone !~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'
    or p_units is null or p_units not between 1 and 4 then raise exception 'Invalid checkout input'; end if;
  select * into strict cfg from hd_inventory.checkout_settings where singleton for share;
  select * into strict r from hd_inventory.drop_runs where id=p_run for update;
  if p_version is distinct from r.offer_version then raise exception 'Offer changed'; end if;
  select d.restaurant_id into strict claim_id from hd_inventory.drops d where d.id=r.drop_id;
  select area_id into strict ar from hd_inventory.restaurants where id=claim_id;
  -- Shared browser and phone locks serialize rate limits even across runs.
  insert into hd_inventory.checkout_browsers(id) values(p_browser) on conflict do nothing;
  perform 1 from hd_inventory.checkout_browsers where id=p_browser for update;
  insert into hd_inventory.customers(phone) values(p_phone) on conflict do nothing;
  select id into strict cust from hd_inventory.customers where phone=p_phone for update;
  select * into c from hd_inventory.claims where run_id=p_run and customer_id=cust and status='held';
  t:=clock_timestamp();
  if found then
    if c.browser_id<>p_browser then raise exception 'Checkout already open in another browser'; end if;
    if c.units<>p_units then raise exception 'Existing hold has a different quantity'; end if;
    return hd_inventory.checkout_snapshot(c.id);
  end if;
  if not cfg.test_checkout_enabled or cfg.claims_paused
    or exists(select from hd_inventory.checkout_area_pauses where area_id=ar)
    or exists(select from hd_inventory.checkout_run_pauses where run_id=p_run)
    then raise exception 'Checkout disabled or paused'; end if;
  if r.approved_at is null or r.approved_version is distinct from r.offer_version
    or r.cancelled_at is not null or t<r.opens_at or t>=r.closes_at then raise exception 'Run not open'; end if;
  select coalesce(sum(units),0) into bought from hd_inventory.claims
    where run_id=p_run and customer_id=cust and (status='held' or capacity_committed);
  if bought+p_units>r.max_units_per_phone then raise exception 'Phone limit'; end if;
  if r.quantity-r.held_units-r.paid_units<p_units then raise exception 'Insufficient inventory'; end if;
  if (select count(*) from hd_inventory.claims where browser_id=p_browser and created_at>t-interval '10 minutes')>=3
    or (select count(*) from hd_inventory.claims where customer_id=cust and created_at>t-interval '10 minutes')>=3
    then raise exception 'Hold rate limit'; end if;
  insert into hd_inventory.claims(run_id,offer_version,customer_id,browser_id,title,units,unit_amount_cents,created_at,hold_expires_at)
    values(p_run,p_version,cust,p_browser,r.name,p_units,r.price_cents,t,date_trunc('second',t)+interval '5 minutes') returning id into claim_id;
  return hd_inventory.checkout_snapshot(claim_id);
end $$;

-- Only the trusted, test-mode Stripe adapter may call these commands. All
-- money-sensitive values are checked against the immutable claim and session.
create function hd_inventory.bind_checkout_session(p_claim uuid,p_run uuid,p_version uuid,p_session text,p_amount int)
returns hd_inventory.checkout_claim language plpgsql security definer set search_path='' as $$
declare c hd_inventory.claims%rowtype;
begin
  perform 1 from hd_inventory.drop_runs r join hd_inventory.claims q on q.run_id=r.id where q.id=p_claim for update of r;
  select * into strict c from hd_inventory.claims where id=p_claim for update;
  if p_run is distinct from c.run_id or p_version is distinct from c.offer_version
    or p_amount is distinct from c.amount_cents or p_session is null or p_session !~ '^cs_test_[A-Za-z0-9_]+$'
    or (c.session_ref is not null and c.session_ref<>p_session) then raise exception 'Provider binding mismatch'; end if;
  if c.session_ref is null then
    if c.status<>'held' then raise exception 'Claim no longer held'; end if;
    update hd_inventory.claims set session_ref=p_session,next_check_at=least(hold_expires_at,created_at+interval '2 minutes') where id=p_claim;
  end if;
  return hd_inventory.checkout_snapshot(p_claim);
end $$;

-- Caller MUST verify actual Stripe evidence, not browser-supplied status.
-- Unknown/processing never invokes a state transition. Failed card attempts
-- are not terminal; only an expired, definitively unpayable session qualifies.
create function hd_inventory.resolve_checkout(p_claim uuid,p_run uuid,p_version uuid,p_session text,p_amount int,
  p_outcome text,p_payment text default null,p_completed timestamptz default null)
returns hd_inventory.checkout_claim language plpgsql security definer set search_path='' as $$
declare c hd_inventory.claims%rowtype; r hd_inventory.drop_runs%rowtype; reason text; t timestamptz;
begin
  perform hd_inventory.bind_checkout_session(p_claim,p_run,p_version,p_session,p_amount);
  select * into strict c from hd_inventory.claims where id=p_claim for update;
  select * into strict r from hd_inventory.drop_runs where id=c.run_id for update;
  t:=clock_timestamp();
  if p_outcome is null or p_outcome not in ('paid','expired') then raise exception 'Unknown provider outcome'; end if;
  if p_outcome='expired' then
    if p_payment is not null or p_completed is not null then raise exception 'Inconsistent expiry evidence'; end if;
    if c.status='held' then update hd_inventory.claims set status='expired' where id=p_claim;
    elsif c.status<>'expired' or c.payment_ref is not null then raise exception 'Conflicting terminal outcome'; end if;
  else
    if p_payment is null or p_payment !~ '^pi_[A-Za-z0-9_]+$' or p_completed is null or not isfinite(p_completed)
      or p_completed<date_trunc('second',c.created_at) or p_completed>t then raise exception 'Invalid payment evidence'; end if;
    if c.payment_ref is not null then
      if c.payment_ref<>p_payment then raise exception 'Conflicting paid session'; end if;
      return hd_inventory.checkout_snapshot(p_claim);
    end if;
    if c.status<>'held' then raise exception 'Payment conflicts with terminal expiry; reconcile'; end if;
    reason:=case when r.cancelled_at is not null then 'run_cancelled'
      when t>=r.use_ends_at then 'discovered_after_pickup'
      when p_completed>=c.hold_expires_at then 'paid_after_hold'
      -- C-19 needs restaurant capacity confirmation; keep this slice fail-closed
      -- as an explicit operational exception, not an issued pass.
      when r.final_count_sent_at is not null then 'late_final_count_review' end;
    if reason='late_final_count_review' then raise exception 'Late final count requires reconciliation'; end if;
    update hd_inventory.claims set payment_ref=p_payment,provider_completed_at=p_completed,paid_at=t,
      status=case when reason is null then 'paid' else 'refund_pending' end,
      capacity_committed=(reason is null),
      pass_token=case when reason is null then replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','') end,
      pass_code=case when reason is null then upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)) end,
      refund_reason=reason where id=p_claim;
  end if;
  return hd_inventory.checkout_snapshot(p_claim);
end $$;

-- Worker recovery reads a bounded batch of claims. No buyer access or PII.
create function hd_inventory.checkout_work(p_limit int default 50)
returns setof hd_inventory.checkout_claim language sql stable security definer set search_path='' as $$
 select (hd_inventory.checkout_snapshot(c.id)).* from hd_inventory.claims c
 join hd_inventory.drop_runs r on r.id=c.run_id
 where c.status='held' and c.next_check_at<=clock_timestamp()
 order by c.next_check_at,c.created_at,c.id limit greatest(0,least(coalesce(p_limit,50),100))
$$;

-- A failed/unresolved check is due again next minute, without starving
-- newer work. An external scheduler and alert delivery are release gates.
create function hd_inventory.defer_checkout_check(p_claim uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform 1 from hd_inventory.drop_runs r join hd_inventory.claims c on c.run_id=r.id where c.id=p_claim for update of r;
  update hd_inventory.claims set next_check_at=clock_timestamp()+interval '1 minute'
    where id=p_claim and status='held';
end $$;

do $$ declare rel text; begin
  foreach rel in array array['checkout_settings','checkout_area_pauses','checkout_run_pauses','customers','checkout_browsers','claims'] loop
    execute format('alter table hd_inventory.%I enable row level security',rel);
  end loop;
end $$;
revoke all on all tables in schema hd_inventory from public,anon,authenticated,service_role;
revoke all on all functions in schema hd_inventory from public,anon,authenticated,service_role;
