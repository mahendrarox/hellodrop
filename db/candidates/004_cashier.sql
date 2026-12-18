-- #321 / P2c. Apply after 001–003 in a fresh disposable DB, in one transaction.
-- All operations are private. The authentication bridge supplies the verified
-- session ID. An approval grant alone confers no cashier or support access.
create table hd_inventory.staff_roles (
  id uuid primary key default gen_random_uuid(), principal_id uuid not null,
  role text not null check(role in ('cashier','admin')),
  restaurant_id uuid references hd_inventory.restaurants,
  expires_at timestamptz not null check(isfinite(expires_at)), revoked_at timestamptz,
  check((role='cashier')=(restaurant_id is not null))
);
create function hd_inventory.require_staff(p_session uuid,p_role text,p_restaurant uuid)
returns uuid language plpgsql set search_path='' as $$
declare actor uuid;
begin
  select s.principal_id into actor from hd_inventory.verified_gate_sessions s
    join hd_inventory.staff_roles a on a.principal_id=s.principal_id
    where s.id=p_session and s.revoked_at is null and a.revoked_at is null
      and least(s.expires_at,a.expires_at)>clock_timestamp() and a.role=p_role
      and a.restaurant_id is not distinct from p_restaurant limit 1 for share of a,s;
  if actor is null then raise exception 'Staff sign-in required' using errcode='42501'; end if;
  return actor;
end $$;
create table hd_inventory.bad_scans (
  session_id uuid not null references hd_inventory.verified_gate_sessions,
  attempted_at timestamptz not null default clock_timestamp()
);
create index bad_scans_recent on hd_inventory.bad_scans(session_id,attempted_at);
create table hd_inventory.pickups (
  claim_id uuid primary key references hd_inventory.claims,
  entered_by uuid not null, picked_up_at timestamptz not null,
  entered_at timestamptz not null default clock_timestamp(),offline boolean not null,
  check(picked_up_at<=entered_at)
);
create table hd_inventory.incidents (
  id uuid primary key default gen_random_uuid(),claim_id uuid not null references hd_inventory.claims,
  restaurant_id uuid not null references hd_inventory.restaurants,
  kind text not null, owner_id uuid not null, created_at timestamptz not null default clock_timestamp(),
  resolved_at timestamptz,resolution text,
  check((resolved_at is null)=(resolution is null)), unique(claim_id,kind)
);
create index incidents_recent on hd_inventory.incidents(restaurant_id,created_at);
create table hd_inventory.restaurant_reviews (
  restaurant_id uuid primary key references hd_inventory.restaurants,
  paused_at timestamptz not null, reviewed_by uuid, reviewed_at timestamptz, review_note text
);
create table hd_inventory.refunds (
  claim_id uuid primary key references hd_inventory.claims,
  payment_ref text unique not null,amount_cents int not null check(amount_cents>0),
  reason text not null,bearer text not null check(bearer in ('restaurant','hellodrop')),
  state text not null default 'pending' check(state in ('pending','failed','completed')),
  requested_at timestamptz not null default clock_timestamp(),completed_at timestamptz,
  provider_ref text unique,next_at timestamptz not null default clock_timestamp(),
  lease_id uuid,lease_until timestamptz,attempts int not null default 0,
  check((state='completed')=(completed_at is not null)),check(state<>'completed' or provider_ref is not null)
);
create table hd_inventory.refund_attempts (
  id uuid primary key, claim_id uuid not null references hd_inventory.refunds,
  started_at timestamptz not null default clock_timestamp(), finished_at timestamptz,
  outcome text check(outcome in ('failed','pending','completed','unknown'))
);
-- The future settlement/creator ledgers supply actual disbursed amounts.
-- Never estimate from today's commission rate or deduct an unpaid earning.
create table hd_inventory.disbursed_claim_amounts (
  claim_id uuid not null references hd_inventory.claims,
  recipient text not null check(recipient in ('restaurant','creator')),
  amount_cents int not null check(amount_cents>0), payout_record uuid not null,
  primary key(claim_id,recipient)
);
create table hd_inventory.refund_adjustments (
  claim_id uuid not null references hd_inventory.refunds,recipient text not null,
  amount_cents int not null check(amount_cents<0),payout_record uuid not null,
  primary key(claim_id,recipient),
  foreign key(claim_id,recipient) references hd_inventory.disbursed_claim_amounts
);
-- Local, idempotent handoffs for future workers. No transport or payouts.
create table hd_inventory.claim_effects (
  claim_id uuid not null references hd_inventory.claims,kind text not null,
  created_at timestamptz not null default clock_timestamp(),primary key(claim_id,kind)
);
create table hd_inventory.staff_actions (
  id uuid primary key default gen_random_uuid(),actor uuid not null,action text not null,
  run_id uuid not null references hd_inventory.drop_runs,claim_id uuid references hd_inventory.claims,
  created_at timestamptz not null default clock_timestamp()
);
-- Don't let a drop move another restaurant's existing claims.
create function hd_inventory.guard_pass_seller() returns trigger language plpgsql set search_path='' as $$
begin
  if new.restaurant_id<>old.restaurant_id then raise exception 'Immutable drop restaurant'; end if;
  return new;
end $$;
create trigger guard_pass_seller before update of restaurant_id on hd_inventory.drops
  for each row execute function hd_inventory.guard_pass_seller();

create function hd_inventory.check_restaurant_review() returns trigger language plpgsql set search_path='' as $$
begin
  if exists(select from hd_inventory.restaurant_reviews v join hd_inventory.drops d on d.restaurant_id=v.restaurant_id
      join hd_inventory.drop_runs r on r.drop_id=d.id where r.id=new.run_id and v.reviewed_at is null
      and r.opens_at>=v.paused_at) then raise exception 'Restaurant review pending'; end if;
  return new;
end $$;
create trigger review_pause before insert on hd_inventory.claims
  for each row execute function hd_inventory.check_restaurant_review();

create function hd_inventory.check_disbursement() returns trigger language plpgsql set search_path='' as $$
declare c hd_inventory.claims%rowtype;
begin
  select * into strict c from hd_inventory.claims where id=new.claim_id for update;
  if c.payment_ref is null or c.status not in ('paid','used','expired') or new.amount_cents>c.amount_cents
     or (new.recipient='creator' and c.status<>'used') then raise exception 'Invalid disbursement'; end if;
  return new;
end $$;
create trigger verify_disbursement before insert on hd_inventory.disbursed_claim_amounts
  for each row execute function hd_inventory.check_disbursement();
create function hd_inventory.claim_effects_on_change() returns trigger language plpgsql set search_path='' as $$
begin
  if new.status=old.status then return null; end if;
  if new.status='used' then
    insert into hd_inventory.claim_effects values(new.id,'earning_payable',default),(new.id,'feedback_due',default)
      on conflict do nothing;
  elsif new.status='expired' and new.payment_ref is not null then
    insert into hd_inventory.claim_effects values(new.id,'earning_void',default) on conflict do nothing;
  elsif new.status='refund_pending' then
    insert into hd_inventory.refunds(claim_id,payment_ref,amount_cents,reason,bearer)
      values(new.id,new.payment_ref,new.amount_cents,new.refund_reason,
        case when new.refund_reason in ('run_cancelled','restaurant_failure') then 'restaurant' else 'hellodrop' end);
    insert into hd_inventory.claim_effects values(new.id,'earning_void_or_clawback',default),
      (new.id,case when new.refund_reason='run_cancelled' then 'cancellation_notice' else 'refund_apology' end,default)
      on conflict do nothing;
  elsif new.status='refunded' then
    insert into hd_inventory.refund_adjustments(claim_id,recipient,amount_cents,payout_record)
      select new.id,d.recipient,-d.amount_cents,d.payout_record
      from hd_inventory.disbursed_claim_amounts d where d.claim_id=new.id
      and (d.recipient='creator' or new.refund_reason in ('restaurant_failure','run_cancelled'))
      on conflict(claim_id,recipient) do nothing; -- #322 dispute may already have reversed this payout
    insert into hd_inventory.claim_effects values(new.id,'refund_confirmation',default) on conflict do nothing;
    if new.refund_reason in ('restaurant_failure','run_cancelled') then
      insert into hd_inventory.claim_effects values(new.id,'restaurant_settlement_review',default) on conflict do nothing;
    end if;
  end if;
  return null;
end $$;
create trigger claim_effects_on_change after update on hd_inventory.claims
  for each row execute function hd_inventory.claim_effects_on_change();

-- Serialize incident counting across runs for the same restaurant.
create function hd_inventory.open_incident(p_claim uuid,p_kind text,p_owner uuid)
returns uuid language plpgsql set search_path='' as $$
declare seller uuid; incident uuid;
begin
  select d.restaurant_id into strict seller from hd_inventory.claims c
    join hd_inventory.drop_runs r on r.id=c.run_id join hd_inventory.drops d on d.id=r.drop_id where c.id=p_claim;
  perform pg_advisory_xact_lock(hashtextextended(seller::text,3210));
  insert into hd_inventory.incidents(claim_id,restaurant_id,kind,owner_id) values(p_claim,seller,p_kind,p_owner)
    on conflict(claim_id,kind) do nothing returning id into incident;
  if not found then
    select id into strict incident from hd_inventory.incidents where claim_id=p_claim and kind=p_kind;
    return incident;
  end if;
  if (select count(distinct claim_id) from hd_inventory.incidents where restaurant_id=seller
    and created_at>=clock_timestamp()-interval '60 days' and kind in ('ran_out','wrong_item','closed','refused'))>=2 then
    insert into hd_inventory.restaurant_reviews(restaurant_id,paused_at) values(seller,clock_timestamp())
      on conflict(restaurant_id) do update set paused_at=excluded.paused_at,reviewed_at=null,reviewed_by=null,review_note=null
        where hd_inventory.restaurant_reviews.reviewed_at is not null;
  end if;
  return incident;
end $$;

-- Internal caller holds the run lock before the claim lock.
create function hd_inventory.start_full_refund(p_claim uuid,p_reason text) returns void
language plpgsql set search_path='' as $$
begin
  update hd_inventory.claims c set status='refund_pending',refund_reason=p_reason,
    capacity_committed=c.capacity_committed and (c.status<>'paid' or clock_timestamp()>=r.closes_at)
  from hd_inventory.drop_runs r where c.id=p_claim and c.run_id=r.id and c.payment_ref is not null
    and (c.status='paid' or (c.status='used' and p_reason='restaurant_failure')
      or (c.status='expired' and p_reason in ('goodwill','restaurant_failure')));
  if not found then raise exception 'Not refundable'; end if;
end $$;

create function hd_inventory.cancel_run_internal(p_run uuid,p_actor uuid) returns void
language plpgsql set search_path='' as $$
declare item record;
begin
  perform 1 from hd_inventory.drop_runs where id=p_run for update;
  update hd_inventory.drop_runs set cancelled_at=clock_timestamp() where id=p_run and cancelled_at is null;
  if not found then return; end if;
  insert into hd_inventory.staff_actions(actor,action,run_id) values(p_actor,'cancel_run',p_run);
  for item in select id,status from hd_inventory.claims where run_id=p_run and status in ('held','paid') order by id for update loop
    if item.status='paid' then perform hd_inventory.start_full_refund(item.id,'run_cancelled');
    elsif exists(select from hd_inventory.late_paid_review where claim_id=item.id and resolution is null) then
      perform hd_inventory.resolve_late_paid(item.id,false,'Run cancelled');
    else
      -- #319 recovery expires the session and authoritatively rechecks Stripe.
      update hd_inventory.claims set next_check_at=clock_timestamp() where id=item.id;
    end if;
  end loop;
end $$;
create function hd_inventory.cancel_run(p_session uuid,p_run uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform hd_inventory.cancel_run_internal(p_run,hd_inventory.require_staff(p_session,'admin',null));
end $$;

create function hd_inventory.pickup_list(p_session uuid,p_run uuid)
returns table(pass_code text,units int,state text,picked_up_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare seller uuid;
begin
  select d.restaurant_id into strict seller from hd_inventory.drop_runs r join hd_inventory.drops d on d.id=r.drop_id where r.id=p_run;
  perform hd_inventory.require_staff(p_session,'cashier',seller);
  return query select c.pass_code,c.units,
    case when c.status='paid' and r.cancelled_at is not null then 'cancelled'
         when c.status='paid' and clock_timestamp()>=r.use_ends_at then 'expired' else c.status end,p.picked_up_at
    from hd_inventory.claims c join hd_inventory.drop_runs r on r.id=c.run_id
    left join hd_inventory.pickups p on p.claim_id=c.id
    where c.run_id=p_run and c.pass_code is not null and r.final_count_sent_at is not null
    order by c.pass_code;
end $$;

-- No phone lookup, bearer logging, arbitrary amount or client-supplied online time.
create function hd_inventory.cashier_action(p_session uuid,p_run uuid,p_credential text,
  p_action text,p_reason text default null,p_offline_at timestamptz default null)
returns table(result text,quantity int,pickup_time timestamptz)
language plpgsql security definer set search_path='' as $$
declare seller uuid; actor uuid; r hd_inventory.drop_runs%rowtype; c hd_inventory.claims%rowtype;
  t timestamptz; other uuid; offline boolean:=p_action='offline'; previous_time timestamptz;
begin
  select d.restaurant_id into strict seller from hd_inventory.drop_runs rr join hd_inventory.drops d on d.id=rr.drop_id where rr.id=p_run;
  -- Serialize wrong guesses per verified staff session. Invalid guesses must commit.
  perform 1 from hd_inventory.verified_gate_sessions where id=p_session for update;
  actor:=hd_inventory.require_staff(p_session,'cashier',seller);
  if p_action is null or p_action not in ('redeem','offline','failure') or offline<>(p_offline_at is not null)
    or (p_action='failure' and (p_reason is null or p_reason not in ('ran_out','wrong_item','refused','closed')))
    then raise exception 'Invalid cashier request'; end if;
  if (select count(*) from hd_inventory.bad_scans where session_id=p_session and attempted_at>clock_timestamp()-interval '1 minute')>=5
    then return query select 'rate_limited',null::int,null::timestamptz; return; end if;
  -- Lock all affected runs in ID order before a reported closure.
  if p_action='failure' and p_reason='closed' then
    perform 1 from hd_inventory.drop_runs rr join hd_inventory.drops d on d.id=rr.drop_id
      where d.restaurant_id=seller and rr.use_ends_at>clock_timestamp() order by rr.id for update of rr;
  end if;
  select * into strict r from hd_inventory.drop_runs where id=p_run for update;
  select * into c from hd_inventory.claims x where x.run_id=p_run and (
    (p_credential ~ '^[A-F0-9]{12}$' and x.pass_code=p_credential) or
    (not offline and p_credential ~ '^[a-f0-9]{64}$' and x.pass_token=p_credential)) for update;
  if not found then
    insert into hd_inventory.bad_scans(session_id) values(p_session);
    return query select 'invalid_pass',null::int,null::timestamptz; return;
  end if;
  actor:=hd_inventory.require_staff(p_session,'cashier',seller);
  t:=clock_timestamp();
  if offline and (r.final_count_sent_at is null or p_offline_at<r.use_starts_at or p_offline_at>=r.use_ends_at
      or p_offline_at>t or t>=r.use_ends_at+interval '24 hours') then
    return query select 'invalid_offline_time',null::int,null::timestamptz; return;
  end if;
  if c.status in ('used','refund_pending','refunded') then
    if offline or (p_action='failure' and c.status='used') then
      perform hd_inventory.open_incident(c.id,case when offline then 'offline_conflict' else 'used_refund_request' end,actor);
    end if;
    select p.picked_up_at into previous_time from hd_inventory.pickups p where p.claim_id=c.id;
    return query select case when c.status='used' then 'already_redeemed' else 'refunded' end,c.units,previous_time; return;
  end if;
  if r.cancelled_at is not null then return query select 'cancelled',null::int,null::timestamptz; return; end if;
  if c.status='expired' or (not offline and t>=r.use_ends_at) then
    return query select 'expired',null::int,null::timestamptz; return;
  end if;
  if c.status<>'paid' or (not offline and t<r.use_starts_at) then
    return query select 'outside_window',null::int,null::timestamptz; return;
  end if;
  insert into hd_inventory.staff_actions(actor,action,run_id,claim_id) values(actor,p_action,p_run,c.id);
  if p_action='failure' then
    perform hd_inventory.open_incident(c.id,p_reason,actor);
    if p_reason='closed' then
      for other in select rr.id from hd_inventory.drop_runs rr join hd_inventory.drops d on d.id=rr.drop_id
        where d.restaurant_id=seller and rr.approved_at is not null and rr.opens_at<=t and rr.use_ends_at>t
          and rr.cancelled_at is null order by rr.id loop
        perform hd_inventory.cancel_run_internal(other,actor);
      end loop;
    else perform hd_inventory.start_full_refund(c.id,'restaurant_failure'); end if;
    return query select 'refund_pending',c.units,null::timestamptz; return;
  end if;
  insert into hd_inventory.pickups(claim_id,entered_by,picked_up_at,offline)
    values(c.id,actor,coalesce(p_offline_at,t),offline);
  update hd_inventory.claims set status='used' where id=c.id and status='paid';
  return query select 'redeemed',c.units,coalesce(p_offline_at,t);
end $$;

-- Admin search and casework. Customer contact is kept in customers, joined
-- only for authorized support. No session, QR token or payment ID is returned.
create function hd_inventory.support_lookup(p_session uuid,p_search text)
returns table(claim_id uuid,phone text,title text,units int,amount_cents int,status text,history jsonb)
language plpgsql security definer set search_path='' as $$
begin
  perform hd_inventory.require_staff(p_session,'admin',null);
  return query select c.id,u.phone,c.title,c.units,c.amount_cents,c.status,
    (select jsonb_agg(jsonb_build_object('at',a.created_at,'action',a.action) order by a.created_at)
      from hd_inventory.audit a where a.target=c.id)
    from hd_inventory.claims c join hd_inventory.customers u on u.id=c.customer_id
    where u.phone=p_search or c.pass_code=p_search order by c.created_at desc limit 100;
end $$;
create function hd_inventory.support_cases(p_session uuid,p_open boolean default true)
returns table(incident_id uuid,claim_id uuid,owner_id uuid,phone text,kind text,opened_at timestamptz,resolution text)
language plpgsql security definer set search_path='' as $$
begin
  perform hd_inventory.require_staff(p_session,'admin',null);
  return query select i.id,i.claim_id,i.owner_id,u.phone,i.kind,i.created_at,i.resolution
    from hd_inventory.incidents i join hd_inventory.claims c on c.id=i.claim_id
    join hd_inventory.customers u on u.id=c.customer_id
    where (i.resolved_at is null)=p_open order by i.created_at;
end $$;
create function hd_inventory.support_action(p_session uuid,p_claim uuid,p_action text,p_incident uuid default null,p_note text default null)
returns text language plpgsql security definer set search_path='' as $$
declare actor uuid; c hd_inventory.claims%rowtype; r hd_inventory.drop_runs%rowtype; fault text;
begin
  actor:=hd_inventory.require_staff(p_session,'admin',null);
  select rr.* into strict r from hd_inventory.drop_runs rr join hd_inventory.claims cc on cc.run_id=rr.id
    where cc.id=p_claim for update of rr;
  select * into strict c from hd_inventory.claims where id=p_claim for update;
  if p_action='open' then
    if c.payment_ref is null then raise exception 'No paid order'; end if;
    if p_note is null or p_note not in ('wrong_item','refused','ran_out','support') then raise exception 'Invalid case reason'; end if;
    return hd_inventory.open_incident(c.id,p_note,actor)::text;
  end if;
  if p_incident is not null then
    select kind into strict fault from hd_inventory.incidents where id=p_incident and claim_id=p_claim and resolved_at is null for update;
  end if;
  if p_action='resolve' and fault is not null and nullif(btrim(p_note),'') is not null then
    update hd_inventory.incidents set owner_id=actor,resolution=p_note,resolved_at=clock_timestamp() where id=p_incident;
    return 'resolved';
  end if;
  if p_action is null or p_action not in ('restaurant_failure','goodwill','platform_error')
      or (p_action='restaurant_failure' and (fault is null or fault not in ('wrong_item','refused','ran_out','closed','used_refund_request')))
    then raise exception 'Invalid refund authority or incident'; end if;
  if c.status in ('refund_pending','refunded') then return c.status; end if;
  if c.status='used' and p_action<>'restaurant_failure' then return 'already_redeemed'; end if;
  if c.status='paid' and clock_timestamp()>=r.use_ends_at and p_action='platform_error' then
    raise exception 'No-show requires goodwill';
  end if;
  if c.status='paid' and clock_timestamp()>=r.use_ends_at and p_action='goodwill' then
    update hd_inventory.claims set status='expired' where id=c.id;
  end if;
  perform hd_inventory.start_full_refund(c.id,p_action);
  insert into hd_inventory.staff_actions(actor,action,run_id,claim_id) values(actor,p_action,c.run_id,c.id);
  return 'refund_pending';
end $$;
create function hd_inventory.review_restaurant(p_session uuid,p_restaurant uuid,p_note text) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid;
begin
  actor:=hd_inventory.require_staff(p_session,'admin',null);
  if nullif(btrim(p_note),'') is null then raise exception 'Review note required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_restaurant::text,3210));
  update hd_inventory.restaurant_reviews set reviewed_at=clock_timestamp(),reviewed_by=actor,review_note=p_note
    where restaurant_id=p_restaurant and reviewed_at is null;
end $$;

-- Keep offline entries possible through the full grace period. #320 already
-- hides the QR immediately when the pickup window ends.
create function hd_inventory.close_no_shows(p_run uuid) returns int
language plpgsql security definer set search_path='' as $$
declare n int;
begin
  perform 1 from hd_inventory.drop_runs where id=p_run and clock_timestamp()>=use_ends_at+interval '24 hours' for update;
  if not found then return 0; end if;
  update hd_inventory.claims set status='expired' where run_id=p_run and status='paid';
  get diagnostics n=row_count; return n;
end $$;

-- Worker contract. Same claim key on each retry. Lease IDs fence stale workers.
create function hd_inventory.lease_refund()
returns table(attempt_id uuid,claim_id uuid,payment_ref text,amount_cents int,provider_ref text)
language plpgsql security definer set search_path='' as $$
declare job hd_inventory.refunds%rowtype; ticket uuid:=gen_random_uuid();
begin
  select * into job from hd_inventory.refunds f where f.state<>'completed' and f.next_at<=clock_timestamp()
    and (f.lease_until is null or f.lease_until<=clock_timestamp()) order by f.next_at,f.claim_id limit 1 for update skip locked;
  if not found then return; end if;
  update hd_inventory.refund_attempts set outcome='unknown',finished_at=clock_timestamp() where id=job.lease_id and outcome is null;
  update hd_inventory.refunds f set lease_id=ticket,lease_until=clock_timestamp()+interval '2 minutes',attempts=attempts+1
    where f.claim_id=job.claim_id;
  insert into hd_inventory.refund_attempts(id,claim_id) values(ticket,job.claim_id);
  return query select ticket,job.claim_id,job.payment_ref,job.amount_cents,job.provider_ref;
end $$;
create function hd_inventory.finish_refund(p_attempt uuid,p_payment text,p_amount int,p_result text,p_reference text)
returns boolean language plpgsql security definer set search_path='' as $$
declare job hd_inventory.refunds%rowtype; cid uuid;
begin
  select claim_id into strict cid from hd_inventory.refund_attempts where id=p_attempt;
  perform 1 from hd_inventory.drop_runs r join hd_inventory.claims c on c.run_id=r.id where c.id=cid for update of r;
  perform 1 from hd_inventory.claims where id=cid for update;
  select * into strict job from hd_inventory.refunds where claim_id=cid for update;
  if job.lease_id is distinct from p_attempt or job.state='completed' then return false; end if;
  if p_payment is distinct from job.payment_ref or p_amount is distinct from job.amount_cents
    or p_result is null or p_result not in ('pending','completed','failed','unknown')
    or (p_result in ('completed','pending') and p_reference is null)
    or (p_reference is not null and p_reference !~ '^re_[a-zA-Z0-9_]+$')
    or (job.provider_ref is not null and p_reference is not null and job.provider_ref<>p_reference)
    then raise exception 'Refund evidence mismatch'; end if;
  update hd_inventory.refund_attempts set finished_at=clock_timestamp(),outcome=p_result where id=p_attempt;
  update hd_inventory.refunds set state=case when p_result='unknown' then 'failed' else p_result end,
    provider_ref=coalesce(p_reference,provider_ref),lease_id=null,lease_until=null,
    next_at=clock_timestamp()+case when p_result='pending' then interval '15 minutes' else interval '1 hour' end,
    completed_at=case when p_result='completed' then clock_timestamp() end where claim_id=cid;
  if p_result='completed' then
    update hd_inventory.claims set status='refunded' where id=cid and status='refund_pending';
    if not found then raise exception 'Refund claim mismatch'; end if;
  elsif p_result in ('failed','unknown') then
    insert into hd_inventory.claim_effects values(cid,'refund_admin_alert',default) on conflict do nothing;
  end if;
  return true;
end $$;
do $$ declare rel text; begin
  foreach rel in array array['staff_roles','bad_scans','pickups','incidents','restaurant_reviews',
    'refunds','refund_attempts','claim_effects','staff_actions','disbursed_claim_amounts','refund_adjustments'] loop
    execute format('alter table hd_inventory.%I enable row level security',rel);
  end loop;
end $$;
revoke all on all tables in schema hd_inventory from public,anon,authenticated,service_role;
revoke all on all functions in schema hd_inventory from public,anon,authenticated,service_role;
