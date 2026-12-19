-- #320 review candidate only. Apply after 002 in a disposable database.
-- Trusted test worker functions; no grants, live jobs, messages or refunds.
alter table hd_inventory.claims
  drop constraint claims_state_check,
  drop constraint claims_check1,
  drop constraint claims_check2,
  add constraint claims_state_check check (state in ('held','paid','expired','refund_pending')),
  add constraint claims_paid_time check ((state in ('paid','refund_pending'))=(provider_paid_at is not null)),
  add constraint claims_paid_ref check (state not in ('paid','refund_pending') or test_session_id is not null);

create table hd_inventory.payment_inbox (
  event_id text primary key check (event_id ~ '^evt_[A-Za-z0-9_]+$'),
  evidence jsonb not null,
  received_at timestamptz not null default clock_timestamp(),
  result text not null default 'pending'
    check (result in ('pending','fulfilled','refund_pending','ignored','incident'))
);
create table hd_inventory.payment_incidents (
  incident_key text primary key,
  reason text not null,
  created_at timestamptz not null default clock_timestamp()
);
create table hd_inventory.test_payments (
  session_id text primary key check (session_id ~ '^cs_test_[A-Za-z0-9]+$'),
  intent_id text unique not null check (intent_id ~ '^pi_[A-Za-z0-9_]+$'),
  claim_id uuid references hd_inventory.claims,
  amount_cents int not null check (amount_cents>0),
  currency text not null check (currency ~ '^[a-z]{3}$'),
  completed_at timestamptz not null,
  outcome text not null check (outcome in ('paid','refund_pending'))
);
-- Durable full-refund obligations, NOT completed refunds. #321 owns execution.
create table hd_inventory.test_refund_obligations (
  session_id text primary key references hd_inventory.test_payments,
  reason text not null,
  requested_at timestamptz not null default clock_timestamp()
);
create table hd_inventory.private_passes (
  claim_id uuid primary key references hd_inventory.claims,
  token text unique not null default replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),
  text_code text unique not null default upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),
  snapshot jsonb not null,
  issued_at timestamptz not null default clock_timestamp()
);
create table hd_inventory.pass_delivery_jobs (
  claim_id uuid primary key references hd_inventory.private_passes,
  provider_email text,
  next_at timestamptz not null default clock_timestamp(),
  step int not null default 0 check (step between 0 and 4),
  result text not null default 'pending' check (result in ('pending','sent','failed')),
  lease_until timestamptz,
  lease_id uuid
);
create table hd_inventory.pass_delivery_attempts (
  claim_id uuid not null references hd_inventory.pass_delivery_jobs,
  step int not null,
  attempt_id uuid unique not null default gen_random_uuid(),
  channel text not null check (channel in ('sms','email')),
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  succeeded boolean,
  primary key(claim_id,step)
);
create table hd_inventory.test_final_counts (
  run_id uuid primary key references hd_inventory.drop_runs,
  initial_units int not null,
  current_units int not null,
  unresolved_units int not null,
  recorded_at timestamptz not null default clock_timestamp()
);
create table hd_inventory.test_count_adjustments (
  claim_id uuid primary key references hd_inventory.claims,
  run_id uuid not null references hd_inventory.test_final_counts,
  units int not null,
  created_at timestamptz not null default clock_timestamp()
);

-- Acknowledge only after this durable commit; processing is independently retryable.
-- A matching duplicate is accepted, conflicting content is not silently discarded.
create function hd_inventory.enqueue_test_payment(e jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare k text := e->>'id'; saved jsonb;
begin
  if k is null or e->>'livemode' is distinct from 'false' then raise exception 'Invalid test evidence'; end if;
  insert into hd_inventory.payment_inbox(event_id,evidence) values(k,e) on conflict do nothing;
  select evidence into saved from hd_inventory.payment_inbox where event_id=k;
  if saved is distinct from e then raise exception 'Conflicting event evidence'; end if;
  return k;
end $$;

create function hd_inventory.process_test_payment(k text) returns text
language plpgsql security definer set search_path='' as $$
declare inbox hd_inventory.payment_inbox%rowtype; e jsonb; c hd_inventory.claims%rowtype;
  r hd_inventory.drop_runs%rowtype; previous hd_inventory.test_payments%rowtype;
  claim_ref uuid; session_ref text; intent_ref text; paid_at timestamptz; amount int; currency_code text;
  outcome text; reason text; decision_time timestamptz; rest_name text; rest_address text; zone_name text;
begin
  select * into inbox from hd_inventory.payment_inbox where event_id=k for update;
  if not found then raise exception 'Event not found'; end if;
  if inbox.result<>'pending' then return inbox.result; end if;
  e:=inbox.evidence;
  if e->>'kind'='notice' then outcome:='ignored';
  elsif e->>'kind' is distinct from 'paid' then
    outcome:='incident'; reason:='Unresolved or malformed test payment evidence';
  else
    session_ref:=e->>'sessionId'; intent_ref:=e->>'intentId'; currency_code:=e->>'currency';
    begin
      claim_ref:=(e->>'claimId')::uuid; paid_at:=(e->>'completedAt')::timestamptz; amount:=(e->>'amountCents')::int;
    exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
      outcome:='incident'; reason:='Malformed confirmed payment';
    end;
    if outcome is null and (session_ref is null or session_ref !~ '^cs_test_[A-Za-z0-9]+$'
      or intent_ref is null or intent_ref !~ '^pi_[A-Za-z0-9_]+$' or amount is null or amount<=0
      or currency_code is null or currency_code !~ '^[a-z]{3}$' or paid_at is null or not isfinite(paid_at)
      or paid_at>clock_timestamp()+interval '1 second') then
      outcome:='incident'; reason:='Missing trustworthy payment details';
    end if;
    if outcome is null then
      -- Serialize even orphaned payments and a reused payment intent, then lock run before claim.
      perform pg_advisory_xact_lock(32001,hashtext(session_ref));
      perform pg_advisory_xact_lock(32002,hashtext(intent_ref));
      select * into previous from hd_inventory.test_payments where session_id=session_ref or intent_id=intent_ref
        order by session_id limit 1;
      if found then
        if previous.session_id=session_ref and previous.intent_id=intent_ref
          and (previous.claim_id is not distinct from claim_ref or (previous.claim_id is null and not exists(select from hd_inventory.claims where id=claim_ref)))
          and previous.amount_cents=amount and previous.currency=currency_code and previous.completed_at=paid_at then
          outcome:=case previous.outcome when 'paid' then 'fulfilled' else 'refund_pending' end;
        else outcome:='incident'; reason:='Conflicting payment identity or amount'; end if;
      else
        select * into c from hd_inventory.claims where id=claim_ref;
        if found then
          select * into r from hd_inventory.drop_runs where id=c.run_id for update;
          select * into c from hd_inventory.claims where id=claim_ref for update;
        end if;
        decision_time:=clock_timestamp();
        if c.id is null then reason:='No matching claim';
        elsif c.test_session_id is distinct from session_ref and c.test_session_id is not null then reason:='Different session on claim';
        elsif exists (select from hd_inventory.claims where test_session_id=session_ref and id<>c.id) then reason:='Session belongs to another claim';
        elsif c.state<>'held' then reason:='Claim already resolved';
        elsif amount<>c.unit_cents*c.units or currency_code<>'usd' then reason:='Amount or currency mismatch';
        elsif paid_at+interval '1 second'<=c.created_at then reason:='Payment predates claim';
        elsif r.cancelled_at is not null then reason:='Run cancelled';
        elsif decision_time>=r.use_ends_at then reason:='Pickup ended before discovery';
        elsif paid_at>=c.hold_expires_at then reason:='Payment after hold deadline';
        elsif paid_at+interval '1 second'>c.hold_expires_at then
          -- Stripe event creation has seconds precision. Do not guess at a boundary.
          outcome:='incident'; reason:='Payment timing overlaps hold deadline; reconcile';
        end if;
        if outcome is null then
          if reason is null then
            insert into hd_inventory.test_payments values(session_ref,intent_ref,c.id,amount,currency_code,paid_at,'paid');
            update hd_inventory.claims set state='paid',provider_paid_at=paid_at,test_session_id=session_ref where id=c.id;
            select s.name,s.address,a.time_zone into rest_name,rest_address,zone_name from hd_inventory.drops d
              join hd_inventory.restaurants s on s.id=d.restaurant_id join hd_inventory.areas a on a.id=s.area_id where d.id=r.drop_id;
            insert into hd_inventory.private_passes(claim_id,snapshot) values(c.id,jsonb_build_object(
              'restaurant',rest_name,'address',rest_address,'drop',c.name,'units',c.units,'unitCents',c.unit_cents,
              'pickupStart',r.use_starts_at,'pickupEnd',r.use_ends_at,'timeZone',zone_name,'pickupWindow',r.use_window_text));
            insert into hd_inventory.pass_delivery_jobs(claim_id,provider_email) values(c.id,nullif(e->>'email',''));
            if exists(select from hd_inventory.test_final_counts where run_id=r.id) then
              insert into hd_inventory.test_count_adjustments(claim_id,run_id,units) values(c.id,r.id,c.units);
              update hd_inventory.test_final_counts set current_units=current_units+c.units where run_id=r.id;
              insert into hd_inventory.payment_incidents values('count:'||c.id,'Late timely payment: restaurant phone confirmation required',clock_timestamp()) on conflict do nothing;
            end if;
            outcome:='fulfilled';
          else
            insert into hd_inventory.test_payments values(session_ref,intent_ref,c.id,amount,currency_code,paid_at,'refund_pending');
            insert into hd_inventory.test_refund_obligations(session_id,reason) values(session_ref,reason);
            -- Never release a different session's hold, nor resurrect expired inventory.
            if c.state='held' and (c.test_session_id is null or c.test_session_id=session_ref)
              and not exists(select from hd_inventory.claims where test_session_id=session_ref and id<>c.id) then
              update hd_inventory.claims set state='refund_pending',provider_paid_at=paid_at,test_session_id=session_ref where id=c.id;
            end if;
            outcome:='refund_pending';
          end if;
        end if;
      end if;
    end if;
  end if;
  if reason is not null then insert into hd_inventory.payment_incidents(incident_key,reason) values(k,reason) on conflict do nothing; end if;
  update hd_inventory.payment_inbox set result=outcome where event_id=k;
  return outcome;
end $$;

-- Read-only provider reconciliation calls this after durable payment processing.
-- A missing pass for a recorded paid session becomes a durable refund obligation,
-- not an assertion that Stripe has already refunded it. #321 executes and settles.
create function hd_inventory.reconcile_test_payment(session_ref text) returns text
language plpgsql security definer set search_path='' as $$
declare p hd_inventory.test_payments%rowtype;
begin
  perform pg_advisory_xact_lock(32001,hashtext(session_ref));
  select * into p from hd_inventory.test_payments where session_id=session_ref for update;
  if not found then return 'unresolved'; end if;
  if exists(select from hd_inventory.private_passes where claim_id=p.claim_id)
    and p.outcome='paid' then return 'pass'; end if;
  if exists(select from hd_inventory.test_refund_obligations where session_id=p.session_id) then return 'refund_pending'; end if;
  insert into hd_inventory.test_refund_obligations(session_id,reason) values(p.session_id,'Reconciliation: payment has no matching pass or refund');
  update hd_inventory.test_payments set outcome='refund_pending' where session_id=p.session_id;
  insert into hd_inventory.payment_incidents(incident_key,reason)
    values('reconcile:'||p.session_id,'Payment has no pass or refund; full refund required') on conflict do nothing;
  return 'refund_pending';
end $$;

-- No hosted refund ledger exists in this slice. Record a provider-side refund
-- observation as a discrepancy for #321 rather than claiming settlement.
create function hd_inventory.observe_test_refund(event_ref text,intent_ref text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if event_ref is null or event_ref !~ '^evt_[A-Za-z0-9_]+$' or intent_ref is null or intent_ref !~ '^pi_[A-Za-z0-9_]+$' then
    raise exception 'Invalid test refund evidence'; end if;
  insert into hd_inventory.payment_incidents(incident_key,reason)
    values('refund:'||event_ref||':'||intent_ref,'Provider reports a refund; reconcile payment/refund ledger in #321') on conflict do nothing;
  return exists(select from hd_inventory.test_payments where intent_id=intent_ref);
end $$;

create function hd_inventory.pending_test_payments() returns setof text
language sql security definer set search_path='' as $$
  select event_id from hd_inventory.payment_inbox where result='pending' order by received_at,event_id limit 100
$$;
create or replace function hd_inventory.test_recovery_candidates() returns setof jsonb
language sql security definer set search_path='' as $$
  select hd_inventory.checkout_claim(c)||jsonb_build_object('cancelled',r.cancelled_at is not null)
  from hd_inventory.claims c join hd_inventory.drop_runs r on r.id=c.run_id
  where c.state='held' and (c.created_at<=clock_timestamp()-interval '2 minutes' or r.cancelled_at is not null
    or (c.test_session_id is null and c.created_at<=clock_timestamp()-interval '1 minute'))
  order by c.hold_expires_at,c.id limit 100
$$;
create function hd_inventory.record_test_final_count(target uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare r hd_inventory.drop_runs%rowtype;
begin
  select * into r from hd_inventory.drop_runs where id=target for update;
  if not found or r.cancelled_at is not null or r.closes_at>clock_timestamp()
    or (r.held_units>0 and clock_timestamp()<r.closes_at+make_interval(mins=>hd_inventory.count_confirm_minutes())) then return false; end if;
  insert into hd_inventory.test_final_counts(run_id,initial_units,current_units,unresolved_units)
    values(r.id,r.paid_units,r.paid_units,r.held_units) on conflict do nothing;
  if not found then return false; end if;
  if r.held_units>0 then insert into hd_inventory.payment_incidents(incident_key,reason)
    values('final:'||r.id,'Final count excludes unresolved held units') on conflict do nothing; end if;
  -- Not marked sent: candidate records what a future restaurant delivery job must send.
  return true;
end $$;

-- Pass token grants only a single projection; no claim ID, contact or other tokens.
create function hd_inventory.get_test_pass(pass_token text) returns jsonb
language sql stable security definer set search_path='' as $$
  select p.snapshot||jsonb_build_object('token',p.token,'code',p.text_code,
    'available',c.state='paid' and r.cancelled_at is null and clock_timestamp()<r.use_ends_at)
  from hd_inventory.private_passes p join hd_inventory.claims c on c.id=p.claim_id
    join hd_inventory.drop_runs r on r.id=c.run_id
  where p.token=pass_token
$$;

-- Only the isolated auth adapter may issue/verify codes. The challenge hash is a
-- server HMAC, not a recoverable OTP. Browser ownership comes from a trusted cookie.
create table hd_inventory.test_phone_challenges (
  id uuid primary key, phone text not null check(phone ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'),
  browser_hash text not null check(browser_hash ~ '^[0-9a-f]{64}$'),
  code_hash text not null check(code_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default clock_timestamp(),
  attempts int not null default 0, consumed boolean not null default false
);
create table hd_inventory.test_phone_sessions (
  browser_hash text primary key, phone text not null, expires_at timestamptz not null
);
create function hd_inventory.issue_test_phone_challenge(challenge uuid, phone_number text, browser_token text, proof text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(32003,hashtext(phone_number));
  perform pg_advisory_xact_lock(32004,hashtext(browser_token));
  if (select count(*) from hd_inventory.test_phone_challenges where created_at>clock_timestamp()-interval '10 minutes' and phone=phone_number)>=3
    or (select count(*) from hd_inventory.test_phone_challenges where created_at>clock_timestamp()-interval '10 minutes' and browser_hash=browser_token)>=3 then return false; end if;
  insert into hd_inventory.test_phone_challenges(id,phone,browser_hash,code_hash) values(challenge,phone_number,browser_token,proof);
  return true;
end $$;
create function hd_inventory.verify_test_phone_challenge(challenge uuid,browser_token text,proof text)
returns boolean language plpgsql security definer set search_path='' as $$
declare c hd_inventory.test_phone_challenges%rowtype;
begin
  select * into c from hd_inventory.test_phone_challenges where id=challenge for update;
  if not found or c.browser_hash is distinct from browser_token or c.consumed or c.attempts>=5
    or c.created_at<=clock_timestamp()-interval '10 minutes' then return false; end if;
  update hd_inventory.test_phone_challenges set attempts=attempts+1 where id=challenge;
  if c.code_hash is distinct from proof then return false; end if;
  update hd_inventory.test_phone_challenges set consumed=true where id=challenge;
  insert into hd_inventory.test_phone_sessions values(browser_token,c.phone,clock_timestamp()+interval '30 days')
    on conflict(browser_hash) do update set phone=excluded.phone,expires_at=excluded.expires_at;
  return true;
end $$;
create function hd_inventory.signout_test_passes(browser_token text) returns void
language sql security definer set search_path='' as $$
  delete from hd_inventory.test_phone_sessions where browser_hash=browser_token
$$;
create function hd_inventory.list_test_passes(browser_token text) returns setof jsonb
language sql stable security definer set search_path='' as $$
  select hd_inventory.get_test_pass(p.token) from hd_inventory.private_passes p join hd_inventory.claims c on c.id=p.claim_id
  where c.browser_hash=browser_token or exists(select from hd_inventory.test_phone_sessions s
    where s.browser_hash=browser_token and s.phone=c.phone and s.expires_at>clock_timestamp())
  order by p.issued_at desc
$$;

-- Lease a simulated attempt, using the SAME id after a crash. No external sender.
create function hd_inventory.lease_test_pass_delivery() returns jsonb
language plpgsql security definer set search_path='' as $$
declare j hd_inventory.pass_delivery_jobs%rowtype; a hd_inventory.pass_delivery_attempts%rowtype; lease uuid:=gen_random_uuid(); contact text; pass_token text;
begin
  select * into j from hd_inventory.pass_delivery_jobs where result='pending' and next_at<=clock_timestamp()
    and (lease_until is null or lease_until<=clock_timestamp()) order by next_at,claim_id limit 1 for update skip locked;
  if not found then return null; end if;
  if j.step=4 and j.provider_email is null then
    update hd_inventory.pass_delivery_jobs set result='failed' where claim_id=j.claim_id;
    insert into hd_inventory.payment_incidents(incident_key,reason) values('delivery:'||j.claim_id,'Pass delivery failed; no provider email') on conflict do nothing;
    return null;
  end if;
  insert into hd_inventory.pass_delivery_attempts(claim_id,step,channel) values(j.claim_id,j.step,case when j.step=4 then 'email' else 'sms' end) on conflict do nothing;
  select * into a from hd_inventory.pass_delivery_attempts where claim_id=j.claim_id and step=j.step;
  update hd_inventory.pass_delivery_jobs set lease_until=clock_timestamp()+interval '1 minute',lease_id=lease where claim_id=j.claim_id;
  select c.phone,p.token into contact,pass_token from hd_inventory.claims c join hd_inventory.private_passes p on p.claim_id=c.id where c.id=j.claim_id;
  return jsonb_build_object('attemptId',a.attempt_id,'leaseId',lease,'channel',a.channel,'destination',
    case when j.step=4 then j.provider_email else contact end,'token',pass_token);
end $$;
create function hd_inventory.finish_test_pass_delivery(attempt uuid,lease uuid,success boolean) returns boolean
language plpgsql security definer set search_path='' as $$
declare j hd_inventory.pass_delivery_jobs%rowtype; a hd_inventory.pass_delivery_attempts%rowtype;
begin
  select * into a from hd_inventory.pass_delivery_attempts where attempt_id=attempt;
  if not found or success is null then return false; end if;
  select * into j from hd_inventory.pass_delivery_jobs where claim_id=a.claim_id for update;
  if j.step<>a.step or j.lease_id is distinct from lease or j.result<>'pending' then return false; end if;
  if a.finished_at is not null then return false; end if;
  update hd_inventory.pass_delivery_attempts set finished_at=clock_timestamp(),succeeded=success where attempt_id=attempt;
  if success then update hd_inventory.pass_delivery_jobs set result='sent',lease_id=null,lease_until=null where claim_id=a.claim_id;
  elsif j.step=4 then
    update hd_inventory.pass_delivery_jobs set result='failed',lease_id=null,lease_until=null where claim_id=a.claim_id;
    insert into hd_inventory.payment_incidents(incident_key,reason) values('delivery:'||a.claim_id,'Pass SMS retries and email failed') on conflict do nothing;
  else
    update hd_inventory.pass_delivery_jobs set step=step+1,lease_id=null,lease_until=null,
      next_at=clock_timestamp()+case j.step when 0 then interval '3 minutes' when 1 then interval '3 minutes' when 2 then interval '4 minutes' else interval '0 seconds' end
      where claim_id=a.claim_id;
  end if;
  return true;
end $$;
do $$ declare t text; begin
  foreach t in array array['payment_inbox','payment_incidents','test_payments','test_refund_obligations','private_passes',
    'pass_delivery_jobs','pass_delivery_attempts','test_final_counts','test_count_adjustments','test_phone_challenges','test_phone_sessions']
  loop execute format('alter table hd_inventory.%I enable row level security',t); end loop;
end $$;
revoke all on all tables in schema hd_inventory from public,anon,authenticated,service_role;
revoke all on all functions in schema hd_inventory from public,anon,authenticated,service_role;
