-- Read only. Run with an authorized operator role after 013, never in checkout.
-- Count distinct requests across surfaces without exposing any number.
-- A request is NOT a verified subscription or permission to send.
-- Compare while orders are retained. Expired holds may be gone by the
-- next check. Their surviving receipts remain valid history, not errors.
WITH checked_orders AS (
  SELECT r.drop_id, r.revision, o
  FROM hd_studio.test_run r
  CROSS JOIN LATERAL jsonb_array_elements(r.state->'orders') o
  WHERE o ? 'nextDrop'
), missing AS (
  SELECT c.drop_id, c.revision, c.o->>'id' AS order_id
  FROM checked_orders c
  WHERE NOT EXISTS (
    SELECT 1 FROM hd_studio.drop_list_intent i
    WHERE i.source='checkout'
      AND i.order_id=(c.o->>'id')::uuid
      AND i.drop_id=c.drop_id AND i.revision=c.revision
      AND i.phone=c.o->>'phone'
      AND i.wording_version=c.o->'nextDrop'->>'version'
      AND i.wording=c.o->'nextDrop'->>'wording'
      AND i.accepted_at=to_timestamp((c.o->'nextDrop'->>'at')::bigint/1000.0)
  )
)
SELECT count(*)::int AS receipts,
       count(DISTINCT phone)::int AS unique_numbers,
       (SELECT count(*)::int FROM missing) AS mismatch_count,
       COALESCE((SELECT jsonb_agg(m ORDER BY m.order_id) FROM missing m),'[]'::jsonb) AS mismatches
FROM hd_studio.drop_list_intent;
