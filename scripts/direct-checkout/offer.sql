-- Loaded only into the disposable database. Expose one approved live run,
-- current capacity and this browser's hold, never a phone, claim or session.
create function hd_inventory.buyer_offer(target uuid, visitor text) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'name', r.name, 'seller', s.name, 'address', s.address,
    'pickupStart', r.use_starts_at, 'pickupEnd', r.use_ends_at, 'zone', a.time_zone,
    'cents', r.price_cents, 'free', r.quantity-r.held_units-r.paid_units,
    'limit', r.max_units_per_phone, 'soldOut', r.paid_units=r.quantity,
    'own', (select jsonb_build_object('units', c.units, 'expiresAt', c.hold_expires_at,
             'pending', c.hold_expires_at<=statement_timestamp())
            from hd_inventory.claims c
            where c.run_id=r.id and c.browser_hash=visitor and c.state='held')
  )
  from hd_inventory.drop_runs r join hd_inventory.drops d on d.id=r.drop_id
  join hd_inventory.restaurants s on s.id=d.restaurant_id
  join hd_inventory.areas a on a.id=s.area_id
  cross join hd_inventory.checkout_control g
  where r.id=target and d.status='active' and s.status='active'
    and r.approved_at is not null and r.approved_version=r.offer_version and r.cancelled_at is null
    and r.opens_at<=statement_timestamp() and r.closes_at>statement_timestamp()
    and g.singleton and g.test_enabled and not g.paused
    and not (r.id=any(g.paused_runs)) and not (s.area_id=any(g.paused_areas))
$$;
revoke all on function hd_inventory.buyer_offer(uuid,text) from public;
grant execute on function hd_inventory.buyer_offer(uuid,text) to test_checkout;
