-- Only installed on the disposable PostgreSQL cluster for the Claim preview.
-- One purchase per browser in this single-offer fixture. An expired claim
-- no longer blocks another attempt, even for the same browser and phone.
create unique index one_preview_purchase on hd_inventory.claims(browser_hash,run_id)
  where state in ('held','paid','refund_pending');

create function hd_inventory.preview_state(target uuid, visitor text) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('claim',case when c.state='held' then hd_inventory.checkout_claim(c) end,
    'status',c.state,'pass',case when c.state='paid' then hd_inventory.get_test_pass(p.token) end)
  from hd_inventory.claims c left join hd_inventory.private_passes p on p.claim_id=c.id
  where c.run_id=target and c.browser_hash=visitor and c.state in ('held','paid','refund_pending')
$$;
create function hd_inventory.preview_work(target uuid) returns setof jsonb
language sql stable security definer set search_path='' as $$
  select hd_inventory.checkout_claim(c) from hd_inventory.claims c
  where c.run_id=target and c.state='held' order by c.hold_expires_at
$$;
revoke all on function hd_inventory.preview_state(uuid,text),hd_inventory.preview_work(uuid) from public;
grant execute on function hd_inventory.preview_state(uuid,text),hd_inventory.preview_work(uuid),
  hd_inventory.enqueue_test_payment(jsonb),hd_inventory.process_test_payment(text),
  hd_inventory.get_test_pass(text) to test_worker;
