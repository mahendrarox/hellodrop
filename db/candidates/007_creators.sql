-- #324, after 006. Disposable test schema only. No runtime grants or sender.
create schema hd_creator;
revoke all on schema hd_creator from public,anon,authenticated,service_role;
create table hd_creator.control(singleton boolean primary key default true check(singleton), enabled boolean not null default false);
insert into hd_creator.control default values;
create table hd_creator.markets(area uuid primary key references hd_inventory.areas,metro text not null);
create table hd_creator.accounts(
  id uuid primary key default gen_random_uuid(), customer uuid unique not null references hd_list.customers,
  handle text unique not null check(handle ~ '^[a-z0-9_]{3,24}$'), display_name text not null, social text not null,
  area uuid not null references hd_creator.markets, independent boolean not null check(independent),
  status text not null default 'pending' check(status in ('pending','active','suspended')),
  metros text[] not null default '{}', terms text, approved_by uuid,
  check(status<>'active' or (cardinality(metros)>0 and nullif(trim(terms),'') is not null and approved_by is not null))
);
create table hd_creator.staff(actor uuid primary key, role text not null check(role in ('admin','founder')));
create table hd_creator.policies(
  run_id uuid primary key references hd_inventory.drop_runs, version uuid not null,
  new_fee int not null check(new_fee>0), repeat_fee int not null check(repeat_fee>0 and repeat_fee<=new_fee),
  processing int not null check(processing>=0), override_by uuid references hd_creator.staff,
  note text,budget int, published_at timestamptz not null default clock_timestamp()
);
create table hd_creator.tags(
  creator uuid references hd_creator.accounts, drop_id uuid references hd_inventory.drops,
  active boolean not null default true, reconfirm boolean not null default false,
  primary key(creator,drop_id)
);
create table hd_creator.keywords(
  drop_id uuid primary key references hd_inventory.drops, area uuid not null references hd_inventory.areas,
  keyword text not null check(keyword ~ '^[A-Z]{3,10}$'),unique(area,keyword)
);
create table hd_creator.media(
  id uuid primary key default gen_random_uuid(), creator uuid, drop_id uuid,
  kind text not null check(kind in ('website','social')), asset text not null, terms text not null,
  state text not null default 'pending' check(state in ('pending','approved','rejected','replaced')),
  foreign key(creator,drop_id) references hd_creator.tags,unique(creator,drop_id,kind,asset)
);
create unique index one_current on hd_creator.media(creator,drop_id,kind) where state<>'replaced';
create table hd_creator.reviews(
  asset_id uuid references hd_creator.media, actor uuid references hd_creator.staff,decision text not null,
  reason text, reviewed_at timestamptz not null default clock_timestamp()
);
create table hd_creator.notices(
  run_id uuid references hd_creator.policies,creator uuid references hd_creator.accounts,
  changes text not null,primary key(run_id,creator)
);
create table hd_creator.visits(
  id uuid primary key default gen_random_uuid(), seq bigint generated always as identity,
  navigation uuid not null unique, browser_hash text not null check(browser_hash ~ '^[a-f0-9]{64}$'),
  customer uuid references hd_list.customers, creator uuid not null references hd_creator.accounts,
  origin_drop uuid references hd_inventory.drops, metros text[] not null, platform text not null,
  channel text,asset text, qualified_at timestamptz not null default clock_timestamp(),
  reserved uuid unique, consumed uuid unique,
  check(reserved is null or consumed is null)
);
create index recent_browser on hd_creator.visits(browser_hash,qualified_at desc);
create index recent_customer on hd_creator.visits(customer,qualified_at desc);
create table hd_creator.navigation(
  id uuid primary key default gen_random_uuid(), browser_hash text not null, path text not null,
  expires_at timestamptz not null default clock_timestamp()+interval '90 seconds'
);
-- A valid session is created only by #323 code verification. A typed phone,
-- purchase or YES cannot supply this binding. Store only a browser digest.
create function hd_creator.identity_for(h text) returns uuid language sql stable set search_path='' as $$
  select customer from hd_list.sessions where encode(sha256(convert_to(browser::text,'UTF8')),'hex')=h
    and expires_at>statement_timestamp()
$$;
create function hd_creator.bind_verified() returns trigger language plpgsql set search_path='' as $$
begin
  update hd_creator.visits set customer=new.customer where customer is null
    and browser_hash=encode(sha256(convert_to(new.browser::text,'UTF8')),'hex')
    and qualified_at>clock_timestamp()-interval '24 hours';
  return new;
end $$;
create trigger bind_creator_identity after insert or update on hd_list.sessions
  for each row execute function hd_creator.bind_verified();

alter table hd_inventory.claims add column attributed_creator_id uuid references hd_creator.accounts,
  add column visit_id uuid references hd_creator.visits,add column attribution_source text,
  add column fee_new int,add column fee_repeat int,add column verified_buyer uuid references hd_list.customers;
create table hd_creator.observations(
  claim uuid primary key references hd_inventory.claims deferrable initially deferred,
  visit uuid not null references hd_creator.visits, elapsed_seconds numeric not null
);
create function hd_creator.attribute() returns trigger language plpgsql set search_path='' as $$
declare v hd_creator.visits%rowtype; m text; p hd_creator.policies%rowtype; buyer uuid;
begin
  if tg_op='UPDATE' then
    if (new.attributed_creator_id,new.visit_id,new.attribution_source,new.fee_new,new.fee_repeat,new.verified_buyer)
      is distinct from (old.attributed_creator_id,old.visit_id,old.attribution_source,old.fee_new,old.fee_repeat,old.verified_buyer)
      then raise exception 'Immutable referral'; end if;
    return new;
  end if;
  if new.visit_id is not null or new.attributed_creator_id is not null then raise exception 'Server attribution only'; end if;
  if not exists(select from hd_creator.control where enabled) then return new; end if;
  buyer:=hd_creator.identity_for(new.browser_hash);
  if exists(select from hd_list.customers where id=buyer and phone=new.phone) then new.verified_buyer:=buyer; end if;
  -- Rank before testing eligibility. A consumed, reserved, removed or otherwise
  -- invalid last click must never restore a previous creator.
  select * into v from hd_creator.visits where
    (browser_hash=new.browser_hash and (customer is null or customer=buyer)) or customer=buyer
    order by qualified_at desc,seq desc limit 1 for update;
  if not found or v.qualified_at>new.created_at or v.qualified_at<=new.created_at-interval '7 days' then return new; end if;
  insert into hd_creator.observations values(new.id,v.id,extract(epoch from new.created_at-v.qualified_at));
  if v.qualified_at<=new.created_at-interval '24 hours' or v.reserved is not null or v.consumed is not null then return new; end if;
  select x.metro into m from hd_inventory.drop_runs b join hd_inventory.drops d on d.id=b.drop_id
    join hd_inventory.restaurants r on r.id=d.restaurant_id join hd_creator.markets x on x.area=r.area_id
    where b.id=new.run_id;
  select * into p from hd_creator.policies where run_id=new.run_id and version=new.offer_version;
  if not found or m is null or not(m=any(v.metros)) or not exists(select from hd_creator.accounts
    where id=v.creator and status='active' and m=any(metros)) then return new; end if;
  if v.origin_drop is not null and not exists(select from hd_creator.tags t join hd_inventory.drops d on d.id=t.drop_id where t.creator=v.creator and t.drop_id=v.origin_drop and t.active and d.status='active')
    then return new; end if;
  update hd_creator.visits set reserved=new.id where id=v.id;
  new.attributed_creator_id:=v.creator;new.visit_id:=v.id;
  new.attribution_source:=case when v.browser_hash=new.browser_hash then 'browser' else 'verified' end;
  new.fee_new:=p.new_fee;new.fee_repeat:=p.repeat_fee;
  return new;
end $$;
create trigger attribute_hold before insert or update on hd_inventory.claims for each row execute function hd_creator.attribute();
create or replace function hd_inventory.checkout_claim(c hd_inventory.claims) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('id',c.id,'name',c.name,'unitCents',c.unit_cents,'units',c.units,
    'createdAt',c.created_at,'expiresAt',c.hold_expires_at,'sessionId',c.test_session_id,'url',c.checkout_url)
    || case when c.visit_id is null then '{}'::jsonb else jsonb_build_object('referral',jsonb_build_object(
      'visit_id',c.visit_id,'attributed_creator_id',c.attributed_creator_id,'attribution_source',c.attribution_source,
      'fee_new',c.fee_new::text,'fee_repeat',c.fee_repeat::text)) end
$$;
-- A-13/E-1. Uniqueness lives on the accepted-payment ledger including organic
-- sales. No Stripe card data. A fixture may supply a trusted risk signal only.
create table hd_creator.first_sales(buyer text primary key,claim uuid unique references hd_inventory.claims);
insert into hd_creator.first_sales select distinct on(phone) phone,id from hd_inventory.claims
  where provider_paid_at is not null order by phone,provider_paid_at,id;
create table hd_creator.risk(claim uuid primary key references hd_inventory.claims,reason text not null);
create table hd_creator.payouts(
  id uuid primary key default gen_random_uuid(),creator uuid not null references hd_creator.accounts,
  week date not null check(extract(isodow from week)=1),unique(creator,week),
  cents int not null check(cents>0),state text not null check(state in ('sending','failed','paid','closed')),
  actor uuid references hd_creator.staff, reference text unique
);
create unique index one_open_payment on hd_creator.payouts(creator) where state in ('sending','failed');
create table hd_creator.earnings(
  claim uuid primary key references hd_inventory.claims,creator uuid not null references hd_creator.accounts,
  buyer text not null,run_id uuid not null references hd_inventory.drop_runs,unique(buyer,run_id),
  first_sale boolean not null,cents int not null check(cents>0),
  state text not null check(state in ('pending','held','payable','in_payout','paid','void')),
  reason text,payout uuid references hd_creator.payouts,created_at timestamptz not null default clock_timestamp()
);
create table hd_creator.duplicates(claim uuid primary key references hd_inventory.claims);
create table hd_creator.adjustments(
  claim uuid primary key references hd_creator.earnings,creator uuid not null references hd_creator.accounts,
  cents int not null check(cents<0),payout uuid references hd_creator.payouts
);
create table hd_creator.audit(
  actor uuid not null references hd_creator.staff,subject uuid not null,action text not null,
  evidence text not null check(trim(evidence)<>''),at timestamptz not null default clock_timestamp()
);
create function hd_creator.protect_earning() returns trigger language plpgsql set search_path='' as $$
begin
  if old.state in ('paid','void') or (old.claim,old.creator,old.buyer,old.run_id,old.cents,old.first_sale)
    is distinct from (new.claim,new.creator,new.buyer,new.run_id,new.cents,new.first_sale)
    then raise exception 'Immutable earning'; end if;
  return new;
end $$;
create trigger immutable_earning before update on hd_creator.earnings for each row execute function hd_creator.protect_earning();

create function hd_creator.reverse_earning(target uuid,why text) returns void language plpgsql set search_path='' as $$
declare e hd_creator.earnings%rowtype;
begin
  select * into e from hd_creator.earnings where claim=target for update;
  if not found or e.state='void' then return; end if;
  if e.state='paid' then
    insert into hd_creator.adjustments values(e.claim,e.creator,-e.cents,null) on conflict do nothing;
  elsif e.state='in_payout' then
    -- Outcome unknown. On settlement debit the next period, on failure void.
    update hd_creator.earnings set reason=why where claim=target;
  else update hd_creator.earnings set state='void',reason=why where claim=target;
  end if;
end $$;

create function hd_creator.payment_transition() returns trigger language plpgsql set search_path='' as $$
declare is_new boolean; why text; author hd_creator.accounts%rowtype; other_click boolean;
begin
  if old.state='held' and new.state='expired' and new.provider_paid_at is null then
    update hd_creator.visits set reserved=null where reserved=new.id;
  elsif old.state='held' and new.state='paid' then
    perform pg_advisory_xact_lock(32401,hashtext(new.phone));
    insert into hd_creator.first_sales values(new.phone,new.id) on conflict do nothing;
    is_new:=found;
    if new.visit_id is null then return new; end if;
    update hd_creator.visits set reserved=null,consumed=new.id where reserved=new.id and id=new.visit_id;
    if not found then raise exception 'Missing referral reservation'; end if;
    select * into author from hd_creator.accounts where id=new.attributed_creator_id for update;
    select exists(select from hd_creator.visits v where v.creator<>author.id and
      (v.browser_hash=new.browser_hash or v.customer=new.verified_buyer)
      and v.qualified_at between new.created_at-interval '10 minutes' and new.created_at) into other_click;
    why:=case
      when exists(select from hd_list.customers where id=author.customer and phone=new.phone) then 'self_claim'
      when author.status<>'active' then 'suspended'
      when new.verified_buyer is null or (is_new and exists(select from hd_inventory.claims prior
        where prior.id<>new.id and prior.phone=new.phone and prior.state='held'))
        then 'identity_review'
      when other_click then 'competing_creators'
      when exists(select from hd_creator.risk where claim=new.id) then 'risk'
      when (select avg((e.state='void')::int) from hd_creator.earnings e where e.creator=author.id
            and e.created_at>clock_timestamp()-interval '30 days')>0.30 then 'quality_review'
      end;
    insert into hd_creator.earnings(claim,creator,buyer,run_id,first_sale,cents,state,reason)
      values(new.id,author.id,new.phone,new.run_id,is_new,case when is_new then new.fee_new else new.fee_repeat end,
       case when why in ('self_claim','suspended') then 'void' when why is not null then 'held' else 'pending' end,why)
      on conflict(buyer,run_id) do nothing;
    if not found then insert into hd_creator.duplicates values(new.id); end if;
  elsif new.state in ('refund_pending','refunded','expired') then
    perform hd_creator.reverse_earning(new.id,new.state);
  end if;
  return new;
end $$;
create trigger creator_payment after update of state on hd_inventory.claims
  for each row when(old.state is distinct from new.state) execute function hd_creator.payment_transition();
create function hd_creator.on_effect() returns trigger language plpgsql set search_path='' as $$
begin
  if new.effect='earning_void_or_clawback' then perform hd_creator.reverse_earning(new.claim_id,'reversal'); end if;
  return new;
end $$;
create trigger creator_effect after insert on hd_inventory.fulfilment_effects for each row execute function hd_creator.on_effect();

-- A worker checks the same reconciled evidence as #322. Usage alone cannot pay.
create function hd_creator.refresh() returns void language plpgsql set search_path='' as $$
declare item record;
begin
  for item in select e.claim from hd_creator.earnings e join hd_inventory.claims c on c.id=e.claim
    join hd_inventory.drop_runs b on b.id=c.run_id
    where e.state in ('pending','held','payable') and (b.cancelled_at is not null or
      (c.state<>'used' and b.use_ends_at<=clock_timestamp()-interval '24 hours'))
    loop perform hd_creator.reverse_earning(item.claim,'unused_or_cancelled'); end loop;
  update hd_creator.earnings e set state='payable' from hd_inventory.claims c
    where e.claim=c.id and e.state='pending' and c.state='used'
    and exists(select from hd_inventory.redemption_records where claim_id=c.id)
    and hd_inventory.test_export_matches(c.run_id);
end $$;
revoke all on all tables in schema hd_creator from public,anon,authenticated,service_role;
revoke all on all functions in schema hd_creator from public,anon,authenticated,service_role;
