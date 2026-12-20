import type { SqlCandidateConnection } from "../commerce/sql-checkout-store-candidate";

export type Demand = {
  dish: string;
  restaurant: string;
  area: string;
  quantity: number;
  held: number;
  units: number;
  orders: number;
  buyers: number;
  first_ten: number;
  requests: number;
  timeline: [number, number][];
  cancelled: boolean;
  shareable: boolean;
  // The card rounds up. The feed reports only completed minutes or hours.
  seconds: number | null;
  face_seconds: number | null;
};

// Only a trusted adapter may choose the run. No caller-supplied sales or timing.
export async function demandReport(db: SqlCandidateConnection, run: string): Promise<Demand> {
  const result = await db.query(
    `select dish,restaurant,area,quantity,held,units,orders,buyers,
    first_ten,requests,timeline,cancelled,shareable,
    ceil(extract(epoch from first_sold_out_at-opens_at))::int seconds,
    floor(extract(epoch from first_sold_out_at-opens_at))::int face_seconds
    from hd_demand.report where run_id=$1`,
    [run],
  );
  if (result.rows.length !== 1) throw new Error("Run unavailable");
  return result.rows[0] as Demand;
}

export function cardFacts(d: Demand) {
  if (
    !d.shareable ||
    d.cancelled ||
    d.held !== 0 ||
    d.quantity !== d.units ||
    d.seconds === null ||
    !Number.isSafeInteger(d.seconds) ||
    d.seconds < 0
  )
    return null;
  const minutes = Math.ceil(d.seconds / 60);
  const duration =
    d.seconds < 60
      ? "under 1 min"
      : minutes < 60
        ? minutes + " min"
        : Math.floor(minutes / 60) + " hr" + (minutes % 60 ? " " + (minutes % 60) + " min" : "");
  return {
    dish: d.dish,
    restaurant: d.restaurant,
    area: d.area,
    duration,
    units: d.units + " of " + d.quantity + " sold",
    interest: d.requests ? d.requests + " asked for the next Drop" : "",
  };
}
