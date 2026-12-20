import type { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";

// T-114: retain PostgreSQL microseconds, including when both sales round to the same second.
export async function firstSellout(db: PGlite) {
  const { rows } = await db.query<{ stamp: string | null }>(
    "select first_sold_out_at::text stamp from hd_inventory.drop_runs where id=(select run from rehearsal order by seq desc limit 1)",
  );
  assert.ok(rows[0]?.stamp);
  return rows[0].stamp;
}
