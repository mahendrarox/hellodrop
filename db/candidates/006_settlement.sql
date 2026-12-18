-- #322. Disposable local database only. Apply after 001–005 in a transaction.
-- Monetary amounts are integer USD cents. No network, grants, credentials or transfers.
create table hd_inventory.finance_settings(
 singleton boolean primary key default true check(singleton),
 delay_days int not null default 2 check(delay_days>=2),
 freshness_minutes int not null default 15 check(freshness_minutes between 1 and 15)
);
insert into hd_inventory.finance_settings default values;
create table hd_inventory.run_economics(
 run_id uuid references hd_inventory.drop_runs, version uuid, primary key(run_id,version),
 rate int not null check(rate between 1 and 100), processing int not null check(processing>=0),
 creator int not null check(creator>=0), other_cost int not null check(other_cost>=0),
 projected int not null, reviewer uuid not null, override_note text,
 check(projected>=0 or nullif(btrim(override_note),'') is not null)
);
create function hd_inventory.review_margin(p_admin uuid,p_run uuid,p_version uuid,p_processing int,p_other int,p_note text default null)
returns int language plpgsql security definer set search_path='' as $$
declare actor uuid; r hd_inventory.drop_runs%rowtype; cfg hd_inventory.creator_settings%rowtype; contribution int;
begin
 actor:=hd_inventory.require_staff(p_admin,'admin',null);
 select * into strict r from hd_inventory.drop_runs where id=p_run for update;
 if p_processing is null or p_other is null or p_processing<0 or p_other<0 then raise exception 'Costs must be nonnegative'; end if;
 if r.offer_version is distinct from p_version or r.approved_at is not null or r.cancelled_at is not null then
   raise exception 'Review the current draft'; end if;
 select * into strict cfg from hd_inventory.creator_settings;
 -- Budget for one unit and the highest published creator rate.
 contribution:=round(r.price_cents*cfg.commission_pct/100.0)-p_processing-p_other-cfg.new_cents;
 if contribution<0 and (nullif(btrim(p_note),'') is null or not exists(
   select from hd_inventory.approval_authorities where principal_id=actor and gate='founder'
     and revoked_at is null and clock_timestamp() between valid_from and expires_at))
 then raise exception 'Negative contribution requires a founder budget note'; end if;
 insert into hd_inventory.run_economics values(p_run,p_version,cfg.commission_pct,p_processing,cfg.new_cents,p_other,contribution,actor,p_note)
 on conflict(run_id,version) do update set rate=excluded.rate,processing=excluded.processing,creator=excluded.creator,
   other_cost=excluded.other_cost,projected=excluded.projected,reviewer=excluded.reviewer,override_note=excluded.override_note;
 insert into hd_inventory.audit(actor,action,target,decision_version,before_data,after_data)
 values(actor::text,'margin_review',p_run,p_version,'{}',jsonb_build_object('projected_cents',contribution,'override',contribution<0));
 return contribution;
end $$;
create function hd_inventory.check_margin() returns trigger language plpgsql set search_path='' as $$
begin
 if new.approved_at is not null and old.approved_at is null and not exists(
   select from hd_inventory.run_economics e join hd_inventory.creator_settings s on s.commission_pct=e.rate and s.new_cents<=e.creator
    where e.run_id=new.id and e.version=new.offer_version)
 then raise exception 'Current margin review required'; end if;
 return new;
end $$;
create trigger zz_margin before update on hd_inventory.drop_runs for each row execute function hd_inventory.check_margin();
create function hd_inventory.check_creator_budget() returns trigger language plpgsql set search_path='' as $$
begin
 if not exists(select from hd_inventory.run_economics e join hd_inventory.drop_runs r on r.id=e.run_id
   where e.run_id=new.run_id and e.version=new.version and new.new_cents<=e.creator
     and new.commission_cents=round(r.price_cents*e.rate/100.0)
     and new.variable_cost_cents<=e.processing+e.other_cost)
 then raise exception 'Creator terms exceed run budget'; end if;
 return new;
end $$;
create trigger creator_budget before insert on hd_inventory.creator_offers for each row execute function hd_inventory.check_creator_budget();

create table hd_inventory.finance_outbox(
 id uuid primary key default gen_random_uuid(),run_id uuid references hd_inventory.drop_runs,
 topic text not null, event_key text not null, recipient text not null check(recipient in ('admin','restaurant')),
 channel text not null check(channel in ('sms','email')), payload jsonb not null default '{}',
 queued_at timestamptz not null default clock_timestamp(), simulated_at timestamptz,
 unique(event_key,channel)
);
create function hd_inventory.alert_finance(p_run uuid,p_topic text,p_key text) returns void
language sql set search_path='' as $$
 insert into hd_inventory.finance_outbox(run_id,topic,event_key,recipient,channel)
 select p_run,p_topic,p_topic||':'||p_key,'admin',ch from unnest(array['sms','email']) ch on conflict do nothing
$$;
create table hd_inventory.final_counts(
 run_id uuid primary key references hd_inventory.drop_runs,units int not null, excluded int not null,
 sent_at timestamptz not null default clock_timestamp()
);
create function hd_inventory.finalize_count(p_run uuid) returns int language plpgsql security definer set search_path='' as $$
declare r hd_inventory.drop_runs%rowtype; n int; t timestamptz;
begin
 select * into strict r from hd_inventory.drop_runs where id=p_run for update;
 select units into n from hd_inventory.final_counts where run_id=p_run;
 if found then return n; end if;
 t:=clock_timestamp();
 if r.cancelled_at is not null or r.approved_at is null or t<r.closes_at or
   (r.held_units>0 and t<r.closes_at+make_interval(mins=>hd_inventory.count_confirm_minutes())) then return null; end if;
 select coalesce(sum(units),0) into n from hd_inventory.claims where run_id=p_run and status in ('paid','used');
 insert into hd_inventory.final_counts values(p_run,n,r.held_units,t);
 update hd_inventory.drop_runs set final_count_sent_at=t where id=p_run;
 insert into hd_inventory.finance_outbox(run_id,topic,event_key,recipient,channel,payload)
 values(p_run,'final_count','count:'||p_run,'restaurant','sms',jsonb_build_object('units',n,'item',r.name,'start',r.use_starts_at,'end',r.use_ends_at));
 if r.held_units>0 then perform hd_inventory.alert_finance(p_run,'unresolved_at_cutoff',p_run::text); end if;
 return n;
end $$;
create function hd_inventory.count_change() returns trigger language plpgsql set search_path='' as $$
declare delta int; total int;
begin
 if new.status=old.status then return null; end if;
 delta:=case when old.status='held' and new.status='paid' then new.units
     when old.status='paid' and new.status='refund_pending' then -new.units else 0 end;
 if delta=0 then return null; end if;
 update hd_inventory.final_counts set units=units+delta where run_id=new.run_id
   and exists(select from hd_inventory.drop_runs where id=new.run_id and use_ends_at>clock_timestamp() and cancelled_at is null)
   returning units into total;
 if found then
   if delta>0 then perform hd_inventory.alert_finance(new.run_id,'confirm_count_change',new.id::text); end if;
   insert into hd_inventory.finance_outbox(run_id,topic,event_key,recipient,channel,payload)
    values(new.run_id,'count_changed','count:'||new.id||':'||new.status,'restaurant','sms',jsonb_build_object('units',total,'change',delta))
    on conflict do nothing;
 end if;
 return null;
end $$;
create trigger count_change after update on hd_inventory.claims for each row execute function hd_inventory.count_change();

create table hd_inventory.settlements(
 id uuid primary key default gen_random_uuid(),run_id uuid unique not null references hd_inventory.drop_runs,
 restaurant_id uuid not null references hd_inventory.restaurants,
 state text not null default 'pending' check(state in ('pending','sending','completed','failed')),
 due_at timestamptz not null, checked_at timestamptz, matched boolean not null default false,
 gross int not null default 0, refunds int not null default 0, protection int not null default 0,
 chargebacks int not null default 0, commission int not null default 0, processing int not null default 0,
 creator_fees int not null default 0,other_cost int not null default 0,adjustments int not null default 0,
 net int not null default 0 check(net>=0), contribution int not null default 0,
 attempt uuid, lease_until timestamptz, attempts int not null default 0, transfer_ref text unique,completed_at timestamptz,
 check((state='completed')=(completed_at is not null)),
 check(state<>'completed' or net=0 or transfer_ref is not null)
);
create table hd_inventory.run_summaries(
 run_id uuid primary key references hd_inventory.drop_runs, facts jsonb not null, saved_at timestamptz not null default clock_timestamp()
);
create function hd_inventory.close_run(p_run uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare r hd_inventory.drop_runs%rowtype; sid uuid;
begin
 select * into strict r from hd_inventory.drop_runs where id=p_run for update;
 if clock_timestamp()<r.use_ends_at or r.approved_at is null then return null; end if;
 perform hd_inventory.close_no_shows(p_run);
 insert into hd_inventory.settlements(run_id,restaurant_id,due_at)
   select r.id,d.restaurant_id,r.use_ends_at+make_interval(days=>s.delay_days) from hd_inventory.drops d
     cross join hd_inventory.finance_settings s where d.id=r.drop_id on conflict(run_id) do nothing;
 select id into strict sid from hd_inventory.settlements where run_id=p_run;
 insert into hd_inventory.run_summaries(run_id,facts)
 select p_run,jsonb_build_object('claims',count(*),'units',coalesce(sum(c.units),0),
   'new_buyers',count(distinct c.customer_id) filter(where fp.claim_id=c.id),
   'buyers',count(distinct c.customer_id),'creator_claims',count(c.attributed_creator_id),
   'pickups',count(p.claim_id),'sold_out_seconds',extract(epoch from r.first_sold_out_at-r.opens_at),
   'feedback_score',null,'paid_at',(select jsonb_agg(x.paid_at order by x.paid_at) from hd_inventory.claims x where x.run_id=p_run and x.pass_token is not null),
   'incidents',(select count(*) from hd_inventory.incidents i join hd_inventory.claims ci on ci.id=i.claim_id where ci.run_id=p_run))
 from hd_inventory.claims c left join hd_inventory.first_purchases fp on fp.customer_id=c.customer_id
 left join hd_inventory.pickups p on p.claim_id=c.id where c.run_id=p_run and c.pass_token is not null
 on conflict(run_id) do update set facts=excluded.facts,saved_at=clock_timestamp();
 return sid;
end $$;

-- Trusted provider statement, scoped to one run. Unknown payment evidence
-- is quarantined for full refund only after ruling out pending checkouts.
create table hd_inventory.reconciliation_gaps(
 run_id uuid references hd_inventory.drop_runs,payment_ref text,amount_cents int not null check(amount_cents>0),
 reason text not null,first_seen timestamptz not null default clock_timestamp(),cleared_at timestamptz,
 primary key(run_id,payment_ref)
);
create table hd_inventory.unmatched_refunds(
 payment_ref text primary key,run_id uuid not null references hd_inventory.drop_runs,
 amount_cents int not null check(amount_cents>0),refund_ref text unique,created_at timestamptz not null default clock_timestamp()
);
create table hd_inventory.chargebacks(
 claim_id uuid primary key references hd_inventory.claims,provider_ref text unique not null,
 amount_cents int not null check(amount_cents>0),restaurant_fault boolean not null,created_at timestamptz not null default clock_timestamp()
);
-- The existing adjustment table now supports a documented dispute as well
-- as a completed refund. Its original disbursement FK and unique key remain.
alter table hd_inventory.refund_adjustments drop constraint refund_adjustments_claim_id_fkey;
alter table hd_inventory.refund_adjustments add foreign key(claim_id) references hd_inventory.claims;
create function hd_inventory.record_chargeback(p_claim uuid,p_ref text,p_amount int)
returns void language plpgsql security definer set search_path='' as $$
declare c hd_inventory.claims%rowtype; fault boolean;
begin
 perform 1 from hd_inventory.drop_runs r join hd_inventory.claims x on x.run_id=r.id where x.id=p_claim for update of r;
 select * into strict c from hd_inventory.claims where id=p_claim for update;
 if c.payment_ref is null or p_amount is distinct from c.amount_cents or p_ref is null or p_ref !~ '^dp_[A-Za-z0-9_]+$'
 then raise exception 'Invalid dispute evidence'; end if;
 if exists(select from hd_inventory.chargebacks where claim_id=p_claim and provider_ref<>p_ref) then raise exception 'Conflicting dispute'; end if;
 fault:=exists(select from hd_inventory.incidents where claim_id=p_claim and kind in ('wrong_item','ran_out','refused','closed'));
 insert into hd_inventory.chargebacks(claim_id,provider_ref,amount_cents,restaurant_fault) values(p_claim,p_ref,p_amount,fault)
   on conflict(claim_id) do nothing;
 if not found then return; end if;
 update hd_inventory.creator_earnings set state='void',reason='chargeback' where claim_id=p_claim and state not in ('paid','void');
 insert into hd_inventory.refund_adjustments(claim_id,recipient,amount_cents,payout_record)
   select claim_id,recipient,-amount_cents,payout_record from hd_inventory.disbursed_claim_amounts
   where claim_id=p_claim and (recipient='creator' or fault) on conflict do nothing;
 update hd_inventory.settlements set matched=false where run_id=c.run_id and state<>'completed';
 perform hd_inventory.alert_finance(c.run_id,'chargeback',p_claim::text);
end $$;

create function hd_inventory.reconcile_money(p_run uuid,p_rows jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare x record; bad boolean:=false; why text; fees int:=0; t timestamptz; r hd_inventory.drop_runs%rowtype;
begin
 select * into strict r from hd_inventory.drop_runs where id=p_run for update;
 t:=clock_timestamp();
 if exists(select from jsonb_to_recordset(p_rows) as a(refund text) where refund is not null group by refund having count(*)>1)
   then raise exception 'Duplicate provider refund'; end if;
 if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Complete provider snapshot required'; end if;
 if exists(select from jsonb_to_recordset(p_rows) as a(payment text) group by payment having count(*)>1)
   then raise exception 'Duplicate provider payment'; end if;
 update hd_inventory.reconciliation_gaps set cleared_at=t where run_id=p_run and cleared_at is null;
 for x in
   with local_money as (
     select c.id,c.payment_ref,c.amount_cents,c.status,c.pass_token is not null as issued,
       f.provider_ref as refund_ref,f.state as refund_state,cb.provider_ref as dispute_ref
     from hd_inventory.claims c left join hd_inventory.refunds f on f.claim_id=c.id
     left join hd_inventory.chargebacks cb on cb.claim_id=c.id where c.run_id=p_run and c.payment_ref is not null
   ), evidence as (
     select * from jsonb_to_recordset(p_rows) as e(payment text,amount int,fee int,currency text,refund text,refunded int,dispute text)
   )
   select l.*,e.* from local_money l full join evidence e on l.payment_ref=e.payment
 loop
   why:=null;
   if x.payment is null and x.id is null then raise exception 'Missing payment reference'; end if;
   if x.payment is null then why:='missing_provider_payment';
   elsif x.payment !~ '^pi_[A-Za-z0-9_]+$' or x.amount is null or x.amount<=0 or x.fee is null or x.fee<0
     or x.currency is distinct from 'usd' then raise exception 'Invalid provider evidence';
   elsif x.id is null then
     if exists(select from hd_inventory.claims where payment_ref=x.payment)
       or exists(select from hd_inventory.late_paid_review where payment_ref=x.payment)
       or r.held_units>0 then why:='unresolved_payment';
     elsif x.dispute is null and x.refund is not null and x.refunded=x.amount and x.refund ~ '^re_[a-zA-Z0-9_]+$' then
       update hd_inventory.unmatched_refunds set refund_ref=x.refund where payment_ref=x.payment and run_id=p_run
         and amount_cents=x.amount and (refund_ref is null or refund_ref=x.refund);
       if not found then why:='unknown_refund'; end if;
     elsif x.refund is null and x.refunded=0 and x.dispute is null then
       if exists(select from hd_inventory.unmatched_refunds where payment_ref=x.payment and
          (amount_cents<>x.amount or run_id<>p_run or refund_ref is not null)) then why:='orphan_mismatch';
       else
       insert into hd_inventory.unmatched_refunds(payment_ref,run_id,amount_cents) values(x.payment,p_run,x.amount) on conflict do nothing;
       why:='orphan_refund_due'; end if;
     else why:='orphan_mismatch'; end if;
   elsif x.amount<>x.amount_cents then why:='payment_amount';
   elsif x.refund_state in ('pending','failed') then why:='refund_pending';
   elsif (x.refund,x.refunded) is distinct from (x.refund_ref,case when x.refund_state='completed' then x.amount_cents else 0 end)
     then why:='refund_mismatch';
   elsif x.dispute is not null and x.refund is not null then why:='refund_and_dispute';
   elsif x.dispute is distinct from x.dispute_ref then why:='dispute_mismatch';
   elsif not x.issued and x.refund_state is distinct from 'completed' then why:='missing_pass';
   end if;
   fees:=fees+coalesce(x.fee,0);
   if why is not null then
     bad:=true;
     insert into hd_inventory.reconciliation_gaps(run_id,payment_ref,amount_cents,reason)
       values(p_run,coalesce(x.payment,x.payment_ref),coalesce(x.amount,x.amount_cents),why)
       on conflict(run_id,payment_ref) do update set reason=excluded.reason,amount_cents=excluded.amount_cents,cleared_at=null;
     perform hd_inventory.alert_finance(p_run,why,p_run::text||':'||coalesce(x.payment,x.payment_ref));
   end if;
 end loop;
 if exists(select from hd_inventory.unmatched_refunds u where u.run_id=p_run and
   (u.refund_ref is null or not exists(select from jsonb_array_elements(p_rows) a where a->>'payment'=u.payment_ref)))
   then bad:=true; end if;
 update hd_inventory.settlements set checked_at=t,matched=not bad,processing=case when state='pending' then fees else processing end
   where run_id=p_run and state<>'completed';
 return not bad;
end $$;

-- Freeze each claim's exact share. Cumulative rounding makes the sum
-- equal to the rounded run commission even for prices with odd cents.
create table hd_inventory.settlement_lines(
 settlement_id uuid not null references hd_inventory.settlements,claim_id uuid primary key references hd_inventory.claims,
 amount_cents int not null check(amount_cents>=0),protected boolean not null
);
create table hd_inventory.restaurant_debits(
 claim_id uuid primary key references hd_inventory.settlement_lines,
 restaurant_id uuid not null references hd_inventory.restaurants,amount_cents int not null check(amount_cents>0),
 created_at timestamptz not null default clock_timestamp(),applied_to uuid references hd_inventory.settlements,
 invoiced_at timestamptz,check(applied_to is null or invoiced_at is null)
);
create function hd_inventory.capture_debits(p_run uuid) returns void language sql set search_path='' as $$
 insert into hd_inventory.restaurant_debits(claim_id,restaurant_id,amount_cents)
 select l.claim_id,s.restaurant_id,l.amount_cents from hd_inventory.settlement_lines l
 join hd_inventory.settlements s on s.id=l.settlement_id
 left join hd_inventory.refunds f on f.claim_id=l.claim_id
 left join hd_inventory.chargebacks b on b.claim_id=l.claim_id
 where s.run_id=p_run and s.state='completed' and l.amount_cents>0
 and ((f.state='completed' and f.bearer='restaurant') or b.restaurant_fault) on conflict do nothing
$$;
create function hd_inventory.invalidate_money() returns trigger language plpgsql set search_path='' as $$
declare rid uuid;
begin
 if tg_table_name='claims' then
   if new.status=old.status then return null; end if;
   rid:=new.run_id;
 else select run_id into strict rid from hd_inventory.claims where id=new.claim_id; end if;
 update hd_inventory.settlements set matched=false where run_id=rid and state<>'completed';
 perform hd_inventory.capture_debits(rid);
 return null;
end $$;
create trigger recheck_money after update of status on hd_inventory.claims for each row execute function hd_inventory.invalidate_money();
create trigger recheck_dispute after insert on hd_inventory.chargebacks for each row execute function hd_inventory.invalidate_money();
create function hd_inventory.invoice_overdue() returns void language sql set search_path='' as $$
 with due as (
   update hd_inventory.restaurant_debits set invoiced_at=clock_timestamp()
   where applied_to is null and invoiced_at is null and created_at<=clock_timestamp()-interval '30 days'
   returning *
 )
 insert into hd_inventory.finance_outbox(run_id,topic,event_key,recipient,channel,payload)
 select c.run_id,'invoice','invoice:'||d.claim_id,'restaurant','email',jsonb_build_object('amount',d.amount_cents)
 from due d join hd_inventory.claims c on c.id=d.claim_id
$$;

create function hd_inventory.ready_to_send(p_run uuid) returns boolean language sql volatile set search_path='' as $$
 select s.matched and s.due_at<=clock_timestamp() and r.held_units=0
   and s.checked_at>=clock_timestamp()-make_interval(mins=>cfg.freshness_minutes)
   and not exists(select from hd_inventory.claims c where c.run_id=p_run and c.status in ('held','refund_pending'))
   and not exists(select from hd_inventory.refunds f join hd_inventory.claims c on c.id=f.claim_id
     where c.run_id=p_run and f.state<>'completed')
 from hd_inventory.settlements s join hd_inventory.drop_runs r on r.id=s.run_id
 cross join hd_inventory.finance_settings cfg where s.run_id=p_run
$$;
create function hd_inventory.prepare_settlement(p_admin uuid,p_run uuid) returns hd_inventory.settlements
language plpgsql security definer set search_path='' as $$
declare actor uuid; s hd_inventory.settlements%rowtype; e hd_inventory.run_economics%rowtype;
 d record; eligible int; base int; old_state text;
begin
 actor:=hd_inventory.require_staff(p_admin,'admin',null);
 perform 1 from hd_inventory.drop_runs where id=p_run for update;
 select * into strict s from hd_inventory.settlements where run_id=p_run for update;
 if s.state='completed' or s.lease_until>clock_timestamp() then return null; end if;
 old_state:=s.state;
 if s.state='pending' then
   if hd_inventory.ready_to_send(p_run) is not true then raise exception 'Settlement blocked'; end if;
   select a.* into strict e from hd_inventory.run_economics a join hd_inventory.drop_runs r
     on r.id=a.run_id and r.approved_version=a.version where r.id=p_run;
   select coalesce(sum(c.amount_cents),0),coalesce(sum(c.amount_cents) filter(where c.status='refunded'),0),
     coalesce(sum(b.amount_cents),0),coalesce(sum(k.amount_cents) filter(where k.state<>'void' and b.claim_id is null
     and c.status='used'),0),count(*)*e.other_cost
     into s.gross,s.refunds,s.chargebacks,s.creator_fees,s.other_cost
   from hd_inventory.claims c left join hd_inventory.chargebacks b on b.claim_id=c.id
   left join hd_inventory.creator_earnings k on k.claim_id=c.id where c.run_id=p_run and c.payment_ref is not null;
   eligible:=s.gross-s.refunds;
   s.commission:=round(eligible::numeric*e.rate/100);
   with sold as (
     select c.id,c.amount_cents as amount,c.status='refunded' as protected,
       sum(c.amount_cents) over(partition by c.status='refunded' order by c.id) as running,
       coalesce(b.restaurant_fault,false) as fault
     from hd_inventory.claims c left join hd_inventory.refunds f on f.claim_id=c.id
       left join hd_inventory.chargebacks b on b.claim_id=c.id
     where c.run_id=p_run and c.pass_token is not null and (c.status in ('used','expired','paid')
       or (c.status='refunded' and f.bearer='hellodrop'))
   )
   insert into hd_inventory.settlement_lines
    select s.id,id,case when fault then 0 else amount-round(running*e.rate/100.0)+round((running-amount)*e.rate/100.0) end,protected from sold;
   select coalesce(sum(amount_cents),0),coalesce(sum(amount_cents) filter(where protected),0)
     into base,s.protection from hd_inventory.settlement_lines where settlement_id=s.id;
   s.contribution:=eligible-s.chargebacks-base-s.processing-s.creator_fees-s.other_cost;
   s.net:=base;
   -- Reserve each prior debit once across simultaneous runs of the same seller.
   perform 1 from hd_inventory.restaurants where id=s.restaurant_id for update;
   perform hd_inventory.invoice_overdue();
   for d in select * from hd_inventory.restaurant_debits where restaurant_id=s.restaurant_id
     and applied_to is null and invoiced_at is null order by created_at,claim_id for update loop
     if d.amount_cents>s.net then continue; end if;
     update hd_inventory.restaurant_debits set applied_to=s.id where claim_id=d.claim_id;
     s.adjustments:=s.adjustments+d.amount_cents; s.net:=s.net-d.amount_cents;
   end loop;
 end if;
 update hd_inventory.settlements set state='sending',attempt=gen_random_uuid(),lease_until=clock_timestamp()+interval '2 minutes',
   attempts=attempts+1,gross=s.gross,refunds=s.refunds,chargebacks=s.chargebacks,commission=s.commission,
   protection=s.protection,creator_fees=s.creator_fees,other_cost=s.other_cost,net=s.net,adjustments=s.adjustments,
   contribution=s.contribution where id=s.id returning * into s;
 insert into hd_inventory.audit(actor,action,target,before_data,after_data)
 values(actor::text,'settlement_attempt',s.id,jsonb_build_object('state',old_state),jsonb_build_object('attempt',s.attempt,'net',s.net));
 return s;
end $$;

-- On a retry, look up the original key first. If definitely absent, check
-- the lease and ledger again. Never change a transfer's amount under its key.
create function hd_inventory.allow_transfer(p_id uuid,p_attempt uuid) returns boolean language sql volatile set search_path='' as $$
 select state='sending' and lease_until>clock_timestamp() and attempt=p_attempt and hd_inventory.ready_to_send(run_id)
   and refunds=(select coalesce(sum(amount_cents),0) from hd_inventory.claims where run_id=s.run_id and status='refunded')
   and chargebacks=(select coalesce(sum(b.amount_cents),0) from hd_inventory.chargebacks b join hd_inventory.claims c
       on c.id=b.claim_id where c.run_id=s.run_id)
 from hd_inventory.settlements s where id=p_id
$$;
create function hd_inventory.finish_settlement(p_id uuid,p_attempt uuid,p_result text,p_ref text,p_amount int,p_seller uuid)
returns text language plpgsql security definer set search_path='' as $$
declare s hd_inventory.settlements%rowtype; outcome text;
begin
 perform 1 from hd_inventory.drop_runs r join hd_inventory.settlements a on a.run_id=r.id where a.id=p_id for update of r;
 select * into strict s from hd_inventory.settlements where id=p_id for update;
 if s.state<>'sending' or s.attempt is distinct from p_attempt then return 'stale'; end if;
 if p_result='completed' and p_amount=s.net and p_seller=s.restaurant_id
   and ((s.net>0 and p_ref ~ '^tr_[a-zA-Z0-9_]+$') or (s.net=0 and p_ref is null)) then
   outcome:='completed';
   update hd_inventory.settlements set state=outcome,transfer_ref=p_ref,completed_at=clock_timestamp(),lease_until=null where id=p_id;
   insert into hd_inventory.disbursed_claim_amounts
     select l.claim_id,'restaurant',l.amount_cents,s.id from hd_inventory.settlement_lines l
     join hd_inventory.claims c on c.id=l.claim_id where l.settlement_id=s.id and l.amount_cents>0 and c.status in ('paid','expired','used');
   perform hd_inventory.capture_debits(s.run_id);
   insert into hd_inventory.finance_outbox(run_id,topic,event_key,recipient,channel,payload)
     values(s.run_id,'statement','statement:'||s.id,'restaurant','email',jsonb_build_object('settlement',s.id));
   if s.contribution<0 then perform hd_inventory.alert_finance(s.run_id,'negative_contribution',s.id::text); end if;
 else
   outcome:=case when p_result='failed' then 'failed' else 'sending' end;
   update hd_inventory.settlements set state=outcome,lease_until=null,attempt=null where id=p_id;
   perform hd_inventory.alert_finance(s.run_id,'transfer_'||outcome,s.attempt::text);
 end if;
 insert into hd_inventory.audit(actor,action,target,before_data,after_data)
 values('settlement_worker','transfer_result',s.id,jsonb_build_object('attempt',p_attempt),jsonb_build_object('state',outcome));
 return outcome;
end $$;

create function hd_inventory.set_pause(p_admin uuid,p_scope text,p_target uuid,p_on boolean) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid; prior boolean;
begin
 actor:=hd_inventory.require_staff(p_admin,'admin',null);
 select claims_paused into strict prior from hd_inventory.checkout_settings for update;
 if p_scope='global' and p_target is null then
   update hd_inventory.checkout_settings set claims_paused=p_on;
 elsif p_scope='area' and p_target is not null then
   prior:=exists(select from hd_inventory.checkout_area_pauses where area_id=p_target);
   if p_on then insert into hd_inventory.checkout_area_pauses values(p_target) on conflict do nothing;
   else delete from hd_inventory.checkout_area_pauses where area_id=p_target; end if;
 elsif p_scope='run' and p_target is not null then
   prior:=exists(select from hd_inventory.checkout_run_pauses where run_id=p_target);
   if p_on then insert into hd_inventory.checkout_run_pauses values(p_target) on conflict do nothing;
   else delete from hd_inventory.checkout_run_pauses where run_id=p_target; end if;
 else raise exception 'Unknown pause scope'; end if;
 if p_on is null then raise exception 'Pause decision required'; end if;
 insert into hd_inventory.audit(actor,action,target,before_data,after_data)
 values(actor::text,'pause_'||p_scope,coalesce(p_target,actor),jsonb_build_object('paused',prior),jsonb_build_object('paused',p_on));
end $$;

create function hd_inventory.claims_paused(p_run uuid) returns boolean language sql stable set search_path='' as $$
 select not exists(
   select from hd_inventory.drop_runs r join hd_inventory.drops d on d.id=r.drop_id
   join hd_inventory.restaurants a on a.id=d.restaurant_id cross join hd_inventory.checkout_settings cfg
   where r.id=p_run and not cfg.claims_paused and cfg.test_checkout_enabled
   and not exists(select from hd_inventory.checkout_area_pauses where area_id=a.area_id)
   and not exists(select from hd_inventory.checkout_run_pauses where run_id=p_run))
$$;

create function hd_inventory.finance_report(p_admin uuid,p_state text default null,p_run uuid default null)
returns setof jsonb language plpgsql security definer set search_path='' as $$
begin
 perform hd_inventory.require_staff(p_admin,'admin',null);
 return query select (to_jsonb(s)-'attempt'-'lease_until')||jsonb_build_object(
    'restaurant',a.name,'item',r.name,'pickup',r.use_ends_at,'summary',m.facts,'rate',e.rate,
    'projected',e.projected,
    'live_gross',(select coalesce(sum(amount_cents),0) from hd_inventory.claims where run_id=s.run_id and payment_ref is not null),
    'current_creator',(select coalesce(sum(k.amount_cents),0) from hd_inventory.creator_earnings k
      join hd_inventory.claims c on c.id=k.claim_id where k.run_id=s.run_id and c.status='used' and k.state<>'void'
      and not exists(select from hd_inventory.chargebacks cb where cb.claim_id=c.id)),
    'gaps',(select count(*) from hd_inventory.reconciliation_gaps where run_id=s.run_id and cleared_at is null),
    'debits',coalesce((select jsonb_agg(jsonb_build_object('run',c.run_id,'amount',d.amount_cents) order by d.created_at)
      from hd_inventory.restaurant_debits d join hd_inventory.claims c on c.id=d.claim_id where d.applied_to=s.id),'[]'),
    'later_refunds',(select coalesce(sum(f.amount_cents),0) from hd_inventory.refunds f join hd_inventory.claims c on c.id=f.claim_id
      where c.run_id=s.run_id and f.state='completed')-s.refunds,
    'later_disputes',(select coalesce(sum(b.amount_cents),0) from hd_inventory.chargebacks b join hd_inventory.claims c on c.id=b.claim_id
      where c.run_id=s.run_id)-s.chargebacks,
    'recoverable',(select coalesce(sum(d.amount_cents),0) from hd_inventory.restaurant_debits d join hd_inventory.claims c on c.id=d.claim_id
      where c.run_id=s.run_id))
  from hd_inventory.settlements s join hd_inventory.restaurants a on a.id=s.restaurant_id
    join hd_inventory.drop_runs r on r.id=s.run_id join hd_inventory.run_summaries m on m.run_id=s.run_id
    left join hd_inventory.run_economics e on e.run_id=r.id and e.version=r.approved_version
  where (p_state is null or s.state=p_state) and (p_run is null or s.run_id=p_run) order by s.due_at;
end $$;

create table hd_inventory.finance_jobs(
 run_id uuid primary key references hd_inventory.drop_runs,started_at timestamptz,lease_until timestamptz,ok_at timestamptz,failed_at timestamptz
);
-- Local scheduler calling this query once a minute also closes runs and sends
-- counts independently of the 15-minute statement comparison.
create function hd_inventory.finance_tick() returns setof uuid language plpgsql set search_path='' as $$
declare r record;
begin
 for r in select d.id,d.use_ends_at,s.state from hd_inventory.drop_runs d
   left join hd_inventory.settlements s on s.run_id=d.id
   where d.approved_at is not null and d.opens_at<=clock_timestamp()
   order by d.id loop
   perform hd_inventory.finalize_count(r.id);
   if r.state is null and r.use_ends_at<=clock_timestamp() then perform hd_inventory.close_run(r.id); end if;
   insert into hd_inventory.finance_jobs(run_id,started_at,lease_until)
     values(r.id,clock_timestamp(),clock_timestamp()+interval '1 minute')
     on conflict(run_id) do update set lease_until=excluded.lease_until
     where coalesce(hd_inventory.finance_jobs.ok_at,'-infinity')<=clock_timestamp()-interval '15 minutes'
       and coalesce(hd_inventory.finance_jobs.lease_until,'-infinity')<=clock_timestamp();
   if found then return next r.id; end if;
 end loop;
end $$;
create function hd_inventory.watch_finance() returns void language plpgsql set search_path='' as $$
begin
 perform hd_inventory.alert_finance(id,'job_never_started',id::text) from hd_inventory.drop_runs r
 where approved_at is not null and opens_at<clock_timestamp()-interval '15 minutes'
 and not exists(select from hd_inventory.finance_jobs where run_id=r.id);
 perform hd_inventory.alert_finance(run_id,'job_overdue',run_id::text||coalesce(ok_at,started_at)::text)
   from hd_inventory.finance_jobs j where coalesce(ok_at,started_at)<clock_timestamp()-interval '15 minutes';
 perform hd_inventory.alert_finance(run_id,'hold_overdue',id::text) from hd_inventory.claims
   where status='held' and created_at<clock_timestamp()-interval '10 minutes';
 perform hd_inventory.alert_finance(c.run_id,'pass_undelivered',d.claim_id::text)
   from hd_inventory.pass_delivery d join hd_inventory.claims c on c.id=d.claim_id where d.state='alert';
 perform hd_inventory.alert_finance(c.run_id,'refund_failed',f.claim_id::text||':'||f.attempts)
   from hd_inventory.refunds f join hd_inventory.claims c on c.id=f.claim_id where f.state='failed';
 perform hd_inventory.alert_finance(c.run_id,'incident_overdue',i.id::text)
   from hd_inventory.incidents i join hd_inventory.claims c on c.id=i.claim_id join hd_inventory.drop_runs r on r.id=c.run_id
   where i.resolved_at is null and clock_timestamp() between r.use_starts_at and r.use_ends_at
     and i.created_at<clock_timestamp()-interval '15 minutes';
 perform hd_inventory.invoice_overdue();
end $$;
do $$ declare rel text;
begin
 foreach rel in array array['finance_settings','run_economics','finance_outbox','final_counts','settlements','run_summaries',
   'reconciliation_gaps','unmatched_refunds','chargebacks','settlement_lines','restaurant_debits','finance_jobs'] loop
   execute format('alter table hd_inventory.%I enable row level security',rel);
 end loop;
end $$;
revoke all on all tables in schema hd_inventory from public,anon,authenticated,service_role;
revoke all on all functions in schema hd_inventory from public,anon,authenticated,service_role;
