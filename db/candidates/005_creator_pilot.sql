-- #324 local creator pilot, using proposed #342 / #343 rules. Apply after 004.
-- All timestamps and decisions originate in the private database.
create table hd_inventory.creator_settings(
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  attribution_hours int not null default 24 check(attribution_hours=24),
  new_cents int not null default 150 check(new_cents>0),
  repeat_cents int not null default 75 check(repeat_cents>0 and repeat_cents<=new_cents),
  tags_per_ten int not null default 1 check(tags_per_ten>0),
  commission_pct int not null default 15 check(commission_pct between 1 and 100)
);
insert into hd_inventory.creator_settings default values;
create table hd_inventory.creator_markets(
  area_id uuid primary key references hd_inventory.areas, metro hd_inventory.slug not null
);
create table hd_inventory.creators(
  id uuid primary key default gen_random_uuid(), customer_id uuid unique not null references hd_inventory.customers,
  handle text unique not null check(handle ~ '^[a-z][a-z0-9_]{1,29}$'),
  display_name text not null check(btrim(display_name)<>''),social_handle text not null check(btrim(social_handle)<>''),
  independent boolean not null check(independent), terms text not null check(btrim(terms)<>''),
  status text not null default 'pending' check(status in ('pending','active','suspended')),
  metros text[] not null default '{}', reviewed_by uuid, reviewed_at timestamptz,
  check(status<>'active' or (reviewed_by is not null and cardinality(metros)>0))
);
create table hd_inventory.creator_offers(
  run_id uuid primary key references hd_inventory.drop_runs, version uuid not null,
  new_cents int not null, repeat_cents int not null, variable_cost_cents int not null check(variable_cost_cents>=0),
  commission_cents int not null, approved_by uuid not null, budget_ref text,
  check(commission_cents>=variable_cost_cents+new_cents or nullif(btrim(budget_ref),'') is not null)
);
create table hd_inventory.creator_tags(
  id uuid primary key default gen_random_uuid(), creator_id uuid not null references hd_inventory.creators,
  drop_id uuid not null references hd_inventory.drops, created_at timestamptz not null default clock_timestamp(), removed_at timestamptz
);
create unique index current_tag on hd_inventory.creator_tags(creator_id,drop_id) where removed_at is null;
create table hd_inventory.creator_media(
  id uuid primary key default gen_random_uuid(),tag_id uuid not null references hd_inventory.creator_tags,
  run_id uuid not null references hd_inventory.creator_offers, asset_digest text not null check(asset_digest ~ '^[a-f0-9]{64}$'),
  kind text not null check(kind in ('web','social')), seconds int not null, disclosure boolean not null,
  created_at timestamptz not null default clock_timestamp(),reviewed_by uuid,reviewed_at timestamptz,
  approved boolean, reason text,
  check((kind='web' and seconds between 6 and 10) or (kind='social' and seconds between 10 and 20 and disclosure)),
  check(approved is distinct from false or nullif(btrim(reason),'') is not null)
);
create table hd_inventory.creator_visits(
  id uuid primary key default gen_random_uuid(), seq bigint generated always as identity,
  navigation_id uuid unique not null, browser_id uuid not null references hd_inventory.checkout_browsers,
  customer_id uuid references hd_inventory.customers,creator_id uuid not null references hd_inventory.creators,
  tag_id uuid references hd_inventory.creator_tags, metros text[] not null, channel text not null,
  qualified_at timestamptz not null default clock_timestamp(), reserved_by uuid unique
    references hd_inventory.claims deferrable initially deferred, consumed_at timestamptz,
  check(consumed_at is null or reserved_by is not null)
);
create index visits_browser_time on hd_inventory.creator_visits(browser_id,qualified_at desc,seq desc);
create index visits_customer_time on hd_inventory.creator_visits(customer_id,qualified_at desc,seq desc);
alter table hd_inventory.claims
  add foreign key(attributed_creator_id) references hd_inventory.creators,
  add foreign key(visit_id) references hd_inventory.creator_visits,
  add column creator_new_cents int,add column creator_repeat_cents int,
  add column verified_buyer boolean not null default false, add column competing_click boolean not null default false,
  add constraint creator_snapshot_complete check(num_nonnulls(attributed_creator_id,visit_id,attribution_source,
    creator_new_cents,creator_repeat_cents) in (0,5));

create function hd_inventory.pass_identity(p_browser uuid,p_hash text) returns uuid
language sql stable set search_path='' as $$
  select customer_id from hd_inventory.pass_browser_sessions where browser_id=p_browser
    and token_hash=p_hash and revoked_at is null and expires_at>clock_timestamp()
$$;
create function hd_inventory.creator_apply(p_browser uuid,p_hash text,p_handle text,p_display text,p_social text,
  p_independent boolean,p_terms text) returns uuid language plpgsql security definer set search_path='' as $$
declare owner_id uuid; cid uuid;
begin
  owner_id:=hd_inventory.pass_identity(p_browser,p_hash);
  if owner_id is null then raise exception 'Verified phone required'; end if;
  insert into hd_inventory.creators(customer_id,handle,display_name,social_handle,independent,terms)
    values(owner_id,p_handle,p_display,p_social,p_independent,p_terms) returning id into cid;
  return cid;
end $$;
create function hd_inventory.publish_creator_rates(p_admin uuid,p_run uuid,p_cost int,p_budget text default null)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid; r hd_inventory.drop_runs%rowtype; cfg hd_inventory.creator_settings%rowtype;
begin
  actor:=hd_inventory.require_staff(p_admin,'admin',null);
  select * into strict r from hd_inventory.drop_runs where id=p_run for update;
  perform pg_advisory_xact_lock(324,1);
  select * into strict cfg from hd_inventory.creator_settings;
  if exists(select from hd_inventory.creator_offers o join hd_inventory.drop_runs previous on previous.id=o.run_id
      where previous.cancelled_at is null and previous.closes_at>clock_timestamp()
        and (o.new_cents,o.repeat_cents) is distinct from (cfg.new_cents,cfg.repeat_cents)) then
    raise exception 'Overlapping pilot rates require review';
  end if;
  if r.approved_version is distinct from r.offer_version or r.cancelled_at is not null then raise exception 'Unapproved run'; end if;
  if round(r.price_cents*cfg.commission_pct/100.0)<p_cost+cfg.new_cents and
    (nullif(btrim(p_budget),'') is null or not exists(select from hd_inventory.approval_authorities
      where principal_id=actor and gate='founder' and revoked_at is null and clock_timestamp() between valid_from and expires_at))
    then raise exception 'Founder budget required'; end if;
  insert into hd_inventory.creator_offers values(r.id,r.offer_version,cfg.new_cents,cfg.repeat_cents,p_cost,
    round(r.price_cents*cfg.commission_pct/100.0),actor,p_budget);
end $$;
create function hd_inventory.tag_drop(p_browser uuid,p_hash text,p_run uuid,p_remove boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare cr hd_inventory.creators%rowtype; r hd_inventory.drop_runs%rowtype; tag uuid; cap int;
begin
  select * into strict r from hd_inventory.drop_runs where id=p_run for update;
  select * into strict cr from hd_inventory.creators where customer_id=hd_inventory.pass_identity(p_browser,p_hash) for share;
  perform 1 from hd_inventory.drops where id=r.drop_id for update;
  select id into tag from hd_inventory.creator_tags where creator_id=cr.id and drop_id=r.drop_id and removed_at is null;
  if p_remove then update hd_inventory.creator_tags set removed_at=clock_timestamp() where id=tag; return null; end if;
  select greatest(1,ceil(r.quantity/10.0)::int*tags_per_ten) into cap from hd_inventory.creator_settings where enabled;
  if cap is null or cr.status<>'active' or r.approved_version is distinct from r.offer_version
    or r.cancelled_at is not null or r.closes_at<=clock_timestamp() or not exists(
      select from hd_inventory.drops d join hd_inventory.restaurants s on d.restaurant_id=s.id
        join hd_inventory.creator_markets m on m.area_id=s.area_id join hd_inventory.creator_offers o on o.run_id=p_run
        where o.version=r.offer_version and d.id=r.drop_id and d.status='active' and s.status='active' and m.metro=any(cr.metros))
    then raise exception 'Creator or offer unavailable'; end if;
  if tag is not null then return tag; end if;
  if (select count(*) from hd_inventory.creator_tags where drop_id=r.drop_id and removed_at is null)>=cap then
    raise exception 'Full for this run'; end if;
  insert into hd_inventory.creator_tags(creator_id,drop_id) values(cr.id,r.drop_id) returning id into tag;
  return tag;
end $$;

-- Only a trusted server navigation verifier may call this function. A retry
-- must present the same nonce, visitor and destination. Never rewrite time.
create function hd_inventory.qualify_visit(p_browser uuid,p_hash text,p_nonce uuid,p_handle text,p_slug text,p_channel text)
returns uuid language plpgsql security definer set search_path='' as $$
declare cr hd_inventory.creators%rowtype; tag uuid; vid uuid; buyer uuid;
begin
  if p_channel not in ('instagram','tiktok','facebook','youtube','other') or p_channel is null
    or not (select enabled from hd_inventory.creator_settings) then return null; end if;
  select * into cr from hd_inventory.creators where handle=p_handle and status='active' for share;
  if not found then return null; end if;
  if p_slug is not null then
    select t.id into tag from hd_inventory.creator_tags t join hd_inventory.drops d on d.id=t.drop_id
      join hd_inventory.restaurants s on s.id=d.restaurant_id join hd_inventory.creator_markets m on m.area_id=s.area_id
      where d.slug=p_slug and t.creator_id=cr.id and t.removed_at is null and d.status='active'
        and s.status='active' and m.metro=any(cr.metros)
        and exists(select from hd_inventory.drop_runs r join hd_inventory.creator_offers o on o.run_id=r.id
          where r.drop_id=d.id and r.approved_version=o.version and r.cancelled_at is null and r.closes_at>clock_timestamp());
    if tag is null then return null; end if;
  end if;
  insert into hd_inventory.checkout_browsers(id) values(p_browser) on conflict do nothing;
  perform 1 from hd_inventory.checkout_browsers where id=p_browser for update;
  buyer:=hd_inventory.pass_identity(p_browser,p_hash);
  if buyer is not null then perform 1 from hd_inventory.customers where id=buyer for update; end if;
  insert into hd_inventory.creator_visits(navigation_id,browser_id,customer_id,creator_id,tag_id,metros,channel)
    values(p_nonce,p_browser,buyer,cr.id,tag,cr.metros,p_channel) on conflict(navigation_id) do nothing returning id into vid;
  if vid is null then
    select id into vid from hd_inventory.creator_visits where navigation_id=p_nonce and browser_id=p_browser
      and creator_id=cr.id and tag_id is not distinct from tag;
  end if;
  return vid;
end $$;

-- A verified sign-in can link recent anonymous visits from that browser only.
create function hd_inventory.attach_verified_visits() returns trigger language plpgsql set search_path='' as $$
begin
  update hd_inventory.creator_visits set customer_id=new.customer_id where browser_id=new.browser_id
    and customer_id is null and qualified_at>clock_timestamp()-interval '24 hours' and consumed_at is null;
  return null;
end $$;
create trigger link_visits after insert on hd_inventory.pass_browser_sessions for each row execute function hd_inventory.attach_verified_visits();

-- The wrapper binds a verified session hash to one hold transaction. The
-- resolver rechecks browser, customer and expiry; no caller-selected creator.
create function hd_inventory.take_pilot_hold(p_run uuid,p_version uuid,p_phone text,p_browser uuid,p_units int,p_hash text)
returns hd_inventory.checkout_claim language plpgsql security definer set search_path='' as $$
declare result hd_inventory.checkout_claim;
begin
  perform set_config('hd.pilot_session',coalesce(p_hash,''),true);
  result:=hd_inventory.take_hold(p_run,p_version,p_phone,p_browser,p_units);
  perform set_config('hd.pilot_session','',true);
  return result;
end $$;
create function hd_inventory.referral_in_window(p_click timestamptz,p_hold timestamptz,p_hours int)
returns boolean language sql immutable strict set search_path='' as $$
  select p_hold>=p_click and p_hold-p_click<make_interval(hours=>p_hours)
$$;
create function hd_inventory.reserve_creator_visit() returns trigger language plpgsql set search_path='' as $$
declare v hd_inventory.creator_visits%rowtype; offer hd_inventory.creator_offers%rowtype;
  buyer uuid; market text; hours int; cr hd_inventory.creators%rowtype;
begin
  if tg_op='UPDATE' then
    if (old.creator_new_cents,old.creator_repeat_cents,old.verified_buyer,old.competing_click) is distinct from
       (new.creator_new_cents,new.creator_repeat_cents,new.verified_buyer,new.competing_click) then
      raise exception 'Immutable referral snapshot'; end if;
    return new;
  end if;
  if new.visit_id is not null or new.attributed_creator_id is not null then raise exception 'Server attribution only'; end if;
  select attribution_hours into hours from hd_inventory.creator_settings where enabled;
  if hours is null then return new; end if;
  buyer:=hd_inventory.pass_identity(new.browser_id,current_setting('hd.pilot_session',true));
  new.verified_buyer:=buyer is not distinct from new.customer_id;
  if not new.verified_buyer then buyer:=null; end if;
  -- Pick exactly one head BEFORE testing eligibility. No older fallback.
  select * into v from hd_inventory.creator_visits x
    where x.browser_id=new.browser_id or x.customer_id=buyer
    order by x.qualified_at desc,x.seq desc limit 1 for update;
  if not found or v.reserved_by is not null or v.consumed_at is not null
    or not hd_inventory.referral_in_window(v.qualified_at,new.created_at,hours)
    or (v.customer_id is not null and v.customer_id<>new.customer_id) then return new; end if;
  select * into cr from hd_inventory.creators where id=v.creator_id and status='active' for share;
  if not found then return new; end if;
  if v.tag_id is not null then
    perform 1 from hd_inventory.creator_tags t join hd_inventory.drops d on d.id=t.drop_id
      join hd_inventory.restaurants s on s.id=d.restaurant_id
      where t.id=v.tag_id and t.creator_id=cr.id and t.removed_at is null and d.status='active' and s.status='active' for share of t;
    if not found then return new; end if;
  end if;
  select m.metro into market from hd_inventory.drop_runs r join hd_inventory.drops d on d.id=r.drop_id
    join hd_inventory.restaurants s on s.id=d.restaurant_id join hd_inventory.creator_markets m on m.area_id=s.area_id
    where r.id=new.run_id;
  if market is null or not(market=any(v.metros)) or not(market=any(cr.metros)) then return new; end if;
  select * into offer from hd_inventory.creator_offers where run_id=new.run_id and version=new.offer_version;
  if not found then return new; end if;
  new.competing_click:=exists(select from hd_inventory.creator_visits x where
    (x.browser_id=new.browser_id or x.customer_id=buyer) and x.creator_id<>cr.id
    and x.qualified_at between new.created_at-interval '10 minutes' and new.created_at);
  new.attributed_creator_id:=cr.id; new.visit_id:=v.id;
  new.attribution_source:=case when v.browser_id=new.browser_id then 'browser' else 'verified' end;
  new.creator_new_cents:=offer.new_cents; new.creator_repeat_cents:=offer.repeat_cents;
  update hd_inventory.creator_visits set reserved_by=new.id where id=v.id;
  return new;
end $$;
create trigger reserve_creator before insert or update on hd_inventory.claims
  for each row execute function hd_inventory.reserve_creator_visit();

-- Server-only checkout projection used on creation AND interrupted-create recovery.
alter type hd_inventory.checkout_claim add attribute attributed_creator_id uuid;
alter type hd_inventory.checkout_claim add attribute visit_id uuid;
alter type hd_inventory.checkout_claim add attribute attribution_source text;
create or replace function hd_inventory.checkout_snapshot(p_claim uuid) returns hd_inventory.checkout_claim
language sql stable set search_path='' as $$
  select c.id,c.run_id,c.offer_version,c.title,c.units,c.unit_amount_cents,c.amount_cents,c.status,
    c.created_at,c.hold_expires_at,c.session_ref,c.payment_ref,(r.cancelled_at is not null),
    c.attributed_creator_id,c.visit_id,c.attribution_source
    from hd_inventory.claims c join hd_inventory.drop_runs r on c.run_id=r.id where c.id=p_claim
$$;

create table hd_inventory.first_purchases(
  customer_id uuid primary key references hd_inventory.customers, claim_id uuid unique not null references hd_inventory.claims
);
insert into hd_inventory.first_purchases select distinct on (customer_id) customer_id,id from hd_inventory.claims
  where pass_token is not null order by customer_id,paid_at,id;
create table hd_inventory.creator_payouts(
  id uuid primary key default gen_random_uuid(),creator_id uuid not null references hd_inventory.creators,
  week_of date not null check(extract(isodow from week_of)=1),
  amount_cents int not null check(amount_cents>0),transfer_ref text unique not null check(length(btrim(transfer_ref))>=4),
  recorded_by uuid not null, recorded_at timestamptz not null default clock_timestamp(),unique(creator_id,week_of)
);
create table hd_inventory.creator_earnings(
  claim_id uuid primary key references hd_inventory.claims, customer_id uuid not null references hd_inventory.customers,
  run_id uuid not null references hd_inventory.drop_runs, creator_id uuid not null references hd_inventory.creators,
  new_customer boolean not null,amount_cents int not null check(amount_cents>0),
  state text not null check(state in ('pending','held','payable','paid','void')),
  reason text, created_at timestamptz not null default clock_timestamp(),
  reviewed_by uuid, review_note text, reconciled_at timestamptz, reconciliation_ref text,
  payout_id uuid references hd_inventory.creator_payouts,
  unique(customer_id,run_id),check((state='paid')=(payout_id is not null)),
  check(state not in ('payable','paid') or reconciled_at is not null)
);
create index creator_report on hd_inventory.creator_earnings(creator_id,state,created_at);
create table hd_inventory.creator_offsets(
  claim_id uuid primary key references hd_inventory.creator_earnings,
  payout_id uuid not null references hd_inventory.creator_payouts
);

create function hd_inventory.earn_on_claim() returns trigger language plpgsql set search_path='' as $$
declare first_purchase boolean; cr hd_inventory.creators%rowtype; why text; disposition text:='pending';
begin
  if old.status=new.status then return null; end if;
  if old.status='held' and new.visit_id is not null then
    if new.status='expired' then
      -- The hold resolver never releases on a timeout or uncertain payment.
      update hd_inventory.creator_visits set reserved_by=null
        where id=new.visit_id and reserved_by=new.id and consumed_at is null;
    else
      update hd_inventory.creator_visits set consumed_at=clock_timestamp()
        where id=new.visit_id and reserved_by=new.id and consumed_at is null;
    end if;
  end if;
  if new.status='paid' then
    -- Includes organic sales. Refunds never reset first-purchase eligibility.
    perform 1 from hd_inventory.customers where id=new.customer_id for update;
    insert into hd_inventory.first_purchases values(new.customer_id,new.id) on conflict(customer_id) do nothing;
    first_purchase:=found;
    if new.attributed_creator_id is null then return null; end if;
    select * into strict cr from hd_inventory.creators where id=new.attributed_creator_id for share;
    if cr.customer_id=new.customer_id then why:='self_claim'; disposition:='void';
    elsif cr.status<>'active' then why:='suspended'; disposition:='void';
    elsif not new.verified_buyer then why:='identity'; disposition:='held';
    elsif new.competing_click then why:='competing_click'; disposition:='held';
    elsif exists(select from hd_inventory.claims other where other.customer_id=new.customer_id
      and other.id<>new.id and other.status='held' and other.hold_expires_at>new.created_at) then
      why:='competing_hold'; disposition:='held';
    elsif (select avg((e.state='void' and e.reason in ('unused','refund'))::int)
      from hd_inventory.creator_earnings e where e.creator_id=cr.id and e.created_at>clock_timestamp()-interval '30 days')>0.30 then
      why:='quality'; disposition:='held';
    end if;
    insert into hd_inventory.creator_earnings(claim_id,customer_id,run_id,creator_id,new_customer,amount_cents,state,reason)
      values(new.id,new.customer_id,new.run_id,cr.id,first_purchase,
        case when first_purchase then new.creator_new_cents else new.creator_repeat_cents end,disposition,why)
      on conflict(customer_id,run_id) do nothing;
    if not found then
      insert into hd_inventory.claim_effects values(new.id,'duplicate_creator_credit_blocked',default) on conflict do nothing;
      update hd_inventory.creator_earnings set state='held',reason='duplicate_run'
        where customer_id=new.customer_id and run_id=new.run_id and state in ('pending','payable');
    end if;
  elsif new.status in ('expired','refund_pending','refunded') then
    update hd_inventory.creator_earnings set state='void',reason=case when new.status='expired' then 'unused' else 'refund' end
      where claim_id=new.id and state not in ('paid','void');
    -- Paid history stays paid. #321 records the negative creator adjustment
    -- from disbursed_claim_amounts exactly once when refund evidence settles.
  end if;
  return null;
end $$;
create trigger creator_on_claim after update on hd_inventory.claims for each row execute function hd_inventory.earn_on_claim();

create function hd_inventory.review_creator(p_admin uuid,p_creator uuid,p_status text,p_metros text[])
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid;
begin
  actor:=hd_inventory.require_staff(p_admin,'admin',null);
  if p_status is null or p_status not in ('active','suspended') or array_position(p_metros,null) is not null or exists(
    select from unnest(p_metros) m where not exists(select from hd_inventory.creator_markets where metro=m))
    then raise exception 'Invalid creator review'; end if;
  update hd_inventory.creators set status=p_status,metros=p_metros,reviewed_at=clock_timestamp(),reviewed_by=actor where id=p_creator;
  if not found then raise exception 'Unknown creator'; end if;
  if p_status='suspended' then
    update hd_inventory.creator_earnings set state='void',reason='suspended' where creator_id=p_creator and state not in ('paid','void');
    update hd_inventory.creator_tags set removed_at=clock_timestamp() where creator_id=p_creator and removed_at is null;
  end if;
end $$;
create function hd_inventory.review_creator_media(p_admin uuid,p_media uuid,p_approve boolean,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid;
begin
  actor:=hd_inventory.require_staff(p_admin,'admin',null);
  update hd_inventory.creator_media set reviewed_by=actor,reviewed_at=clock_timestamp(),approved=p_approve,reason=p_reason
    where id=p_media and reviewed_at is null and p_approve is not null;
  if not found then raise exception 'Unknown or reviewed asset'; end if;
end $$;
create function hd_inventory.submit_creator_media(p_browser uuid,p_hash text,p_tag uuid,p_run uuid,
  p_digest text,p_kind text,p_seconds int,p_disclosed boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare asset uuid;
begin
  insert into hd_inventory.creator_media(tag_id,run_id,asset_digest,kind,seconds,disclosure)
    select t.id,r.id,p_digest,p_kind,p_seconds,p_disclosed from hd_inventory.creator_tags t
      join hd_inventory.creators cr on cr.id=t.creator_id join hd_inventory.drop_runs r on r.drop_id=t.drop_id
      where cr.customer_id=hd_inventory.pass_identity(p_browser,p_hash) and cr.status='active'
        and t.id=p_tag and t.removed_at is null and r.id=p_run and r.cancelled_at is null returning id into asset;
  if not found then raise exception 'Tag unavailable'; end if;
  return asset;
end $$;
create function hd_inventory.review_earning(p_admin uuid,p_claim uuid,p_action text,p_note text)
returns text language plpgsql security definer set search_path='' as $$
declare actor uuid; e hd_inventory.creator_earnings%rowtype; c hd_inventory.claims%rowtype;
begin
  actor:=hd_inventory.require_staff(p_admin,'admin',null);
  if nullif(btrim(p_note),'') is null then raise exception 'Review evidence required'; end if;
  select * into strict c from hd_inventory.claims where id=p_claim for update;
  select * into strict e from hd_inventory.creator_earnings where claim_id=p_claim for update;
  if e.state in ('void','paid') then raise exception 'Final earning'; end if;
  if p_action='void' then
    update hd_inventory.creator_earnings set state='void',reason='review',reviewed_by=actor,review_note=p_note where claim_id=p_claim;
    return 'void';
  elsif p_action='clear' and e.state='held' then
    if not c.verified_buyer and not exists(select from hd_inventory.pass_browser_sessions s where s.browser_id=c.browser_id
      and s.customer_id=c.customer_id and s.signed_in_at>=c.created_at) then raise exception 'Buyer verification required'; end if;
    update hd_inventory.creator_earnings set state='pending',reviewed_by=actor,review_note=p_note where claim_id=p_claim;
    return 'pending';
  elsif p_action='reconcile' and e.state='pending' and c.status='used'
    and exists(select from hd_inventory.pickups where claim_id=p_claim) then
    update hd_inventory.creator_earnings set state='payable',reconciled_at=clock_timestamp(),
      reconciliation_ref=p_note,reviewed_by=actor where claim_id=p_claim;
    return 'payable';
  end if;
  raise exception 'Redemption and review clearance required';
end $$;

-- Manual evidence only. One atomic statement records an already verified
-- transfer and its exact items. No money-sending step or provider credential.
create function hd_inventory.record_creator_payment(p_admin uuid,p_creator uuid,p_week date,p_amount int,p_ref text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid; existing hd_inventory.creator_payouts%rowtype; total int; pid uuid; ids uuid[]; offsets uuid[];
begin
  actor:=hd_inventory.require_staff(p_admin,'admin',null);
  if p_week>(clock_timestamp() at time zone 'America/Chicago')::date then raise exception 'Future payout period'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_creator::text,324));
  select * into existing from hd_inventory.creator_payouts where creator_id=p_creator and week_of=p_week;
  if found then
    if (p_amount,p_ref) is distinct from (existing.amount_cents,existing.transfer_ref) then raise exception 'Conflicting payout evidence'; end if;
    return existing.id;
  end if;
  perform 1 from hd_inventory.creators where id=p_creator and status='active' for share;
  if not found then raise exception 'Inactive creator'; end if;
  if exists(select from hd_inventory.creator_earnings e join hd_inventory.claims c on c.id=e.claim_id
     where e.creator_id=p_creator and e.state='paid' and c.status='refund_pending') then
     raise exception 'Pending refund requires reconciliation'; end if;
  -- Lock claims before earnings, as in redemption and refund paths.
  select array_agg(x.id) into ids from (select c.id from hd_inventory.claims c
    join hd_inventory.creator_earnings e on e.claim_id=c.id where e.creator_id=p_creator and c.status='used'
      and e.state='payable' and e.reconciled_at<((p_week+7)::timestamp at time zone 'America/Chicago')
      order by c.id for update of c) x;
  perform 1 from hd_inventory.creator_earnings where claim_id=any(ids) for update;
  select sum(amount_cents) into total from hd_inventory.creator_earnings where claim_id=any(ids) and state='payable';
  select array_agg(a.claim_id),coalesce(total,0)+coalesce(sum(a.amount_cents),0) into offsets,total
    from hd_inventory.refund_adjustments a join hd_inventory.creator_earnings e on a.claim_id=e.claim_id
    where a.recipient='creator' and e.creator_id=p_creator and not exists(select from hd_inventory.creator_offsets x where x.claim_id=a.claim_id);
  if total<=0 or total is distinct from p_amount then raise exception 'Payout amount mismatch'; end if;
  insert into hd_inventory.creator_payouts(creator_id,week_of,amount_cents,transfer_ref,recorded_by)
    values(p_creator,p_week,total,p_ref,actor) returning id into pid;
  insert into hd_inventory.creator_offsets select unnest(offsets),pid;
  update hd_inventory.creator_earnings set state='paid',payout_id=pid where claim_id=any(ids) and state='payable';
  insert into hd_inventory.disbursed_claim_amounts select claim_id,'creator',amount_cents,pid
    from hd_inventory.creator_earnings where payout_id=pid;
  return pid;
end $$;

-- Reviewed offers are visible before the creator requests a tag. Only
-- approved assets for this exact run can be returned with a share link.
create function hd_inventory.creator_catalog(p_browser uuid,p_hash text)
returns table(run_id uuid,drop_name text,area text,new_cents int,repeat_cents int,
  path text,web_digest text,social_digest text) language sql stable security definer set search_path='' as $$
  select r.id,r.name,a.name,o.new_cents,o.repeat_cents,
    case when t.id is not null then '/@'||cr.handle||'/'||d.slug end,
    (select v.asset_digest from hd_inventory.creator_media v where v.run_id=r.id and v.tag_id=t.id
       and v.kind='web' and v.approved order by v.reviewed_at desc limit 1),
    (select v.asset_digest from hd_inventory.creator_media v where v.run_id=r.id and v.tag_id=t.id
       and v.kind='social' and v.approved order by v.reviewed_at desc limit 1)
  from hd_inventory.creators cr join hd_inventory.creator_markets m on m.metro=any(cr.metros)
    join hd_inventory.areas a on a.id=m.area_id join hd_inventory.restaurants s on s.area_id=a.id
    join hd_inventory.drops d on d.restaurant_id=s.id join hd_inventory.drop_runs r on r.drop_id=d.id
    join hd_inventory.creator_offers o on o.run_id=r.id and o.version=r.approved_version
    left join hd_inventory.creator_tags t on t.creator_id=cr.id and t.drop_id=d.id and t.removed_at is null
  where cr.customer_id=hd_inventory.pass_identity(p_browser,p_hash) and cr.status='active'
    and s.status='active' and d.status='active' and r.closes_at>clock_timestamp() and r.cancelled_at is null
    and (select enabled from hd_inventory.creator_settings)
$$;

-- Trusted risk signal, without storing payment card numbers. A provider
-- integration must supply confirmed card reuse or chargeback evidence.
create function hd_inventory.creator_risk(p_admin uuid,p_claim uuid,p_reason text,p_evidence text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid;
begin
  actor:=hd_inventory.require_staff(p_admin,'admin',null);
  if p_reason is null or p_reason not in ('card_reuse','suspicious_activity') or nullif(btrim(p_evidence),'') is null
    then raise exception 'Risk evidence required'; end if;
  perform 1 from hd_inventory.claims where id=p_claim for update;
  update hd_inventory.creator_earnings set state='held',reason=p_reason,review_note=p_evidence,reviewed_by=actor
    where claim_id=p_claim and state in ('pending','payable');
  if not found then raise exception 'Unavailable earning'; end if;
end $$;

-- Aggregate only. No buyer IDs, phone, visitor IDs, pass data or transfer references.
create function hd_inventory.creator_report(p_browser uuid,p_hash text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cid uuid;
begin
  select id into strict cid from hd_inventory.creators where customer_id=hd_inventory.pass_identity(p_browser,p_hash);
  return jsonb_build_object(
    'opens',(select count(*) from hd_inventory.creator_visits where creator_id=cid),
    'sources',coalesce((select jsonb_agg(src) from (select d.slug,v.channel,count(*) as opens
      from hd_inventory.creator_visits v left join hd_inventory.creator_tags t on t.id=v.tag_id
      left join hd_inventory.drops d on d.id=t.drop_id where v.creator_id=cid group by d.slug,v.channel) src),'[]'::jsonb),
    'earnings',coalesce((select jsonb_agg(s) from (select d.slug,r.name,a.name as area,e.state,count(*) as claims,
      count(p.claim_id) as pickups,count(*) filter(where e.new_customer) as first_orders,
      sum(e.amount_cents) as cents from hd_inventory.creator_earnings e
      join hd_inventory.drop_runs r on r.id=e.run_id join hd_inventory.drops d on d.id=r.drop_id
      join hd_inventory.restaurants seller on seller.id=d.restaurant_id join hd_inventory.areas a on a.id=seller.area_id
      left join hd_inventory.pickups p on p.claim_id=e.claim_id where e.creator_id=cid
      group by d.slug,r.name,a.name,e.state order by d.slug,e.state) s),'[]'::jsonb),
    'adjustments_cents',(select coalesce(sum(a.amount_cents),0) from hd_inventory.refund_adjustments a
       join hd_inventory.creator_earnings e on a.claim_id=e.claim_id where e.creator_id=cid and a.recipient='creator'),
    'payments',coalesce((select jsonb_agg(s) from (select week_of,amount_cents from hd_inventory.creator_payouts
      where creator_id=cid order by week_of desc) s),'[]'::jsonb));
end $$;

do $$ declare rel text; begin
  foreach rel in array array['creator_settings','creator_markets','creators','creator_offers','creator_tags','creator_media',
    'creator_visits','first_purchases','creator_earnings','creator_payouts','creator_offsets'] loop
    execute format('alter table hd_inventory.%I enable row level security',rel);
  end loop;
end $$;
revoke all on all tables in schema hd_inventory from public,anon,authenticated,service_role;
revoke all on all functions in schema hd_inventory from public,anon,authenticated,service_role;
