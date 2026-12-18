-- #320 | v9 C-13–C-15,C-19,C-24,C-28,X-1–X-6,X-11–X-13,X-24–X-27.
-- Offline candidate, apply after 002 in one transaction. Never invent historical snapshots.
do $$ begin
  if exists(select from hd_inventory.claims) then
    raise exception 'Existing claims require an audited snapshot migration';
  end if;
end $$;

create table hd_inventory.pass_terms (
  claim_id uuid primary key references hd_inventory.claims,
  restaurant_name text not null, address text not null,
  drop_slug text not null, time_zone text not null,
  pickup_start timestamptz not null, pickup_end timestamptz not null
);
create function hd_inventory.snapshot_pass_terms() returns trigger
language plpgsql set search_path='' as $$
begin
  insert into hd_inventory.pass_terms
    select new.id,s.name,s.address,d.slug,a.time_zone,r.use_starts_at,r.use_ends_at
    from hd_inventory.drop_runs r join hd_inventory.drops d on d.id=r.drop_id
    join hd_inventory.restaurants s on s.id=d.restaurant_id
    join hd_inventory.areas a on a.id=s.area_id where r.id=new.run_id;
  if not found then raise exception 'Pass terms missing'; end if;
  return null;
end $$;
create trigger pass_terms_snapshot after insert on hd_inventory.claims
  for each row execute function hd_inventory.snapshot_pass_terms();
create function hd_inventory.freeze_pass_terms() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Immutable pass terms'; end $$;
create trigger freeze_pass_terms before update or delete on hd_inventory.pass_terms
  for each row execute function hd_inventory.freeze_pass_terms();

-- The bearer link is a single-purchase capability, never an identity/session.
create type hd_inventory.private_pass as (
  restaurant_name text,address text,drop_name text,units int,amount_cents int,
  pickup_start timestamptz,pickup_end timestamptz,time_zone text,
  state text,pass_code text,drop_slug text
);
create function hd_inventory.read_private_pass(p_token text)
returns setof hd_inventory.private_pass language sql stable security definer set search_path='' as $$
  select t.restaurant_name,t.address,c.title,c.units,c.amount_cents,
    t.pickup_start,t.pickup_end,t.time_zone,
    case when c.status='paid' and r.cancelled_at is not null then 'cancelled'
         when c.status='paid' and clock_timestamp()>=t.pickup_end then 'expired'
         else c.status end,
    case when c.status='paid' and r.cancelled_at is null and clock_timestamp()<t.pickup_end
      then c.pass_code end,t.drop_slug
  from hd_inventory.claims c join hd_inventory.pass_terms t on t.claim_id=c.id
  join hd_inventory.drop_runs r on r.id=c.run_id
  where p_token ~ '^[0-9a-f]{64}$' and c.pass_token=p_token
$$;

-- Explicit server-owned browser ID and a separately verified session capability.
-- Token digest (SHA-256 of 256-bit random secret), not a pass token or phone.
create table hd_inventory.pass_browser_sessions (
  token_hash text primary key check(token_hash ~ '^[0-9a-f]{64}$'),
  browser_id uuid not null references hd_inventory.checkout_browsers,
  customer_id uuid not null references hd_inventory.customers,
  signed_in_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default (clock_timestamp()+interval '30 days'),
  revoked_at timestamptz
);
create table hd_inventory.pass_otp_challenges (
  id uuid primary key,
  browser_id uuid not null references hd_inventory.checkout_browsers,
  phone text not null check(phone ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'),
  code_hash text not null check(code_hash ~ '^[0-9a-f]{64}$'),
  issued_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default (clock_timestamp()+interval '10 minutes'),
  attempts int not null default 0 check(attempts between 0 and 5),
  consumed_at timestamptz
);
-- Only the future trusted OTP adapter may issue these challenges. The local
-- adapter has a synthetic outbox; no phone/code is exposed by a customer route.
create function hd_inventory.begin_pass_otp(p_id uuid,p_browser uuid,p_phone text,p_hash text)
returns void language plpgsql security definer set search_path='' as $$
begin
  insert into hd_inventory.checkout_browsers(id) values(p_browser) on conflict do nothing;
  perform 1 from hd_inventory.checkout_browsers where id=p_browser for update;
  -- Lock by phone even when no customer row exists; bound across browsers.
  perform pg_advisory_xact_lock(hashtextextended(p_phone, 320));
  if (select count(*) from hd_inventory.pass_otp_challenges where
      browser_id=p_browser and issued_at>clock_timestamp()-interval '10 minutes')>=3
    or (select count(*) from hd_inventory.pass_otp_challenges where
      phone=p_phone and issued_at>clock_timestamp()-interval '10 minutes')>=3
    then raise exception 'OTP rate limit'; end if;
  update hd_inventory.pass_otp_challenges set consumed_at=clock_timestamp()
    where browser_id=p_browser and consumed_at is null;
  insert into hd_inventory.pass_otp_challenges(id,browser_id,phone,code_hash)
    values(p_id,p_browser,p_phone,p_hash);
end $$;
create function hd_inventory.finish_pass_otp(p_id uuid,p_browser uuid,p_hash text,p_session_hash text)
returns boolean language plpgsql security definer set search_path='' as $$
declare c hd_inventory.pass_otp_challenges%rowtype; cust uuid;
begin
  select * into c from hd_inventory.pass_otp_challenges where id=p_id and browser_id=p_browser for update;
  if not found or c.consumed_at is not null or c.expires_at<=clock_timestamp() or c.attempts>=5 then return false; end if;
  update hd_inventory.pass_otp_challenges set attempts=attempts+1 where id=p_id;
  if p_hash is distinct from c.code_hash then return false; end if;
  update hd_inventory.pass_otp_challenges set consumed_at=clock_timestamp() where id=p_id;
  select id into cust from hd_inventory.customers where phone=c.phone;
  if not found then return false; end if;
  update hd_inventory.customers set phone_verified_at=clock_timestamp() where id=cust;
  update hd_inventory.pass_browser_sessions set revoked_at=clock_timestamp()
    where browser_id=p_browser and revoked_at is null;
  insert into hd_inventory.pass_browser_sessions(token_hash,browser_id,customer_id)
    values(p_session_hash,p_browser,cust);
  return true;
end $$;
create function hd_inventory.sign_out_pass_browser(p_browser uuid,p_session_hash text)
returns void language sql security definer set search_path='' as $$
  update hd_inventory.pass_browser_sessions set revoked_at=clock_timestamp()
    where browser_id=p_browser and token_hash=p_session_hash and revoked_at is null
$$;
create function hd_inventory.list_private_passes(p_browser uuid,p_session_hash text default null)
returns table(token text,drop_name text,restaurant_name text,units int,pickup_start timestamptz,state text)
language sql stable security definer set search_path='' as $$
  select c.pass_token,p.drop_name,p.restaurant_name,p.units,p.pickup_start,p.state
  from hd_inventory.claims c cross join lateral hd_inventory.read_private_pass(c.pass_token) p
  where c.browser_id=p_browser or exists(select from hd_inventory.pass_browser_sessions s
    where s.browser_id=p_browser and s.token_hash=p_session_hash and s.customer_id=c.customer_id
      and s.revoked_at is null and s.expires_at>clock_timestamp())
  order by case when p.state='paid' then 0 else 1 end,
    case when p.state='paid' then p.pickup_start end,
    case when p.state<>'paid' then p.pickup_start end desc,c.id
$$;

-- Paid transition and delivery outbox are atomic. All sends are simulated.
create table hd_inventory.pass_delivery (
  claim_id uuid primary key references hd_inventory.claims,
  state text not null default 'pending' check(state in ('pending','sent','alert','cancelled')),
  next_at timestamptz not null default clock_timestamp()
);
create table hd_inventory.pass_delivery_attempts (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references hd_inventory.pass_delivery,
  attempt_no int not null check(attempt_no between 1 and 4),
  channel text not null check(channel in ('sms','email')),
  created_at timestamptz not null default clock_timestamp(),
  lease_until timestamptz not null default (clock_timestamp()+interval '1 minute'),
  outcome text check(outcome in ('simulated_sent','simulated_failed','unavailable')),
  finished_at timestamptz,
  unique(claim_id,attempt_no)
);
create function hd_inventory.queue_pass_delivery() returns trigger language plpgsql set search_path='' as $$
begin
  if new.status='paid' and old.status<>'paid' then
    insert into hd_inventory.pass_delivery(claim_id) values(new.id) on conflict do nothing;
  elsif new.status<>'paid' then
    update hd_inventory.pass_delivery set state='cancelled' where claim_id=new.id and state='pending';
  end if;
  return null;
end $$;
create trigger queue_pass after update on hd_inventory.claims
  for each row execute function hd_inventory.queue_pass_delivery();
create function hd_inventory.lease_pass_delivery()
returns table(attempt_id uuid,channel text,token text)
language plpgsql security definer set search_path='' as $$
declare j hd_inventory.pass_delivery%rowtype; a hd_inventory.pass_delivery_attempts%rowtype; n int;
begin
  -- No delivery after a cancellation, expiry, or refund.
  update hd_inventory.pass_delivery d set state='cancelled'
    where d.state='pending' and exists(select from hd_inventory.claims c
      join hd_inventory.drop_runs r on r.id=c.run_id where c.id=d.claim_id
      and (c.status<>'paid' or r.cancelled_at is not null or clock_timestamp()>=r.use_ends_at));
  select * into j from hd_inventory.pass_delivery d where d.state='pending' and d.next_at<=clock_timestamp()
    and not exists(select from hd_inventory.pass_delivery_attempts x where x.claim_id=d.claim_id
      and x.outcome is null and x.lease_until>clock_timestamp())
    order by d.next_at,d.claim_id limit 1 for update skip locked;
  if not found then return; end if;
  select * into a from hd_inventory.pass_delivery_attempts x where x.claim_id=j.claim_id
    and x.outcome is null for update;
  if found then
    update hd_inventory.pass_delivery_attempts set lease_until=clock_timestamp()+interval '1 minute' where id=a.id;
  else
    select count(*)::int+1 into n from hd_inventory.pass_delivery_attempts x where x.claim_id=j.claim_id;
    insert into hd_inventory.pass_delivery_attempts(claim_id,attempt_no,channel)
      values(j.claim_id,n,case when n<=3 then 'sms' else 'email' end) returning * into a;
  end if;
  return query select a.id,a.channel,c.pass_token from hd_inventory.claims c where c.id=j.claim_id;
end $$;
create function hd_inventory.finish_pass_delivery(p_attempt uuid,p_outcome text)
returns void language plpgsql security definer set search_path='' as $$
declare a hd_inventory.pass_delivery_attempts%rowtype; j hd_inventory.pass_delivery%rowtype;
begin
  if p_outcome is null or p_outcome not in ('simulated_sent','simulated_failed','unavailable') then
    raise exception 'Simulation only'; end if;
  select * into strict a from hd_inventory.pass_delivery_attempts where id=p_attempt;
  select * into strict j from hd_inventory.pass_delivery where claim_id=a.claim_id for update;
  select * into strict a from hd_inventory.pass_delivery_attempts where id=p_attempt for update;
  if a.outcome is not null then return; end if;
  update hd_inventory.pass_delivery_attempts set outcome=p_outcome,finished_at=clock_timestamp() where id=p_attempt;
  if j.state<>'pending' then return; end if;
  update hd_inventory.pass_delivery set state=case when p_outcome='simulated_sent' then 'sent'
    when a.attempt_no=4 then 'alert' else 'pending' end,
    next_at=clock_timestamp()+case when a.attempt_no<3 then interval '5 minutes' else interval '0' end
    where claim_id=a.claim_id;
end $$;

-- A verified on-time payment discovered after final count is retained durably.
-- Inventory remains held, with no valid pass, until restaurant confirmation.
create table hd_inventory.late_paid_review (
  claim_id uuid primary key references hd_inventory.claims,
  payment_ref text unique not null,completed_at timestamptz not null,
  observed_at timestamptz not null default clock_timestamp(),
  resolution text check(resolution in ('accepted','refund_required')),
  resolved_at timestamptz,confirmation_ref text
);

create or replace function hd_inventory.guard_claim() returns trigger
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
    (old.status='expired' and new.status='refund_pending' and new.payment_ref is not null and new.refund_reason is not null) or
    (old.status='refund_pending' and new.status='refunded')
  ) then raise exception 'Invalid claim transition'; end if;
  new.updated_at:=clock_timestamp();
  return new;
end $$;

create or replace function hd_inventory.resolve_checkout(p_claim uuid,p_run uuid,p_version uuid,p_session text,p_amount int,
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
    -- Old expiry events must never erase recorded money or late-count evidence.
    if c.status='held' and not exists(select from hd_inventory.late_paid_review where claim_id=p_claim) then
      update hd_inventory.claims set status='expired' where id=p_claim;
    end if;
  else
    if p_payment is null or p_payment !~ '^pi_[A-Za-z0-9_]+$' or p_completed is null or not isfinite(p_completed)
      or p_completed<date_trunc('second',c.created_at) or p_completed>t then raise exception 'Invalid payment evidence'; end if;
    -- Serialize assignment of a provider payment across the claims and review ledgers.
    perform pg_advisory_xact_lock(hashtextextended(p_payment,321));
    if exists(select from hd_inventory.claims x where x.payment_ref=p_payment and x.id<>p_claim)
      or exists(select from hd_inventory.late_paid_review x where x.payment_ref=p_payment and x.claim_id<>p_claim)
      then raise exception 'Payment belongs to another claim'; end if;
    if c.payment_ref is not null then
      if c.payment_ref<>p_payment or c.provider_completed_at<>p_completed then raise exception 'Conflicting paid session'; end if;
      return hd_inventory.checkout_snapshot(p_claim);
    end if;
    if exists(select from hd_inventory.late_paid_review where claim_id=p_claim
      and (payment_ref<>p_payment or completed_at<>p_completed)) then raise exception 'Conflicting review evidence'; end if;
    if c.status not in ('held','expired') then raise exception 'Unexpected payment state'; end if;
    reason:=case when c.status='expired' then 'paid_after_confirmed_expiry'
      when r.cancelled_at is not null then 'run_cancelled'
      when t>=r.use_ends_at then 'discovered_after_pickup'
      when p_completed>=c.hold_expires_at then 'paid_after_hold'
      -- C-19 needs restaurant capacity confirmation; keep this slice fail-closed
      -- as an explicit operational exception, not an issued pass.
      when r.final_count_sent_at is not null then 'late_final_count_review' end;
    if reason='late_final_count_review' then
      insert into hd_inventory.late_paid_review(claim_id,payment_ref,completed_at)
        values(p_claim,p_payment,p_completed) on conflict(claim_id) do nothing;
      return hd_inventory.checkout_snapshot(p_claim);
    end if;
    update hd_inventory.late_paid_review set resolution='refund_required',resolved_at=t
      where claim_id=p_claim and resolution is null;
    update hd_inventory.claims set payment_ref=p_payment,provider_completed_at=p_completed,paid_at=t,
      status=case when reason is null then 'paid' else 'refund_pending' end,
      capacity_committed=(reason is null),
      pass_token=case when reason is null then replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','') end,
      pass_code=case when reason is null then upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)) end,
      refund_reason=reason where id=p_claim;
  end if;
  return hd_inventory.checkout_snapshot(p_claim);
end $$;


-- Only a future verified restaurant/admin adapter may call this. Record a
-- durable confirmation reference; the public browser cannot make this decision.
create function hd_inventory.resolve_late_paid(p_claim uuid,p_accept boolean,p_confirmation text)
returns hd_inventory.checkout_claim language plpgsql security definer set search_path='' as $$
declare c hd_inventory.claims%rowtype; r hd_inventory.drop_runs%rowtype; v hd_inventory.late_paid_review%rowtype; accept boolean;
begin
  perform 1 from hd_inventory.drop_runs rr join hd_inventory.claims cc on cc.run_id=rr.id where cc.id=p_claim for update of rr;
  select * into strict c from hd_inventory.claims where id=p_claim for update;
  select * into strict r from hd_inventory.drop_runs where id=c.run_id;
  select * into strict v from hd_inventory.late_paid_review where claim_id=p_claim for update;
  if v.resolution is not null then return hd_inventory.checkout_snapshot(p_claim); end if;
  if p_accept is null or nullif(btrim(p_confirmation),'') is null or c.status<>'held' then raise exception 'Review proof required'; end if;
  accept:=p_accept and r.cancelled_at is null and clock_timestamp()<r.use_ends_at;
  update hd_inventory.claims set payment_ref=v.payment_ref,provider_completed_at=v.completed_at,paid_at=clock_timestamp(),
    status=case when accept then 'paid' else 'refund_pending' end,capacity_committed=accept,
    pass_token=case when accept then replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','') end,
    pass_code=case when accept then upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)) end,
    refund_reason=case when not accept then 'late_count_not_confirmed' end where id=p_claim;
  update hd_inventory.late_paid_review set resolution=case when accept then 'accepted' else 'refund_required' end,
    resolved_at=clock_timestamp(),confirmation_ref=p_confirmation where claim_id=p_claim;
  return hd_inventory.checkout_snapshot(p_claim);
end $$;

do $$ declare rel text; begin
  foreach rel in array array['pass_terms','pass_browser_sessions','pass_otp_challenges','pass_delivery',
    'pass_delivery_attempts','late_paid_review'] loop
    execute format('alter table hd_inventory.%I enable row level security',rel);
  end loop;
end $$;
revoke all on all tables in schema hd_inventory from public,anon,authenticated,service_role;
revoke all on all functions in schema hd_inventory from public,anon,authenticated,service_role;
