-- #366. Disposable PostgreSQL after 007. No live grants or hosted migration.
create schema hd_demand;
revoke all on schema hd_demand from public,anon,authenticated,service_role;

-- Inventory is a capacity ledger. Retained capacity after a refund is not a sale.
create table hd_demand.inventory (
  seq bigint generated always as identity primary key,
  run_id uuid not null references hd_inventory.drop_runs,
  observed_at timestamptz not null default clock_timestamp(),
  quantity int not null, held int not null, paid_capacity int not null,
  reduced boolean not null, cancelled boolean not null
);
create index demand_history on hd_demand.inventory(run_id,seq);
create function hd_demand.observe() returns trigger language plpgsql set search_path='' as $$
begin
  if (old.quantity,old.held_units,old.paid_units,old.cancelled_at)
    is distinct from (new.quantity,new.held_units,new.paid_units,new.cancelled_at) then
    insert into hd_demand.inventory(run_id,quantity,held,paid_capacity,reduced,cancelled)
      values(new.id,new.quantity,new.held_units,new.paid_units,
        new.quantity<old.quantity and old.opens_at<=clock_timestamp(),new.cancelled_at is not null);
  end if;
  return null;
end $$;
create trigger record_inventory after update on hd_inventory.drop_runs
  for each row execute function hd_demand.observe();

-- Runs are already locked by the payment worker. This trigger follows
-- guard_ledger_counts alphabetically. Use provider time even for late notices.
create function hd_demand.first_full_batch() returns trigger language plpgsql set search_path='' as $$
begin
  new.first_sold_out_at:=old.first_sold_out_at;
  if old.first_sold_out_at is null and new.paid_units=new.quantity
      and new.paid_units>old.paid_units and new.cancelled_at is null then
    select max(p.completed_at) into new.first_sold_out_at
      from hd_inventory.claims c join hd_inventory.test_payments p
        on p.claim_id=c.id and p.session_id=c.test_session_id and p.outcome='paid'
      where c.run_id=new.id and c.state in ('paid','used')
      having sum(c.units)=new.quantity;
  end if;
  return new;
end $$;
create trigger stamp_full_batch before update on hd_inventory.drop_runs
  for each row execute function hd_demand.first_full_batch();

-- Attribution of an existing restaurant follow to one explicit sold-out action.
-- Unfollowing deletes the associated requests. The scope of consent stays unchanged.
create table hd_demand.requests (
  run_id uuid references hd_inventory.drop_runs, customer uuid not null,
  scope text not null default 'restaurant' check(scope='restaurant'), target uuid not null,
  primary key(run_id,customer),
  foreign key(customer,scope,target) references hd_list.entries on delete cascade
);

create view hd_demand.sales as
  select c.run_id,c.id,c.units,c.phone,p.completed_at
  from hd_inventory.claims c
  join hd_inventory.test_payments p on p.claim_id=c.id and p.session_id=c.test_session_id
  join hd_inventory.private_passes pp on pp.claim_id=c.id
  where p.outcome='paid' and p.completed_at=c.provider_paid_at
    and (c.state in ('paid','used') or (c.state='expired' and c.retained_paid_units))
    and not exists(select from hd_inventory.test_refund_obligations o where o.session_id=p.session_id)
    and not exists(select from hd_inventory.fulfilment_effects f where f.effect_key='chargeback:'||p.session_id);

-- Aggregate projection only. No identity, phone, checkout or pass fields leave SQL.
create view hd_demand.report as
select r.id run_id, r.name dish,s.name restaurant,a.name area, r.quantity,r.held_units held,
  r.opens_at, r.first_sold_out_at, r.cancelled_at is not null cancelled,
  x.units,x.orders,x.buyers,x.first_ten,x.timeline,
  (select count(*)::int from hd_demand.requests n join hd_list.customers u on u.id=n.customer
    where n.run_id=r.id and n.target=s.id and u.stopped_at is null and u.verified_at is not null
    and not exists(select from hd_demand.sales y where y.run_id=r.id and y.phone=u.phone)) requests,
  r.cancelled_at is null and r.first_sold_out_at is not null and r.first_sold_out_at>=r.opens_at
    and r.first_sold_out_at<=clock_timestamp() and r.approved_version=r.offer_version
    and r.confirmed_version=r.offer_version and d.status='active' and s.status='active'
    and x.units=r.quantity and r.paid_units=r.quantity and r.held_units=0
    and not exists(select from hd_demand.inventory i where i.run_id=r.id and i.reduced)
    and not exists(select from hd_inventory.test_exports e where e.run_id=r.id and e.mismatch_id is not null)
    as shareable
from hd_inventory.drop_runs r join hd_inventory.drops d on d.id=r.drop_id
join hd_inventory.restaurants s on s.id=d.restaurant_id join hd_inventory.areas a on a.id=s.area_id
cross join lateral (
  select coalesce(sum(units),0)::int units,count(*)::int orders,count(distinct phone)::int buyers,
    coalesce(sum(units) filter(where completed_at<=r.opens_at+interval '10 minutes'),0)::int first_ten,
    coalesce(jsonb_agg(jsonb_build_array(extract(epoch from completed_at-r.opens_at),units)
      order by completed_at,id),'[]'::jsonb) timeline
  from hd_demand.sales where run_id=r.id
) x;
revoke all on all tables in schema hd_demand from public,anon,authenticated,service_role;
revoke all on all functions in schema hd_demand from public,anon,authenticated,service_role;
