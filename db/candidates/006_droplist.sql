-- #323. Disposable synthetic PostgreSQL only after 005. No hosted grants.
create schema hd_list;
revoke all on schema hd_list from public,anon,authenticated,service_role;
create table hd_list.customers (
  id uuid primary key default gen_random_uuid(),
  phone text unique not null check(phone ~ '^\+1[2-9][0-9]{2}55501[0-9]{2}$'),
  verified_at timestamptz, stopped_at timestamptz
);
-- Pending changes cannot mutate an existing follow. Only one outstanding
-- request per phone, so a YES never silently confirms a second form.
create table hd_list.pending (
  customer uuid primary key references hd_list.customers,
  requested_at timestamptz not null, source text not null, wording text not null,
  targets jsonb not null check(jsonb_array_length(targets) between 1 and 2)
);
create table hd_list.entries (
  customer uuid not null references hd_list.customers,
  scope text not null check(scope in ('run','restaurant','area')),
  target uuid not null, source text not null, wording text not null,
  consent_at timestamptz not null, confirmed_at timestamptz not null,
  primary key(customer,scope,target)
);
create table hd_list.codes (
  customer uuid primary key references hd_list.customers,
  browser uuid not null, code text not null, expires_at timestamptz not null,
  attempts int not null default 0 check(attempts between 0 and 5)
);
create table hd_list.sessions (
  browser uuid primary key, customer uuid not null references hd_list.customers,
  signed_in_at timestamptz not null, expires_at timestamptz not null
);
create table hd_list.submissions (
  customer uuid not null references hd_list.customers,
  request_id uuid not null, primary key(customer,request_id)
);
create table hd_list.inbound (
  event_id uuid primary key, customer uuid not null references hd_list.customers,
  received_at timestamptz not null
);
-- The simulated inbox IS the provider. A write and receipt commit together.
-- No phone, email address, pass token or external transport in this ledger.
create table hd_list.messages (
  customer uuid not null references hd_list.customers,
  dedupe text not null, kind text not null check(kind in
    ('order','auth','confirm','marketing','reminder','feedback','apology')),
  channel text not null check(channel in ('sms','email')), body text not null,
  run_id uuid references hd_inventory.drop_runs, claim_id uuid references hd_inventory.claims,
  sent_at timestamptz not null, primary key(customer,dedupe),
  check(channel='sms' or kind='order'),
  check(kind not in ('marketing','reminder') or run_id is not null)
);
create unique index one_notice on hd_list.messages(customer,run_id)
  where kind in ('marketing','reminder');
create unique index one_feedback on hd_list.messages(claim_id) where kind='feedback';
create table hd_list.feedback (
  claim_id uuid primary key references hd_inventory.claims,
  score int not null check(score between 1 and 3), received_at timestamptz not null
);
create table hd_list.incidents (
  claim_id uuid primary key references hd_list.feedback, opened_at timestamptz not null
);
-- Only internal counts by restaurant/run. No phone, session or customer fields.
create view hd_list.feedback_totals as
  select d.restaurant_id,c.run_id,f.score,count(*) responses
  from hd_list.feedback f join hd_inventory.claims c on c.id=f.claim_id
  join hd_inventory.drop_runs r on r.id=c.run_id join hd_inventory.drops d on d.id=r.drop_id
  group by d.restaurant_id,c.run_id,f.score;
revoke all on all tables in schema hd_list from public,anon,authenticated,service_role;
