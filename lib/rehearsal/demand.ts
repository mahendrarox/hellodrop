// Isolated synthetic demand rehearsal. Go through the same hold, payment,
// refund and YES handlers as checkout. Never write sales numbers directly.
import type { PGlite, Transaction } from "@electric-sql/pglite";
import { hashBrowser, queries } from "../creators/candidate";
import { sqlCheckoutCandidate } from "../commerce/sql-checkout-store-candidate";
import {
  refundWorkerCandidate,
  simulateNextRefund,
  simulatedRefundProvider,
} from "../commerce/redemption-refund-candidate";
import { demandReport } from "../demand/report";
import { localServices } from "./services";

export type DemoAction = "load" | "fill" | "refund" | "request" | "yes";
async function purchase(db: Transaction, run: string, units: number) {
  const q = queries(db);
  const index = Number((await q.must("select count(*) n from hd_inventory.claims")).n);
  if (index >= 100) throw new Error("Sample buyer limit");
  const store = sqlCheckoutCandidate(db, db);
  const hold = await store.reserve({
    runId: run,
    phone: "+146955501" + String(index).padStart(2, "0"),
    browserHash: await hashBrowser(crypto.randomUUID()),
    requestId: crypto.randomUUID(),
    units,
  });
  const key = hold.id.replaceAll("-", "");
  const sessionId = "cs_test_" + key;
  await store.attach(hold.id, sessionId, null);
  const event = {
    id: "evt_" + key,
    kind: "paid",
    livemode: false,
    claimId: hold.id,
    sessionId,
    intentId: "pi_" + key,
    amountCents: hold.unitCents * units,
    currency: "usd",
    completedAt: (await q.must("select clock_timestamp() as ts")).ts,
  };
  const { result } = await q.must(
    "select hd_inventory.process_test_payment(hd_inventory.enqueue_test_payment($1::jsonb)) result",
    JSON.stringify(event),
  );
  if (result !== "fulfilled") throw new Error("Sample sale failed");
}
export async function simulate(db: PGlite, action: DemoAction) {
  return db.transaction((tx) => simulateInRun(tx, action));
}
export async function simulateInRun(tx: Transaction, action: DemoAction) {
  const q = queries(tx);
  const { run, seller, cap } = await q.must(`select t.run,d.restaurant_id seller,r.max_units_per_phone cap from rehearsal t
      join hd_inventory.drop_runs r on r.id=t.run join hd_inventory.drops d on d.id=r.drop_id order by t.seq desc limit 1`);
  const id = String(run);
  const before = await demandReport(tx, id);
  if (action === "fill") {
    let left = before.quantity - before.units - before.held;
    if (!before.units) left--; // Leave the last unit for a separate purchase.
    while (left > 0) {
      const n = Math.min(Number(cap), left);
      await purchase(tx, id, n);
      left -= n;
    }
  }
  if (action === "refund") {
    const r = await q.must(
      `select hd_inventory.start_test_claim_refund(
        (select id from hd_demand.sales where run_id=$1 order by completed_at desc,id desc limit 1),
        'admin_goodwill','hellodrop') ok`,
      id,
    );
    if (
      !r.ok ||
      !(await simulateNextRefund(refundWorkerCandidate(tx), simulatedRefundProvider(), "succeeded"))
    )
      throw new Error("Sample refund failed");
  }
  const pending = async () =>
    q.one(
      `select phone from hd_list.customers join hd_list.pending on customer=id
        where source='next' and targets @> jsonb_build_array(jsonb_build_object('soldRun',$1::text)) limit 1`,
      id,
    );
  if (action === "request") {
    const n = Number((await q.must("select count(*) n from hd_list.customers")).n);
    if (n >= 100 || (await pending())) throw new Error("Sample unavailable");
    const phone = "+197255501" + String(n).padStart(2, "0");
    if (
      (await localServices(tx, phone).list.join(
        phone,
        "next",
        String(seller),
        true,
        crypto.randomUUID(),
        undefined,
        id,
      )) !== "pending"
    )
      throw new Error("Request failed");
  }
  if (action === "yes") {
    const target = await pending();
    if (!target) throw new Error("No request for this batch");
    const phone = String(target.phone);
    if ((await localServices(tx, phone).list.reply(phone, crypto.randomUUID(), "YES")) !== "confirmed")
      throw new Error("Confirmation failed");
  }
  return { report: await demandReport(tx, id), pending: !!(await pending()) };
}
