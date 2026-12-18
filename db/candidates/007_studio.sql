-- #296 RD-03, #344 RD-02. Isolated rehearsal after 001–006 only.
-- An authenticated server supplies session and restaurant. No public grants.
create table hd_inventory.studio_requests(
  request_id uuid primary key, actor uuid not null, restaurant_id uuid not null references hd_inventory.restaurants,
  payload jsonb not null, run_id uuid not null references hd_inventory.drop_runs
);
alter table hd_inventory.studio_requests enable row level security;

create function hd_inventory.studio_role(p_session uuid,p_restaurant uuid) returns text
language plpgsql set search_path='' as $$
declare principal uuid;
begin
  -- Acquire the ticket issuer's lock strength up front. Two decisions must
  -- never share a session or authority while each waits to upgrade its lock.
  select principal_id into principal from hd_inventory.verified_gate_sessions
    where id=p_session and revoked_at is null and expires_at>clock_timestamp() for update;
  if principal is null then raise exception 'Sign in again'; end if;
  perform 1 from hd_inventory.approval_authorities where principal_id=principal and gate='restaurant'
    and restaurant_id=p_restaurant and revoked_at is null and valid_from<=clock_timestamp()
    and expires_at>clock_timestamp() for update;
  if found then return 'restaurant'; end if;
  perform hd_inventory.require_staff(p_session,'admin',null);
  return 'admin';
end $$;

-- Small, explicit review projection. Never serialize a pass, payment, staff
-- identity, approval credential or operator budget note into the planner.
create function hd_inventory.studio_board(p_session uuid,p_restaurant uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare access_mode text; result jsonb;
begin
  access_mode:=hd_inventory.studio_role(p_session,p_restaurant);
  select jsonb_build_object('restaurant',a.name,'area',z.name,'role',access_mode,
    'active',a.status='active' and a.terms_accepted_at is not null and not exists(
      select from hd_inventory.restaurant_reviews where restaurant_id=a.id and reviewed_at is null),'now',clock_timestamp(),
    'rate',cfg.commission_pct,'creator',case when access_mode='admin' then cfg.new_cents end,
    'runs',coalesce((select jsonb_agg(jsonb_build_object(
      'id',r.id,'version',r.offer_version,'revision',r.updated_at,'slug',d.slug,
      'name',r.name,'description',r.description,'includes',r.includes,'allergens',r.allergens,
      'price',r.price_cents,'quantity',r.quantity,'opens',r.opens_at,'closes',r.closes_at,
      'start',r.use_starts_at,'end',r.use_ends_at,'prep',r.prep_lead_minutes,
      'poster',r.poster_url,'video',r.video_url,'confirmed',r.confirmed_at is not null,
      'approved',r.approved_at is not null,'cancelled',r.cancelled_at is not null,
      'processing',case when access_mode='admin' then (w.payload->>'processing')::int end
    ) order by r.updated_at desc)
    from hd_inventory.drop_runs r join hd_inventory.drops d on d.id=r.drop_id
    join hd_inventory.studio_requests w on w.request_id=r.id where d.restaurant_id=a.id),'[]'::jsonb))
  into strict result from hd_inventory.restaurants a join hd_inventory.areas z on z.id=a.area_id
    cross join hd_inventory.creator_settings cfg where a.id=p_restaurant and z.time_zone='America/Chicago';
  return result;
end $$;

create function hd_inventory.studio_save(p_session uuid,p_restaurant uuid,p_request uuid,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor_id uuid; previous hd_inventory.studio_requests%rowtype; d uuid;
  r hd_inventory.drop_runs%rowtype; prior jsonb:='{}'; items text[]; allergens_list text[];
  opens timestamptz; closes timestamptz; starts timestamptz; ends timestamptz;
  qty int; price int; prep int; pickup text; operation text;
begin
  actor_id:=hd_inventory.require_staff(p_session,'admin',null);
  if p_request is null or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid draft'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request::text,296));
  select * into previous from hd_inventory.studio_requests where request_id=p_request;
  if found then
    if (previous.actor,previous.restaurant_id,previous.payload) is distinct from (actor_id,p_restaurant,p_data)
      then raise exception 'Request already used'; end if;
    return previous.run_id;
  end if;
  perform 1 from hd_inventory.restaurants a join hd_inventory.areas z on z.id=a.area_id where a.id=p_restaurant
    and a.status='active' and a.terms_accepted_at is not null and z.time_zone='America/Chicago'
    and not exists(select from hd_inventory.restaurant_reviews where restaurant_id=a.id and reviewed_at is null)
    for share of a;
  if not found then raise exception 'Restaurant is unavailable'; end if;
  if (p_data - array['id','revision','version','name','description','includes','allergens','price','quantity',
     'opens','closes','start','end','prep','media','processing'])<>'{}'::jsonb
     or (p_data->>'media') is null or p_data->>'media' not in ('biryani','taco')
     or coalesce((p_data->>'processing')::int,-1) not between 0 and 20000
     then raise exception 'Invalid draft fields'; end if;
  items:=array(select jsonb_array_elements_text(p_data->'includes'));
  allergens_list:=array(select jsonb_array_elements_text(p_data->'allergens'));
  opens:=(p_data->>'opens')::timestamptz; closes:=(p_data->>'closes')::timestamptz;
  starts:=(p_data->>'start')::timestamptz; ends:=(p_data->>'end')::timestamptz;
  qty:=(p_data->>'quantity')::int; price:=(p_data->>'price')::int; prep:=(p_data->>'prep')::int;
  pickup:=to_char(starts at time zone 'America/Chicago','Dy Mon DD, HH12:MI AM')||' – '||
          to_char(ends at time zone 'America/Chicago','HH12:MI AM')||' CT';
  if opens<=clock_timestamp() then raise exception 'Opening must be in the future'; end if;
  if p_data->>'id' is null then
    operation:='studio_created';
    insert into hd_inventory.drops(restaurant_id,slug,dish_key,status)
      values(p_restaurant,'drop-'||p_request,lower(p_data->>'name'),'active') returning id into d;
    insert into hd_inventory.drop_runs(id,drop_id,run_number,name,description,includes,allergens,price_cents,
      quantity,opens_at,closes_at,use_starts_at,use_ends_at,use_window_text,prep_lead_minutes,poster_url,video_url)
      values(p_request,d,1,p_data->>'name',p_data->>'description',items,allergens_list,price,qty,
        opens,closes,starts,ends,pickup,prep,'/p1a-fixtures/'||(p_data->>'media')||'.webp',
        '/p1a-fixtures/'||(p_data->>'media')||'-motion.webm') returning * into r;
  else
    operation:='studio_edited';
    select x.* into r from hd_inventory.drop_runs x join hd_inventory.drops t on t.id=x.drop_id
      join hd_inventory.studio_requests w on w.request_id=x.id
      where x.id=(p_data->>'id')::uuid and t.restaurant_id=p_restaurant and t.status='active'
      and x.cancelled_at is null and (x.approved_at is null or x.opens_at>clock_timestamp()) and x.name=p_data->>'name'
      and x.updated_at=(p_data->>'revision')::timestamptz and x.offer_version=(p_data->>'version')::uuid
      and w.payload->>'media'=p_data->>'media' and w.payload->>'processing'=p_data->>'processing'
      for update of x;
    if not found then raise exception 'Refresh the run before editing'; end if;
    prior:=to_jsonb(r);
    update hd_inventory.drop_runs set description=p_data->>'description',includes=items,allergens=allergens_list,
      price_cents=price,quantity=qty,opens_at=opens,closes_at=closes,use_starts_at=starts,use_ends_at=ends,
      use_window_text=pickup,prep_lead_minutes=prep where id=r.id returning * into r;
  end if;
  insert into hd_inventory.studio_requests values(p_request,actor_id,p_restaurant,p_data,r.id);
  insert into hd_inventory.audit(actor,action,target,restaurant_scope,decision_version,before_data,after_data)
    values(actor_id::text,operation,r.id,p_restaurant,r.offer_version,prior,to_jsonb(r));
  return r.id;
end $$;

-- One explicit action for the session's own role. Margin review and founder
-- decision roll back together. Neither budget nor gate is supplied by a client.
create function hd_inventory.studio_decide(p_session uuid,p_restaurant uuid,p_run uuid,p_version uuid,
  p_revision timestamptz,p_expected int,p_note text default null) returns void
language plpgsql security definer set search_path='' as $$
declare gate_name text; ticket text; cost int; projected int;
begin
  gate_name:=case when hd_inventory.studio_role(p_session,p_restaurant)='admin' then 'founder' else 'restaurant' end;
  select (w.payload->>'processing')::int into cost from hd_inventory.drop_runs r
    join hd_inventory.drops d on d.id=r.drop_id join hd_inventory.restaurants a on a.id=d.restaurant_id
    join hd_inventory.studio_requests w on w.request_id=r.id
    where r.id=p_run and r.offer_version=p_version and r.updated_at=p_revision and d.restaurant_id=p_restaurant
      and a.status='active' and d.status='active' and r.cancelled_at is null and r.approved_at is null
      and not exists(select from hd_inventory.restaurant_reviews where restaurant_id=a.id and reviewed_at is null)
    for update of r;
  if not found then raise exception 'Refresh the run before deciding'; end if;
  ticket:=hd_inventory.issue_gate_ticket(p_session,p_run,p_version,gate_name);
  if gate_name='founder' then
    projected:=hd_inventory.review_margin(p_session,p_run,p_version,cost,0,p_note);
    if projected is distinct from p_expected then raise exception 'Costs changed. Review the margin again'; end if;
  end if;
  perform hd_inventory.decide_offer(ticket,p_run,p_version,gate_name);
end $$;
revoke all on all tables in schema hd_inventory from public,anon,authenticated,service_role;
revoke all on all functions in schema hd_inventory from public,anon,authenticated,service_role;
