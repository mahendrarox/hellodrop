-- #322 | disposable candidate after 004. No external calls or runtime grants.
-- A provider snapshot is a complete per-run test export, in integer cents.
create table hd_inventory.test_exports (
  run_id uuid primary key references hd_inventory.drop_runs,
  rows_json jsonb not null, mismatch_id uuid, observed_at timestamptz not null default clock_timestamp()
);
create table hd_inventory.ops_alerts (
  key text primary key, category text not null, raised_at timestamptz not null default clock_timestamp()
);
create table hd_inventory.simulated_receipts (
  alert_key text references hd_inventory.ops_alerts, channel text check(channel in ('sms','email')),
  recipient text not null check(recipient='test-admin'), received_at timestamptz not null default clock_timestamp(),
  primary key(alert_key,channel)
);
create table hd_inventory.job_health (
  job text primary key, due_at timestamptz not null, last_result text not null check(last_result in ('ok','failed','scheduled'))
);
create function hd_inventory.alert_test_ops(k text,kind text) returns void
language sql set search_path='' as $$
  insert into hd_inventory.ops_alerts(key,category) values(k,kind) on conflict do nothing
$$;
create function hd_inventory.test_job_result(job_name text,expected_by timestamptz,result text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if job_name !~ '^[a-z_]{1,48}$' or not isfinite(expected_by) then raise exception 'Invalid job'; end if;
  insert into hd_inventory.job_health values(job_name,expected_by,result)
    on conflict(job) do update set due_at=excluded.due_at,last_result=excluded.last_result;
  if result='failed' then perform hd_inventory.alert_test_ops('failed:'||job_name||':'||extract(epoch from expected_by),'job_failed'); end if;
end $$;
-- The verified notice handlers report only an opaque attempt identifier.
-- Never store signatures, destination addresses or raw notice bodies here.
create function hd_inventory.report_test_fault(fault text,attempt uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if attempt is null or fault is null or fault not in ('payment_signature','sms_signature','payout_failed','job_failed')
    then raise exception 'Invalid fault'; end if;
  perform hd_inventory.alert_test_ops(fault||':'||attempt,fault);
end $$;
create function hd_inventory.monitor_test_ops() returns int
language plpgsql security definer set search_path='' as $$
declare n int;
begin
  insert into hd_inventory.ops_alerts(key,category)
    select 'late:'||job||':'||extract(epoch from due_at),'job_late' from hd_inventory.job_health where due_at<clock_timestamp()
    union all select 'hold:'||id,'stale_hold' from hd_inventory.claims where state='held' and created_at<clock_timestamp()-interval '10 minutes'
    union all select 'payment:'||incident_key,'payment_or_delivery_incident' from hd_inventory.payment_incidents
    union all select 'pickup:'||i.incident_key,'unanswered_incident' from hd_inventory.fulfilment_incidents i
      join hd_inventory.drop_runs r on r.id=i.run_id where i.state='open' and i.created_at<clock_timestamp()-interval '15 minutes'
      and clock_timestamp()>=r.use_starts_at and clock_timestamp()<r.use_ends_at
    on conflict do nothing;
  -- A fixed synthetic sink exercises BOTH channels. There is no transport.
  insert into hd_inventory.simulated_receipts(alert_key,channel,recipient)
    select a.key,v.channel,'test-admin' from hd_inventory.ops_alerts a cross join (values('sms'),('email')) v(channel)
    on conflict do nothing;
  get diagnostics n=row_count;
  return n;
end $$;

-- C-24. Compare full exports in both directions, including refund status.
-- A session with a foreign claim association must never contribute to sales.
create function hd_inventory.test_export_matches(target uuid) returns boolean
language sql stable set search_path='' as $$
  with observed as (
    select x->>'session' as sid,x->>'intent' as intent,x->>'currency' as currency,x->'amount' as amount,
      x->'refunded' as refunded,x->'processing' as processing,x->'chargeback' as chargeback
    from hd_inventory.test_exports e cross join lateral jsonb_array_elements(e.rows_json) x where e.run_id=target
  ), ledger as (
    select p.session_id as sid,p.intent_id,p.currency,p.amount_cents,
      case when o.status='refunded' then p.amount_cents else 0 end as refunded,
      c.test_session_id as bound,c.state,p.outcome,o.status as refund_status,pp.claim_id as pass
    from hd_inventory.test_payments p join hd_inventory.claims c on c.id=p.claim_id
    left join hd_inventory.private_passes pp on pp.claim_id=c.id
    left join hd_inventory.test_refund_obligations o on o.session_id=p.session_id where c.run_id=target
  )
  select exists(select from hd_inventory.test_exports where run_id=target and observed_at>=statement_timestamp()-interval '15 minutes')
    and not exists(select from observed full join ledger using(sid)
      where observed.sid is null or ledger.sid is null or intent is distinct from intent_id
      or observed.currency is distinct from ledger.currency or amount is distinct from to_jsonb(amount_cents)
      or observed.refunded is distinct from to_jsonb(ledger.refunded)
      or (outcome='paid' and (pass is null or bound is distinct from ledger.sid or state not in ('paid','used','expired')))
      or (outcome='refund_pending' and refund_status is null)
      or (bound=ledger.sid and refund_status='refunded' and state<>'refunded' and state<>'expired'))
    and not exists(select from hd_inventory.claims c where c.run_id=target and c.provider_paid_at is not null
      and not exists(select from hd_inventory.test_payments p where p.claim_id=c.id and p.session_id=c.test_session_id))
$$;
create function hd_inventory.import_test_export(target uuid,report jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare x jsonb; matches boolean; item record; episode uuid;
begin
  perform 1 from hd_inventory.drop_runs where id=target for update;
  if not found or report->'livemode' is distinct from 'false'::jsonb or report->'complete' is distinct from 'true'::jsonb
    or report->>'run' is distinct from target::text or jsonb_typeof(report->'payments') is distinct from 'array'
    then raise exception 'Require a complete test export for this run'; end if;
  for x in select jsonb_array_elements(report->'payments') loop
    if not (x ?& array['session','intent','amount','currency','refunded','chargeback','processing'])
      or coalesce(x->>'session','') !~ '^cs_test_[A-Za-z0-9]+$' or coalesce(x->>'intent','') !~ '^pi_[A-Za-z0-9_]+$'
      or x->>'currency' is distinct from 'usd'
      or exists(select from jsonb_each(x) f where f.key in ('amount','refunded','chargeback','processing')
        and (jsonb_typeof(f.value)<>'number' or f.value::text !~ '^[0-9]{1,9}$'))
      or (x->>'amount')::int<=0 or (x->>'chargeback')::int>(x->>'amount')::int
      then raise exception 'Invalid payment row'; end if;
  end loop;
  if exists(select from jsonb_array_elements(report->'payments') t group by t->>'session' having count(*)>1)
    or exists(select from jsonb_array_elements(report->'payments') t group by t->>'intent' having count(*)>1)
    then raise exception 'Duplicate provider row'; end if;
  -- Persist only the allow-listed fields, never card or contact data.
  insert into hd_inventory.test_exports(run_id,rows_json)
    select target,coalesce(jsonb_agg(jsonb_build_object('session',t->'session','intent',t->'intent','amount',t->'amount',
      'currency',t->'currency','refunded',t->'refunded','chargeback',t->'chargeback','processing',t->'processing') order by t->>'session'),'[]')
    from jsonb_array_elements(report->'payments') t
    on conflict(run_id) do update set rows_json=excluded.rows_json,observed_at=clock_timestamp();
  for item in select p.session_id from hd_inventory.test_payments p join hd_inventory.claims c on c.id=p.claim_id
    where c.run_id=target and p.outcome='paid' and not exists(select from hd_inventory.private_passes where claim_id=c.id) loop
    perform hd_inventory.reconcile_test_payment(item.session_id);
    perform hd_inventory.alert_test_ops('missing-pass:'||item.session_id,'reconciliation_mismatch');
  end loop;
  matches:=hd_inventory.test_export_matches(target);
  if not matches then
    update hd_inventory.test_exports set mismatch_id=coalesce(mismatch_id,gen_random_uuid()) where run_id=target returning mismatch_id into episode;
    perform hd_inventory.alert_test_ops('mismatch:'||episode,'reconciliation_mismatch');
  else
    update hd_inventory.test_exports set mismatch_id=null where run_id=target;
    insert into hd_inventory.fulfilment_effects(effect_key,claim_id,effect)
      select 'chargeback:'||p.session_id,p.claim_id,'earning_void_or_clawback'
      from jsonb_array_elements(report->'payments') t join hd_inventory.test_payments p on p.session_id=t->>'session'
      join hd_inventory.claims c on c.id=p.claim_id and c.test_session_id=p.session_id
      where (t->>'chargeback')::int>0 on conflict do nothing;
  end if;
  return matches;
end $$;

-- R-13 through R-24. Only a simulated transfer ledger is implemented.
create table hd_inventory.test_settlements (
  id uuid primary key default gen_random_uuid(),run_id uuid unique not null references hd_inventory.drop_runs,
  restaurant_id uuid not null references hd_inventory.restaurants,
  state text not null default 'pending' check(state in ('pending','sending','completed','failed')),
  due_at timestamptz not null, export_rows jsonb, statement jsonb, transfer_ref text unique, completed_at timestamptz,
  check((state='completed')=(completed_at is not null and transfer_ref is not null))
);
create table hd_inventory.test_run_summaries (
  run_id uuid primary key references hd_inventory.drop_runs, figures jsonb not null
);
create table hd_inventory.test_sale_lines (
  settlement_id uuid references hd_inventory.test_settlements, claim_id uuid unique references hd_inventory.claims,
  net_cents int not null check(net_cents>0),primary key(settlement_id,claim_id)
);
create table hd_inventory.test_debits (
  source_session text primary key references hd_inventory.refund_financial_effects,
  restaurant_id uuid not null references hd_inventory.restaurants, cents int not null check(cents>0),
  created_at timestamptz not null default clock_timestamp(), invoiced_at timestamptz
);
create table hd_inventory.test_debit_lines (
  source_session text references hd_inventory.test_debits, settlement_id uuid references hd_inventory.test_settlements,
  cents int not null check(cents>0),primary key(source_session,settlement_id)
);
create table hd_inventory.test_transfers (
  settlement_id uuid primary key references hd_inventory.test_settlements, restaurant_id uuid not null,
  cents int not null check(cents>=0), reference text not null unique, created_at timestamptz not null default clock_timestamp()
);
create table hd_inventory.test_statement_outbox (
  settlement_id uuid primary key references hd_inventory.test_settlements, statement jsonb not null,
  destination text not null default 'simulated-restaurant' check(destination='simulated-restaurant')
);
-- A refund arriving between provider acceptance and local completion is
-- accounted for by the completion path as well as this trigger.
create function hd_inventory.capture_test_debit() returns trigger language plpgsql set search_path='' as $$
begin
  if new.payer='restaurant' and new.next_settlement_adjustment_cents>0 then
    insert into hd_inventory.test_debits(source_session,restaurant_id,cents)
      select new.session_id,d.restaurant_id,new.next_settlement_adjustment_cents from hd_inventory.test_payments p
      join hd_inventory.claims c on c.id=p.claim_id and c.test_session_id=p.session_id
      join hd_inventory.drop_runs r on r.id=c.run_id join hd_inventory.drops d on d.id=r.drop_id
      where p.session_id=new.session_id on conflict do nothing;
  end if;
  return null;
end $$;
create trigger capture_test_debit after insert or update on hd_inventory.refund_financial_effects
  for each row execute function hd_inventory.capture_test_debit();

create function hd_inventory.prepare_test_settlement(target uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare r hd_inventory.drop_runs%rowtype; seller uuid; sid uuid;
begin
  select * into r from hd_inventory.drop_runs where id=target for update;
  if not found or r.use_ends_at>clock_timestamp() or r.approved_at is null then return null; end if;
  select restaurant_id into seller from hd_inventory.drops where id=r.drop_id;
  insert into hd_inventory.test_settlements(run_id,restaurant_id,due_at)
    values(target,seller,r.use_ends_at+interval '48 hours') on conflict do nothing;
  select id into sid from hd_inventory.test_settlements where run_id=target;
  -- Only purchase aggregates, no contacts. Later feedback and attribution
  -- ledgers are not wired. Null means unavailable, never an invented zero.
  insert into hd_inventory.test_run_summaries(run_id,figures)
    select target,jsonb_build_object('claims',count(*),'soldUnits',coalesce(sum(c.units),0),
      'soldOutSeconds',extract(epoch from r.first_sold_out_at-r.opens_at),
      'usedShare',avg((rr.claim_id is not null)::int),
      'newBuyerShare',avg((not exists(select from hd_inventory.claims old where old.phone=c.phone
        and old.provider_paid_at<c.provider_paid_at and old.run_id<>target))::int),
      'returningBuyerShare',avg((exists(select from hd_inventory.claims old where old.phone=c.phone
        and old.provider_paid_at<c.provider_paid_at and old.run_id<>target))::int),
      'creatorShare',null,'feedback',null,
      'incidents',(select count(*) from hd_inventory.fulfilment_incidents where run_id=target),
      'paidByHour',(select coalesce(jsonb_object_agg(hour_bucket,n),'{}') from
        (select date_trunc('hour',provider_paid_at) hour_bucket,count(*) n from hd_inventory.claims
          where run_id=target and provider_paid_at is not null group by 1) h))
    from hd_inventory.claims c left join hd_inventory.redemption_records rr on rr.claim_id=c.id
    where c.run_id=target and c.provider_paid_at is not null
    on conflict(run_id) do update set figures=excluded.figures;
  return sid;
end $$;

create function hd_inventory.test_settlement_block(target uuid) returns text
language plpgsql stable set search_path='' as $$
declare r hd_inventory.drop_runs%rowtype;
begin
  select * into r from hd_inventory.drop_runs where id=target;
  if not found or r.approved_at is null then return 'not_approved'; end if;
  if r.use_ends_at+interval '48 hours'>statement_timestamp() then return 'delay'; end if;
  if r.held_units>0 then return 'unresolved_hold'; end if;
  if exists(select from hd_inventory.claims c left join hd_inventory.test_payments p on p.claim_id=c.id
    left join hd_inventory.test_refund_obligations o on o.session_id=p.session_id
    where c.run_id=target and (c.state='refund_pending' or o.status='pending')) then return 'pending_refund'; end if;
  if exists(select from hd_inventory.payment_inbox e join hd_inventory.claims c on c.id::text=e.evidence->>'claimId'
    where c.run_id=target and e.result='pending') then return 'unprocessed_payment'; end if;
  if not hd_inventory.test_export_matches(target) then return 'reconciliation_required'; end if;
  return null;
end $$;

-- Only authenticated admins initiate or retry. Reconcile a prior sending or
-- failed settlement using the simulated provider ledger before rebuilding.
create function hd_inventory.admin_start_test_settlement(target uuid) returns text
language plpgsql security definer set search_path='' as $$
declare a hd_inventory.cashier_principals%rowtype; s hd_inventory.test_settlements%rowtype;
  r hd_inventory.drop_runs%rowtype; blocked text; gross int; refunded int; fee int; processing int;
  disputed int; balance int; line record; applied int; lines jsonb:='[]'; prior text;
begin
  perform hd_inventory.redemption_actor('admin');
  select * into r from hd_inventory.drop_runs where id=target for update;
  select * into s from hd_inventory.test_settlements where run_id=target for update;
  if not found then raise exception 'Prepare a finished run first'; end if;
  perform pg_advisory_xact_lock(32201,hashtext(s.restaurant_id::text));
  a:=hd_inventory.redemption_actor('admin');
  prior:=s.state;
  if prior='completed' then return 'completed'; end if;
  if prior in ('sending','failed') then return 'reconcile_first'; end if;
  blocked:=hd_inventory.test_settlement_block(target);
  if blocked is not null then return blocked; end if;
  if exists(select from hd_inventory.test_settlements t where t.restaurant_id=s.restaurant_id and t.state in ('sending','failed') and t.id<>s.id)
    then return 'previous_transfer_unresolved'; end if;
  -- Gross includes every payment associated with this run, even a duplicate
  -- session returned in full. Only canonical unrefunded sales become lines.
  select coalesce(sum(p.amount_cents),0),coalesce(sum(p.amount_cents) filter(where o.status='refunded'),0)
    into gross,refunded from hd_inventory.test_payments p join hd_inventory.claims c on c.id=p.claim_id
    left join hd_inventory.test_refund_obligations o on o.session_id=p.session_id where c.run_id=target;
  select coalesce(sum((x->>'processing')::int),0),coalesce(sum((x->>'chargeback')::int),0)
    into processing,disputed from hd_inventory.test_exports e cross join lateral jsonb_array_elements(e.rows_json) x where e.run_id=target;
  fee:=round((gross-refunded)*0.15)::int;
  balance:=gross-refunded-fee;
  -- Cents allocated using differences of cumulative rounding. The sum
  -- equals the rounded commission on the whole run, even for uneven prices.
  insert into hd_inventory.test_sale_lines(settlement_id,claim_id,net_cents)
    select s.id,id,amount-round(tot*0.15)+round((tot-amount)*0.15) from (
      select c.id,p.amount_cents amount,sum(p.amount_cents) over(order by c.id) tot
      from hd_inventory.claims c join hd_inventory.test_payments p on p.session_id=c.test_session_id and p.claim_id=c.id
      where c.run_id=target and p.outcome='paid') sales;
  if (select coalesce(sum(net_cents),0) from hd_inventory.test_sale_lines where settlement_id=s.id)<>balance
    then raise exception 'Settlement ledger mismatch'; end if;
  for line in select d.source_session,d.cents-coalesce((select sum(l.cents) from hd_inventory.test_debit_lines l
    where l.source_session=d.source_session),0) remaining from hd_inventory.test_debits d
    where d.restaurant_id=s.restaurant_id and d.invoiced_at is null
    order by d.created_at,d.source_session for update of d loop
    exit when balance=0;
    applied:=least(balance,line.remaining);
    if applied>0 then
      insert into hd_inventory.test_debit_lines values(line.source_session,s.id,applied);
      lines:=lines||jsonb_build_array(jsonb_build_object('source',line.source_session,'cents',applied));
      balance:=balance-applied;
    end if;
  end loop;
  update hd_inventory.test_settlements set state='sending',
    export_rows=(select rows_json from hd_inventory.test_exports where run_id=target),statement=jsonb_build_object(
    'gross',gross,'refunds',refunded,'eligible',gross-refunded,'commission',fee,'processing',processing,
    'creatorFees',0,'chargebacks',disputed,'adjustments',lines,'net',balance,'currency','usd') where id=s.id;
  insert into hd_inventory.audit(actor,actor_login,actor_role,restaurant_id,offer_version,action,target,before_data,after_data)
    values(a.principal_id::text,session_user,'admin',s.restaurant_id,r.offer_version,'settlement_started',s.id,
      jsonb_build_object('state',prior),jsonb_build_object('state','sending','net',balance));
  return 'sending';
end $$;

-- Provider simulator is committed independently. A crash after acceptance is
-- recoverable by reading the one durable receipt keyed by settlement UUID.
create function hd_inventory.simulate_test_transfer(sid uuid,fail_before_send boolean) returns text
language plpgsql security definer set search_path='' as $$
declare s hd_inventory.test_settlements%rowtype; run_ref uuid;
begin
  select run_id into run_ref from hd_inventory.test_settlements where id=sid;
  perform 1 from hd_inventory.drop_runs where id=run_ref for update;
  select * into s from hd_inventory.test_settlements where id=sid for update;
  if not found then raise exception 'Unknown settlement'; end if;
  if exists(select from hd_inventory.test_transfers where settlement_id=sid) then return 'accepted'; end if;
  if s.state<>'sending' then return 'reconcile_first'; end if;
  if fail_before_send is distinct from false or hd_inventory.test_settlement_block(run_ref) is not null
    or s.export_rows is distinct from (select rows_json from hd_inventory.test_exports where run_id=run_ref)
    or exists(select from hd_inventory.test_sale_lines l join hd_inventory.claims c on c.id=l.claim_id
      where l.settlement_id=sid and c.state not in ('paid','used','expired')) then
    update hd_inventory.test_settlements set state='failed' where id=sid;
    perform hd_inventory.alert_test_ops('settlement:'||sid,'settlement_failed');
    return 'failed';
  end if;
  insert into hd_inventory.test_transfers values(sid,s.restaurant_id,(s.statement->>'net')::int,'sim_'||sid,clock_timestamp());
  return 'accepted';
end $$;

create function hd_inventory.reconcile_test_transfer(sid uuid) returns text
language plpgsql security definer set search_path='' as $$
declare s hd_inventory.test_settlements%rowtype; t hd_inventory.test_transfers%rowtype; run_ref uuid;
begin
  select run_id into run_ref from hd_inventory.test_settlements where id=sid;
  perform 1 from hd_inventory.drop_runs where id=run_ref for update;
  select * into s from hd_inventory.test_settlements where id=sid for update;
  if not found then raise exception 'Unknown settlement'; end if;
  if s.state in ('pending','completed') then return s.state; end if;
  perform pg_advisory_xact_lock(32201,hashtext(s.restaurant_id::text));
  select * into t from hd_inventory.test_transfers where settlement_id=sid;
  if not found then
    -- Only valid for this authoritative, local simulation. Unknown network
    -- results must never be interpreted as a definitive unpaid response.
    delete from hd_inventory.test_sale_lines where settlement_id=sid;
    delete from hd_inventory.test_debit_lines where settlement_id=sid;
    update hd_inventory.test_settlements set state='pending',statement=null,export_rows=null where id=sid;
    return 'pending';
  end if;
  if t.restaurant_id<>s.restaurant_id or t.cents<>(s.statement->>'net')::int then
    perform hd_inventory.alert_test_ops('transfer:'||sid,'transfer_mismatch'); return 'mismatch';
  end if;
  insert into hd_inventory.test_settled_claims(claim_id,restaurant_net_cents)
    select claim_id,net_cents from hd_inventory.test_sale_lines where settlement_id=sid;
  update hd_inventory.refund_financial_effects f set next_settlement_adjustment_cents=l.net_cents
    from hd_inventory.test_sale_lines l join hd_inventory.claims c on c.id=l.claim_id
    where l.settlement_id=sid and f.session_id=c.test_session_id and f.payer='restaurant';
  update hd_inventory.test_settlements set state='completed',transfer_ref=t.reference,completed_at=t.created_at where id=sid;
  insert into hd_inventory.test_statement_outbox(settlement_id,statement)
    values(sid,s.statement||jsonb_build_object('run',s.run_id,'reference',t.reference,'completedAt',t.created_at,'status','completed'));
  return 'completed';
end $$;

-- Outstanding restaurant debits are due for simulated invoicing after 30 days.
-- Never invoice a reserved line while a transfer outcome is still uncertain.
alter table hd_inventory.test_debits add column invoice_cents int check(invoice_cents>0);
create function hd_inventory.invoice_test_debits(seller uuid) returns int
language plpgsql security definer set search_path='' as $$
declare n int;
begin
  perform pg_advisory_xact_lock(32201,hashtext(seller::text));
  if exists(select from hd_inventory.test_settlements where restaurant_id=seller and state in ('sending','failed')) then return 0; end if;
  with due as (
    select d.source_session,d.cents-coalesce(sum(l.cents),0) as remaining
    from hd_inventory.test_debits d left join hd_inventory.test_debit_lines l using(source_session)
    where d.restaurant_id=seller and d.invoiced_at is null and d.created_at<=clock_timestamp()-interval '30 days'
    group by d.source_session
  )
  update hd_inventory.test_debits d set invoiced_at=clock_timestamp(),invoice_cents=due.remaining
    from due where d.source_session=due.source_session and due.remaining>0;
  get diagnostics n=row_count;
  return n;
end $$;
create function hd_inventory.admin_test_statements(filter_state text) returns setof jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform hd_inventory.redemption_actor('admin');
  return query select jsonb_build_object('run',s.run_id,'settlement',s.id,'state',s.state,'due',s.due_at,
    'statement',s.statement,'reference',s.transfer_ref,'completedAt',s.completed_at,'summary',b.figures,
    'block',case when s.state='pending' then hd_inventory.test_settlement_block(s.run_id) end)
    from hd_inventory.test_settlements s join hd_inventory.test_run_summaries b on b.run_id=s.run_id
    where filter_state is null or s.state=filter_state order by s.due_at desc,s.id;
end $$;
create function hd_inventory.admin_test_reconcile(target uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a hd_inventory.cashier_principals%rowtype; r hd_inventory.drop_runs%rowtype;
  f hd_inventory.test_final_counts%rowtype; seller uuid; ok boolean; report jsonb;
begin
  perform hd_inventory.redemption_actor('admin');
  select * into r from hd_inventory.drop_runs where id=target for update;
  if not found then raise exception 'Unknown run'; end if;
  a:=hd_inventory.redemption_actor('admin');
  select restaurant_id into seller from hd_inventory.drops where id=r.drop_id;
  perform hd_inventory.record_test_final_count(target);
  select * into f from hd_inventory.test_final_counts where run_id=target;
  ok:=hd_inventory.test_export_matches(target);
  if not ok then perform hd_inventory.alert_test_ops('admin-check:'||target,'reconciliation_mismatch'); end if;
  report:=jsonb_build_object('matched',ok,'held',r.held_units,'paid',r.paid_units,
    'initialCount',f.initial_units,'currentCount',f.current_units,'excludedAtCutoff',f.unresolved_units,
    'phoneConfirmations',(select count(*) from hd_inventory.test_count_adjustments where run_id=target),
    'refundsPending',(select count(*) from hd_inventory.test_refund_obligations o join hd_inventory.test_payments p using(session_id)
      join hd_inventory.claims c on c.id=p.claim_id where c.run_id=target and o.status='pending'));
  insert into hd_inventory.audit(actor,actor_login,actor_role,restaurant_id,offer_version,action,target,before_data,after_data)
    values(a.principal_id::text,session_user,'admin',seller,r.offer_version,'run_reconciled',target,'{}',report);
  return report;
end $$;
-- Admin pause actions use the same singleton and row lock as reserve_test_hold.
create table hd_inventory.test_pause_history (
  id uuid primary key default gen_random_uuid(), admin_id uuid not null, scope text not null,
  target uuid, paused boolean not null, changed_at timestamptz not null default clock_timestamp()
);
create function hd_inventory.admin_test_pause(scope_name text,object_id uuid,stop boolean) returns void
language plpgsql security definer set search_path='' as $$
declare a hd_inventory.cashier_principals%rowtype;
begin
  perform hd_inventory.redemption_actor('admin');
  perform 1 from hd_inventory.checkout_control where singleton for update;
  a:=hd_inventory.redemption_actor('admin');
  if scope_name='global' and object_id is null then
    update hd_inventory.checkout_control set paused=stop where singleton;
  elsif scope_name='area' and exists(select from hd_inventory.areas where id=object_id) then
    update hd_inventory.checkout_control set paused_areas=array_remove(paused_areas,object_id)||
       case when stop then array[object_id] else '{}'::uuid[] end where singleton;
  elsif scope_name='run' and exists(select from hd_inventory.drop_runs where id=object_id) then
    update hd_inventory.checkout_control set paused_runs=array_remove(paused_runs,object_id)||
       case when stop then array[object_id] else '{}'::uuid[] end where singleton;
  else raise exception 'Invalid pause scope'; end if;
  insert into hd_inventory.test_pause_history(admin_id,scope,target,paused) values(a.principal_id,scope_name,object_id,stop);
end $$;
do $$ declare t text; begin
  foreach t in array array['test_exports','ops_alerts','simulated_receipts','job_health','test_settlements',
    'test_run_summaries','test_sale_lines','test_debits','test_debit_lines','test_transfers','test_statement_outbox','test_pause_history']
  loop execute format('alter table hd_inventory.%I enable row level security',t); end loop;
end $$;
revoke all on all tables in schema hd_inventory from public,anon,authenticated,service_role;
revoke all on all functions in schema hd_inventory from public,anon,authenticated,service_role;
