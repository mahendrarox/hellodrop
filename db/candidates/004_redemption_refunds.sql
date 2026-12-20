-- #321: disposable test candidate after 003 only. No hosted grants, payment
-- execution, messaging, cashier accounts or settlement transfers.
alter table hd_inventory.claims drop constraint claims_state_check, drop constraint claims_paid_time, drop constraint claims_paid_ref,
  add column retained_paid_units boolean not null default false,
  add constraint claims_state_check check(state in ('held','paid','used','expired','refund_pending','refunded')),
  add constraint claims_paid_time check ((state in ('paid','used','refund_pending','refunded') or (state='expired' and retained_paid_units))=(provider_paid_at is not null)),
  add constraint claims_paid_ref check (provider_paid_at is null or test_session_id is not null),
  add constraint claims_retained check (not retained_paid_units or state in ('expired','refund_pending','refunded'));

-- C-29/C-23: used and no-show remain sold; refund releases capacity only if
-- initiated before cutoff. Keep first actual sell-out even after reopening.
create or replace function hd_inventory.guard_ledger_counts() returns trigger
language plpgsql set search_path='' as $$
declare held int; paid int;
begin
  select coalesce(sum(units) filter(where state='held'),0)::int,
         coalesce(sum(units) filter(where state in ('paid','used') or retained_paid_units),0)::int into held,paid
    from hd_inventory.claims where run_id=new.id;
  if new.held_units<>held or new.paid_units<>paid then raise exception 'Inventory counters must match the claim ledger'; end if;
  if tg_op='UPDATE' then
    new.first_sold_out_at:=coalesce(old.first_sold_out_at,case when paid=new.quantity then clock_timestamp() end);
  end if;
  return new;
end $$;
create or replace function hd_inventory.refresh_claim_counts() returns trigger
language plpgsql set search_path='' as $$
begin
  update hd_inventory.drop_runs set
    held_units=(select coalesce(sum(units),0)::int from hd_inventory.claims where run_id=new.run_id and state='held'),
    paid_units=(select coalesce(sum(units),0)::int from hd_inventory.claims where run_id=new.run_id and (state in ('paid','used') or retained_paid_units))
    where id=new.run_id;
  return null;
end $$;
drop trigger refresh_claim_counts on hd_inventory.claims;
create trigger refresh_claim_counts after insert or update of state,retained_paid_units on hd_inventory.claims
for each row execute function hd_inventory.refresh_claim_counts();

-- Future trusted adapter binds a separate login to each cashier session.
-- No client-supplied actor or restaurant identity; no generic service role.
create table hd_inventory.cashier_principals (
  login_oid oid primary key, login_name name unique not null, principal_id uuid not null,
  role text not null check(role in ('cashier','admin')),
  restaurant_id uuid references hd_inventory.restaurants,
  valid_until timestamptz not null, revoked_at timestamptz,
  check((role='cashier')=(restaurant_id is not null))
);
create function hd_inventory.redemption_actor(required text) returns hd_inventory.cashier_principals
language plpgsql security definer set search_path='' as $$
declare a hd_inventory.cashier_principals%rowtype;
begin
  select p.* into a from hd_inventory.cashier_principals p join pg_catalog.pg_roles l
    on l.oid=p.login_oid and l.rolname=p.login_name where l.rolname=session_user and l.rolcanlogin
    and p.revoked_at is null and p.valid_until>clock_timestamp() and (required='either' or p.role=required) for share of p;
  if not found then raise exception 'No active cashier or admin authority'; end if;
  return a;
end $$;
create table hd_inventory.cashier_code_failures (
  login_oid oid not null, attempted_at timestamptz not null default clock_timestamp()
);
create index cashier_failures_rate on hd_inventory.cashier_code_failures(login_oid,attempted_at);
create table hd_inventory.redemption_records (
  claim_id uuid primary key references hd_inventory.claims,
  pickup_at timestamptz not null, entered_at timestamptz not null default clock_timestamp(),
  actor_id uuid not null, offline boolean not null
);
create table hd_inventory.pickup_lists (
  id uuid primary key default gen_random_uuid(), run_id uuid not null references hd_inventory.drop_runs,
  created_at timestamptz not null default clock_timestamp(), actor_id uuid not null
);
create table hd_inventory.pickup_list_items (
  list_id uuid references hd_inventory.pickup_lists, claim_id uuid references hd_inventory.private_passes,
  primary key(list_id,claim_id)
);
create table hd_inventory.fulfilment_incidents (
  incident_key text primary key, restaurant_id uuid not null references hd_inventory.restaurants,
  claim_id uuid references hd_inventory.claims, run_id uuid references hd_inventory.drop_runs,
  reason text not null check(reason in ('ran_out','wrong_item','closed','refused_valid_pass','offline_conflict','customer_support','admin_goodwill')),
  owner_id uuid not null, opened_by uuid not null, created_at timestamptz not null default clock_timestamp(),
  state text not null default 'open' check(state in ('open','resolved')),
  resolution text, resolved_at timestamptz, resolved_by uuid,
  check((state='resolved')=(resolution is not null and resolved_at is not null and resolved_by is not null))
);
create table hd_inventory.fulfilment_effects (
  effect_key text primary key, claim_id uuid references hd_inventory.claims,
  effect text not null check(effect in ('feedback_due','earning_payable','earning_void_or_clawback','apology_refund_pending','refund_confirmed')),
  created_at timestamptz not null default clock_timestamp()
);
-- Compensation is ledger evidence for #322/#324, never a payout.
create table hd_inventory.test_settled_claims (
  claim_id uuid primary key references hd_inventory.claims, restaurant_net_cents int not null check(restaurant_net_cents>=0)
);
create table hd_inventory.refund_financial_effects (
  session_id text primary key references hd_inventory.test_refund_obligations,
  payer text not null check(payer in ('restaurant','hellodrop')), amount_cents int not null check(amount_cents>0),
  next_settlement_adjustment_cents int not null default 0 check(next_settlement_adjustment_cents>=0)
);
alter table hd_inventory.test_refund_obligations
  add column status text not null default 'pending' check(status in ('pending','refunded')),
  add column payer text not null default 'hellodrop' check(payer in ('restaurant','hellodrop')),
  add column next_at timestamptz not null default clock_timestamp(),
  add column attempt_no int not null default 1 check(attempt_no>0),
  add column lease_id uuid, add column lease_until timestamptz,
  add column refunded_at timestamptz,
  add constraint refund_completion check((status='refunded')=(refunded_at is not null));
create table hd_inventory.test_refund_attempts (
  session_id text references hd_inventory.test_refund_obligations, attempt_no int not null,
  idempotency_key uuid unique not null default gen_random_uuid(),
  provider_ref text unique check(provider_ref ~ '^re_[A-Za-z0-9_]+$'),
  status text not null default 'unknown' check(status in ('unknown','pending','failed','succeeded')),
  created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp(),
  primary key(session_id,attempt_no)
);
-- Assign the original #320 cancellation obligations correctly at insertion.
create function hd_inventory.refund_payer() returns trigger language plpgsql set search_path='' as $$
begin
  if new.reason='Run cancelled' then new.payer:='restaurant'; end if;
  return new;
end $$;
create trigger refund_payer before insert on hd_inventory.test_refund_obligations for each row execute function hd_inventory.refund_payer();

-- A named stable principal owns every incident. Restaurant failure incidents
-- are deduped by claim/closure, not retry count. Pause future sales at 2/60d.
create function hd_inventory.open_fulfilment_incident(k text,rest uuid,claim uuid,run uuid,why text,actor uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare owner uuid;
begin
  select principal_id into owner from hd_inventory.cashier_principals where role='admin' and revoked_at is null
    and valid_until>clock_timestamp() order by principal_id limit 1;
  insert into hd_inventory.fulfilment_incidents(incident_key,restaurant_id,claim_id,run_id,reason,owner_id,opened_by)
    values(k,rest,claim,run,why,coalesce(owner,actor),actor) on conflict do nothing;
  if not found then return false; end if;
  if why in ('ran_out','wrong_item','closed','refused_valid_pass') then
    -- Serialize incident threshold across separate runs of the same restaurant.
    perform 1 from hd_inventory.restaurants where id=rest for update;
    if (select count(*) from hd_inventory.fulfilment_incidents where restaurant_id=rest
      and reason in ('ran_out','wrong_item','closed','refused_valid_pass') and created_at>clock_timestamp()-interval '60 days')>=2 then
      update hd_inventory.restaurants set status='paused' where id=rest and status='active';
    end if;
  end if;
  return true;
end $$;

-- Internal helper, never granted: all callers first lock run then claim.
-- The payment ledger, not the typed code/amount, authorizes one full refund.
create function hd_inventory.start_test_claim_refund(target uuid,why text,payer_kind text) returns boolean
language plpgsql security definer set search_path='' as $$
declare c hd_inventory.claims%rowtype; r hd_inventory.drop_runs%rowtype; p hd_inventory.test_payments%rowtype;
begin
  select * into c from hd_inventory.claims where id=target;
  if not found then return false; end if;
  select * into r from hd_inventory.drop_runs where id=c.run_id for update;
  select * into c from hd_inventory.claims where id=target for update;
  if c.state not in ('paid','used','expired') or c.provider_paid_at is null then return false; end if;
  if c.state='expired' and (not c.retained_paid_units or why<>'admin_goodwill') then return false; end if;
  select * into p from hd_inventory.test_payments where session_id=c.test_session_id and claim_id=c.id for update;
  if not found or p.outcome<>'paid' then raise exception 'Missing settled payment evidence'; end if;
  insert into hd_inventory.test_refund_obligations(session_id,reason,payer) values(p.session_id,why,payer_kind) on conflict do nothing;
  if not found then return false; end if;
  update hd_inventory.test_payments set outcome='refund_pending' where session_id=p.session_id;
  update hd_inventory.claims set state='refund_pending',
    retained_paid_units=(c.state in ('used','expired') or clock_timestamp()>=r.closes_at) where id=c.id;
  insert into hd_inventory.fulfilment_effects(effect_key,claim_id,effect) values
    ('refund-earning:'||c.id,c.id,'earning_void_or_clawback'),('refund-apology:'||c.id,c.id,'apology_refund_pending') on conflict do nothing;
  return true;
end $$;

-- DealsPro's redeem_order_atomic conditional transition, strengthened with
-- restaurant authentication, run/claim lock order, window and offline audit.
create function hd_inventory.redeem_test_pass(code text,offline_list uuid default null,pickup_time timestamptz default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a hd_inventory.cashier_principals%rowtype; c hd_inventory.claims%rowtype; r hd_inventory.drop_runs%rowtype;
  target uuid; rest uuid; picked timestamptz; entered timestamptz; first_pick timestamptz; offline boolean:=offline_list is not null;
begin
  a:=hd_inventory.redemption_actor('cashier');
  perform pg_advisory_xact_lock(32101,a.login_oid::int);
  if (select count(*) from hd_inventory.cashier_code_failures where login_oid=a.login_oid
    and attempted_at>clock_timestamp()-interval '1 minute')>=5 then return jsonb_build_object('status','rate_limited'); end if;
  select p.claim_id,d.restaurant_id into target,rest from hd_inventory.private_passes p join hd_inventory.claims x on x.id=p.claim_id
    join hd_inventory.drop_runs z on z.id=x.run_id join hd_inventory.drops d on d.id=z.drop_id where p.token=code or p.text_code=upper(code);
  if not found or rest<>a.restaurant_id then
    insert into hd_inventory.cashier_code_failures(login_oid) values(a.login_oid);
    return jsonb_build_object('status','not_found');
  end if;
  select * into c from hd_inventory.claims where id=target;
  select * into r from hd_inventory.drop_runs where id=c.run_id for update;
  select * into c from hd_inventory.claims where id=target for update;
  entered:=clock_timestamp(); picked:=case when offline then pickup_time else entered end;
  -- Recheck login expiry after waiting for run/claim.
  a:=hd_inventory.redemption_actor('cashier');
  if offline then
    if pickup_time is null or not isfinite(pickup_time) or pickup_time>entered or entered>=r.use_ends_at+interval '24 hours'
      or not exists(select from hd_inventory.pickup_lists l join hd_inventory.pickup_list_items i on i.list_id=l.id
        where l.id=offline_list and l.run_id=r.id and i.claim_id=c.id and l.created_at<=pickup_time) then
      return jsonb_build_object('status','invalid_offline');
    end if;
  elsif pickup_time is not null then return jsonb_build_object('status','invalid_offline'); end if;
  if c.state='used' then
    if offline then perform hd_inventory.open_fulfilment_incident('offline:'||c.id,rest,c.id,r.id,'offline_conflict',a.principal_id); end if;
    select pickup_at into first_pick from hd_inventory.redemption_records where claim_id=c.id;
    return jsonb_build_object('status','already_used','usedAt',first_pick);
  end if;
  if c.state in ('refund_pending','refunded') or r.cancelled_at is not null then
    if offline then perform hd_inventory.open_fulfilment_incident('offline:'||c.id,rest,c.id,r.id,'offline_conflict',a.principal_id); end if;
    return jsonb_build_object('status',case when c.state='refunded' then 'refunded' when c.state='refund_pending' then 'refund_pending' else 'cancelled' end);
  end if;
  if c.state<>'paid' then return jsonb_build_object('status','expired'); end if;
  if picked<r.use_starts_at or picked>=r.use_ends_at then return jsonb_build_object('status','outside_window'); end if;
  update hd_inventory.claims set state='used' where id=c.id and state='paid';
  if not found then raise exception 'Redemption state changed'; end if;
  insert into hd_inventory.redemption_records(claim_id,pickup_at,actor_id,offline) values(c.id,picked,a.principal_id,offline);
  insert into hd_inventory.fulfilment_effects(effect_key,claim_id,effect) values
    ('used-earning:'||c.id,c.id,'earning_payable'),('feedback:'||c.id,c.id,'feedback_due');
  return jsonb_build_object('status','used','usedAt',picked,'units',c.units,'drop',c.name);
end $$;

create function hd_inventory.issue_test_pickup_list(target_run uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a hd_inventory.cashier_principals%rowtype; rest uuid; v_list uuid;
begin
  a:=hd_inventory.redemption_actor('cashier');
  select d.restaurant_id into rest from hd_inventory.drop_runs r join hd_inventory.drops d on d.id=r.drop_id
    where r.id=target_run and r.cancelled_at is null for update of r;
  if not found or rest<>a.restaurant_id or not exists(select from hd_inventory.test_final_counts where run_id=target_run) then
    raise exception 'Pickup list not available'; end if;
  a:=hd_inventory.redemption_actor('cashier');
  insert into hd_inventory.pickup_lists(run_id,actor_id) values(target_run,a.principal_id) returning id into v_list;
  insert into hd_inventory.pickup_list_items select v_list,c.id from hd_inventory.claims c
    join hd_inventory.private_passes p on p.claim_id=c.id where c.run_id=target_run and c.state='paid';
  return jsonb_build_object('listId',v_list,'items',coalesce((select jsonb_agg(jsonb_build_object('code',p.text_code,'units',c.units))
    from hd_inventory.pickup_list_items i join hd_inventory.private_passes p on p.claim_id=i.claim_id join hd_inventory.claims c on c.id=i.claim_id
    where i.list_id=v_list),'[]'::jsonb));
end $$;
create function hd_inventory.test_pickup_list_status(target_list uuid) returns setof jsonb
language plpgsql security definer set search_path='' as $$
declare a hd_inventory.cashier_principals%rowtype;
begin
  a:=hd_inventory.redemption_actor('cashier');
  return query select jsonb_build_object('code',p.text_code,'units',c.units,'valid',c.state='paid' and r.cancelled_at is null and clock_timestamp()<r.use_ends_at)
    from hd_inventory.pickup_lists l join hd_inventory.drop_runs r on r.id=l.run_id join hd_inventory.drops d on d.id=r.drop_id
    join hd_inventory.pickup_list_items i on i.list_id=l.id join hd_inventory.claims c on c.id=i.claim_id
    join hd_inventory.private_passes p on p.claim_id=c.id where l.id=target_list and d.restaurant_id=a.restaurant_id;
end $$;

-- Cashier cannot refund a used pass. Record an incident for admin without
-- invalidating it; if a scan races refund, run/claim lock winner is decisive.
create function hd_inventory.cannot_fulfil_test_pass(code text,why text) returns text
language plpgsql security definer set search_path='' as $$
declare a hd_inventory.cashier_principals%rowtype; c hd_inventory.claims%rowtype; rest uuid;
begin
  a:=hd_inventory.redemption_actor('cashier');
  if why not in ('ran_out','wrong_item','refused_valid_pass') or why is null then raise exception 'Invalid failure reason'; end if;
  perform pg_advisory_xact_lock(32101,a.login_oid::int);
  if (select count(*) from hd_inventory.cashier_code_failures where login_oid=a.login_oid
      and attempted_at>clock_timestamp()-interval '1 minute')>=5 then return 'rate_limited'; end if;
  select x.* into c from hd_inventory.private_passes p join hd_inventory.claims x on p.claim_id=x.id
    where p.text_code=upper(code) or p.token=code;
  if found then select d.restaurant_id into rest from hd_inventory.drop_runs r join hd_inventory.drops d on d.id=r.drop_id where r.id=c.run_id; end if;
  if c.id is null or rest<>a.restaurant_id then
    insert into hd_inventory.cashier_code_failures(login_oid) values(a.login_oid); return 'not_found'; end if;
  perform 1 from hd_inventory.drop_runs where id=c.run_id for update;
  select * into c from hd_inventory.claims where id=c.id for update;
  a:=hd_inventory.redemption_actor('cashier');
  if c.state not in ('paid','used') then return c.state; end if;
  perform hd_inventory.open_fulfilment_incident('failure:'||c.id,rest,c.id,c.run_id,why,a.principal_id);
  if c.state='used' then return 'admin_required'; end if;
  if hd_inventory.start_test_claim_refund(c.id,why,'restaurant') then return 'refund_pending'; end if;
  return 'refused';
end $$;

-- Admin cancellation atomically sets cancelled_at and creates full obligations
-- for all paid claims. Held sessions remain held until existing #319 recovery
-- obtains terminal provider evidence. #320 late payments see cancelled_at.
create function hd_inventory.cancel_test_run_internal(target_run uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare r hd_inventory.drop_runs%rowtype; c record;
begin
  select * into r from hd_inventory.drop_runs where id=target_run for update;
  if not found then return false; end if;
  if r.cancelled_at is null then update hd_inventory.drop_runs set cancelled_at=clock_timestamp() where id=r.id; end if;
  for c in select id from hd_inventory.claims where run_id=r.id and state='paid' order by id for update loop
    perform hd_inventory.start_test_claim_refund(c.id,'Run cancelled','restaurant');
  end loop;
  return true;
end $$;
create function hd_inventory.cancel_test_run(target_run uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform hd_inventory.redemption_actor('admin');
  perform 1 from hd_inventory.drop_runs where id=target_run for update;
  perform hd_inventory.redemption_actor('admin');
  return hd_inventory.cancel_test_run_internal(target_run);
end $$;
create function hd_inventory.close_test_restaurant(target_restaurant uuid,request_key uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare a hd_inventory.cashier_principals%rowtype; run record; affected int:=0;
begin
  a:=hd_inventory.redemption_actor('either');
  if request_key is null or target_restaurant is null or (a.role='cashier' and a.restaurant_id<>target_restaurant) then raise exception 'Not authorized'; end if;
  -- Serialize closure retries; lock all current runs in a deterministic order before
  -- incident/restaurant row, matching run->restaurant lock order of checkout.
  perform pg_advisory_xact_lock(32102,hashtext(target_restaurant::text));
  if exists(select from hd_inventory.fulfilment_incidents where incident_key='closure:'||target_restaurant||':'||request_key) then return false; end if;
  for run in select r.id from hd_inventory.drop_runs r join hd_inventory.drops d on d.id=r.drop_id
    where d.restaurant_id=target_restaurant and r.opens_at<=clock_timestamp() and r.use_ends_at>clock_timestamp()
      and r.cancelled_at is null and r.approved_at is not null order by r.id for update of r loop
    a:=hd_inventory.redemption_actor('either');
    perform hd_inventory.cancel_test_run_internal(run.id); affected:=affected+1;
  end loop;
  if affected=0 then return false; end if;
  perform hd_inventory.open_fulfilment_incident('closure:'||target_restaurant||':'||request_key,target_restaurant,null,null,'closed',a.principal_id);
  return true;
end $$;

create function hd_inventory.admin_refund_test_claim(target uuid,incident text default null,goodwill boolean default false) returns boolean
language plpgsql security definer set search_path='' as $$
declare a hd_inventory.cashier_principals%rowtype; c hd_inventory.claims%rowtype; i hd_inventory.fulfilment_incidents%rowtype; rest uuid; why text; payer text;
begin
  a:=hd_inventory.redemption_actor('admin');
  select * into c from hd_inventory.claims where id=target;
  if not found then return false; end if;
  perform 1 from hd_inventory.drop_runs where id=c.run_id for update;
  select * into c from hd_inventory.claims where id=target for update;
  a:=hd_inventory.redemption_actor('admin');
  select d.restaurant_id into rest from hd_inventory.drop_runs r join hd_inventory.drops d on d.id=r.drop_id where r.id=c.run_id;
  if goodwill is true then
    if c.state not in ('paid','used','expired') or c.provider_paid_at is null then return false; end if;
    -- Used-pass refunds must have a recorded incident even for goodwill.
    if c.state='used' and not exists(select from hd_inventory.fulfilment_incidents where incident_key=incident and claim_id=c.id) then return false; end if;
    why:='admin_goodwill'; payer:='hellodrop';
    perform hd_inventory.open_fulfilment_incident('goodwill:'||c.id,rest,c.id,c.run_id,why,a.principal_id);
  else
    select * into i from hd_inventory.fulfilment_incidents where incident_key=incident and claim_id=c.id;
    if not found then return false; end if;
    why:=i.reason; payer:=case when why in ('ran_out','wrong_item','closed','refused_valid_pass') then 'restaurant' else 'hellodrop' end;
  end if;
  return hd_inventory.start_test_claim_refund(c.id,why,payer);
end $$;

-- Preserve offline reconciliation opportunity for 24h. The pass is already
-- unavailable at pickup end; classify no-show after the offline entry deadline.
create function hd_inventory.expire_test_no_shows(target_run uuid) returns int
language plpgsql security definer set search_path='' as $$
declare r hd_inventory.drop_runs%rowtype; c record; n int:=0;
begin
  select * into r from hd_inventory.drop_runs where id=target_run for update;
  if not found or clock_timestamp()<r.use_ends_at+interval '24 hours' or r.cancelled_at is not null then return 0; end if;
  for c in select id from hd_inventory.claims where run_id=r.id and state='paid' order by id for update loop
    update hd_inventory.claims set state='expired',retained_paid_units=true where id=c.id;
    insert into hd_inventory.fulfilment_effects(effect_key,claim_id,effect) values('no-show:'||c.id,c.id,'earning_void_or_clawback') on conflict do nothing;
    n:=n+1;
  end loop;
  return n;
end $$;

-- O-3/O-4 narrow admin lookups and case resolution; customer number never
-- appears in cashier/list or public pass projections.
create function hd_inventory.admin_find_test_claims(search text) returns setof jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform hd_inventory.redemption_actor('admin');
  return query select jsonb_build_object('claimId',c.id,'phone',c.phone,'drop',c.name,'units',c.units,'state',c.state,
    'code',p.text_code,'usedAt',rr.pickup_at,'paidAt',c.provider_paid_at,'refundStatus',o.status,
    'refundRequestedAt',o.requested_at,'refundedAt',o.refunded_at)
    from hd_inventory.claims c left join hd_inventory.private_passes p on p.claim_id=c.id left join hd_inventory.redemption_records rr on rr.claim_id=c.id
    left join hd_inventory.test_refund_obligations o on o.session_id=c.test_session_id
    where c.phone=search or p.text_code=upper(search) order by c.created_at desc limit 100;
end $$;
create function hd_inventory.admin_test_incidents(filter_state text,owner uuid default null) returns setof jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform hd_inventory.redemption_actor('admin');
  return query select to_jsonb(i)||jsonb_build_object('phone',c.phone) from hd_inventory.fulfilment_incidents i
    left join hd_inventory.claims c on c.id=i.claim_id where (filter_state is null or i.state=filter_state) and (owner is null or i.owner_id=owner)
    order by i.created_at desc limit 100;
end $$;
create function hd_inventory.admin_resolve_test_incident(k text,note text) returns boolean
language plpgsql security definer set search_path='' as $$
declare a hd_inventory.cashier_principals%rowtype;
begin
  a:=hd_inventory.redemption_actor('admin');
  if nullif(btrim(note),'') is null or length(note)>2000 then raise exception 'Resolution required'; end if;
  update hd_inventory.fulfilment_incidents set state='resolved',resolution=note,resolved_at=clock_timestamp(),resolved_by=a.principal_id where incident_key=k and state='open';
  return found;
end $$;

-- Cancel unsent pass deliveries in the same transaction as invalidation.
create function hd_inventory.stop_invalid_pass_delivery() returns trigger language plpgsql set search_path='' as $$
begin
  if old.state='paid' and new.state<>'paid' then
    update hd_inventory.pass_delivery_jobs set result='failed',lease_id=null,lease_until=null where claim_id=new.id and result='pending';
  end if;
  if old.state<>'refund_pending' and new.state='refund_pending' then
    insert into hd_inventory.fulfilment_effects(effect_key,claim_id,effect) values
      ('refund-earning:'||new.id,new.id,'earning_void_or_clawback'),('refund-apology:'||new.id,new.id,'apology_refund_pending') on conflict do nothing;
  end if;
  return null;
end $$;
create trigger stop_invalid_pass_delivery after update of state on hd_inventory.claims for each row execute function hd_inventory.stop_invalid_pass_delivery();

create function hd_inventory.admin_open_test_incident(target uuid,why text) returns boolean
language plpgsql security definer set search_path='' as $$
declare a hd_inventory.cashier_principals%rowtype; c hd_inventory.claims%rowtype; rest uuid;
begin
  a:=hd_inventory.redemption_actor('admin');
  if why is null or why not in ('customer_support','ran_out','wrong_item','refused_valid_pass') then return false; end if;
  select * into c from hd_inventory.claims where id=target;
  if not found then return false; end if;
  perform 1 from hd_inventory.drop_runs where id=c.run_id for update;
  select d.restaurant_id into rest from hd_inventory.drop_runs r join hd_inventory.drops d on d.id=r.drop_id where r.id=c.run_id;
  return hd_inventory.open_fulfilment_incident(case when why='customer_support' then 'support:' else 'failure:' end||c.id,rest,c.id,c.run_id,why,a.principal_id);
end $$;

create or replace function hd_inventory.reconcile_test_payment(session_ref text) returns text
language plpgsql security definer set search_path='' as $$
declare p hd_inventory.test_payments%rowtype; c hd_inventory.claims%rowtype;
begin
  select * into p from hd_inventory.test_payments where session_id=session_ref;
  if not found then return 'unresolved'; end if;
  if p.claim_id is not null then
    select * into c from hd_inventory.claims where id=p.claim_id;
    perform 1 from hd_inventory.drop_runs where id=c.run_id for update;
    select * into c from hd_inventory.claims where id=p.claim_id for update;
  end if;
  select * into p from hd_inventory.test_payments where session_id=session_ref for update;
  if p.outcome='paid' and exists(select from hd_inventory.private_passes where claim_id=p.claim_id) then return 'pass'; end if;
  if exists(select from hd_inventory.test_refund_obligations where session_id=session_ref) then return 'refund_pending'; end if;
  if c.state='paid' and c.test_session_id=session_ref and p.outcome='paid' then
    perform hd_inventory.start_test_claim_refund(c.id,'Reconciliation: payment has no matching pass or refund','hellodrop');
  else
    insert into hd_inventory.test_refund_obligations(session_id,reason) values(session_ref,'Reconciliation: payment has no matching pass or refund') on conflict do nothing;
    update hd_inventory.test_payments set outcome='refund_pending' where session_id=session_ref;
  end if;
  insert into hd_inventory.payment_incidents(incident_key,reason) values('reconcile:'||session_ref,'Payment lacks pass or refund; full refund required') on conflict do nothing;
  return 'refund_pending';
end $$;

-- Test refund worker: stable attempt key across crashes, new key only after
-- a definitive provider failure, hourly retry, success only with matching
-- intent/full amount/currency/ref. No real money or sender invocation.
create function hd_inventory.lease_test_refund() returns jsonb
language plpgsql security definer set search_path='' as $$
declare o hd_inventory.test_refund_obligations%rowtype; a hd_inventory.test_refund_attempts%rowtype; p hd_inventory.test_payments%rowtype; lease uuid:=gen_random_uuid();
begin
  select * into o from hd_inventory.test_refund_obligations where status='pending' and next_at<=clock_timestamp()
    and (lease_until is null or lease_until<=clock_timestamp()) order by next_at,session_id limit 1 for update skip locked;
  if not found then return null; end if;
  select * into p from hd_inventory.test_payments where session_id=o.session_id;
  insert into hd_inventory.test_refund_attempts(session_id,attempt_no) values(o.session_id,o.attempt_no) on conflict do nothing;
  select * into a from hd_inventory.test_refund_attempts where session_id=o.session_id and attempt_no=o.attempt_no;
  update hd_inventory.test_refund_obligations set lease_id=lease,lease_until=clock_timestamp()+interval '1 minute' where session_id=o.session_id;
  return jsonb_build_object('sessionId',o.session_id,'intentId',p.intent_id,'amountCents',p.amount_cents,'currency',p.currency,
    'attempt',a.attempt_no,'key',a.idempotency_key,'providerRef',a.provider_ref,'leaseId',lease,'attemptCreatedAt',a.created_at);
end $$;
create function hd_inventory.finish_test_refund(session_ref text,lease uuid,receipt jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare p hd_inventory.test_payments%rowtype; c hd_inventory.claims%rowtype; o hd_inventory.test_refund_obligations%rowtype;
  a hd_inventory.test_refund_attempts%rowtype; ref text; result text; net int;
begin
  select * into p from hd_inventory.test_payments where session_id=session_ref;
  if not found then return false; end if;
  if p.claim_id is not null then
    select * into c from hd_inventory.claims where id=p.claim_id;
    perform 1 from hd_inventory.drop_runs where id=c.run_id for update;
    select * into c from hd_inventory.claims where id=p.claim_id for update;
  end if;
  select * into o from hd_inventory.test_refund_obligations where session_id=session_ref for update;
  if not found or o.status<>'pending' or o.lease_id is distinct from lease then return false; end if;
  select * into a from hd_inventory.test_refund_attempts where session_id=session_ref and attempt_no=o.attempt_no for update;
  ref:=receipt->>'id'; result:=receipt->>'status';
  if receipt->'livemode' is distinct from 'false'::jsonb or receipt->>'intentId' is distinct from p.intent_id or receipt->>'currency' is distinct from p.currency
    or receipt->'amountCents' is distinct from to_jsonb(p.amount_cents) or ref is null or ref !~ '^re_[A-Za-z0-9_]+$'
    or result is null or result not in ('pending','failed','succeeded') or (a.provider_ref is not null and a.provider_ref<>ref) then
    raise exception 'Refund evidence does not match full test payment';
  end if;
  update hd_inventory.test_refund_attempts set provider_ref=ref,status=result,updated_at=clock_timestamp()
    where session_id=session_ref and attempt_no=a.attempt_no;
  if result='succeeded' then
    update hd_inventory.test_refund_obligations set status='refunded',refunded_at=clock_timestamp(),lease_id=null,lease_until=null where session_id=session_ref;
    -- An orphan/mismatched extra session never changes another claim.
    if c.state='refund_pending' and c.test_session_id=session_ref then
      update hd_inventory.claims set state='refunded' where id=c.id;
      insert into hd_inventory.fulfilment_effects(effect_key,claim_id,effect) values('refund-confirmed:'||c.id,c.id,'refund_confirmed') on conflict do nothing;
    end if;
    select restaurant_net_cents into net from hd_inventory.test_settled_claims where claim_id=c.id and c.test_session_id=session_ref;
    insert into hd_inventory.refund_financial_effects values(session_ref,o.payer,p.amount_cents,
      case when o.payer='restaurant' then coalesce(net,0) else 0 end) on conflict do nothing;
  else
    update hd_inventory.test_refund_obligations set lease_id=null,lease_until=null,next_at=clock_timestamp()+interval '1 hour',
      attempt_no=attempt_no+case when result='failed' then 1 else 0 end where session_id=session_ref;
    if result='failed' then insert into hd_inventory.payment_incidents(incident_key,reason)
      values('refund-failed:'||session_ref||':'||a.attempt_no,'Full test refund failed; hourly retry required') on conflict do nothing; end if;
  end if;
  return true;
end $$;
create function hd_inventory.defer_test_refund(session_ref text,lease uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  update hd_inventory.test_refund_obligations set lease_id=null,lease_until=null,next_at=clock_timestamp()+interval '1 hour'
    where session_id=session_ref and lease_id=lease and status='pending';
  if not found then return false; end if;
  insert into hd_inventory.payment_incidents(incident_key,reason) values('refund-ambiguous:'||session_ref,'Refund response uncertain; reconcile same attempt before retry') on conflict do nothing;
  return true;
end $$;

create or replace function hd_inventory.get_test_pass(pass_token text) returns jsonb
language sql stable security definer set search_path='' as $$
  select p.snapshot||jsonb_build_object('token',p.token,'code',p.text_code,
    'available',c.state='paid' and r.cancelled_at is null and clock_timestamp()<r.use_ends_at,
    'status',case when c.state='paid' and r.cancelled_at is not null then 'cancelled'
      when c.state='paid' and clock_timestamp()>=r.use_ends_at then 'expired' else c.state end,'usedAt',rr.pickup_at)
  from hd_inventory.private_passes p join hd_inventory.claims c on c.id=p.claim_id join hd_inventory.drop_runs r on r.id=c.run_id
    left join hd_inventory.redemption_records rr on rr.claim_id=c.id where p.token=pass_token
$$;
do $$ declare t text; begin
  foreach t in array array['cashier_principals','cashier_code_failures','redemption_records','pickup_lists','pickup_list_items',
    'fulfilment_incidents','fulfilment_effects','test_settled_claims','refund_financial_effects','test_refund_attempts']
  loop execute format('alter table hd_inventory.%I enable row level security',t); end loop;
end $$;
revoke all on all tables in schema hd_inventory from public,anon,authenticated,service_role;
revoke all on all functions in schema hd_inventory from public,anon,authenticated,service_role;
