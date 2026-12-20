// Private test operator interface. No transfer API. Staff IDs come from the
// trusted fixture, never a public route. Evidence simulates the manual register.
import { queries, type Store } from "./candidate";
export function operator(store: Store, actor: string) {
  const tx = <T>(fn: (q: ReturnType<typeof queries>) => Promise<T>) =>
    store.transaction(async (c) => {
      const q = queries(c);
      await q.must("select 1 from hd_creator.staff where actor=$1", actor);
      await q.must("select 1 from hd_creator.control where enabled for share");
      return fn(q);
    });
  const audit = (q: ReturnType<typeof queries>, subject: string, action: string, evidence: string) =>
    q.rows(
      "insert into hd_creator.audit(actor,subject,action,evidence) values($1,$2,$3,$4)",
      actor,
      subject,
      action,
      evidence,
    );
  return {
    approve: (creator: string, metros: string[], terms: string) =>
      tx(async (q) => {
        if (!metros.length || metros.some((m) => !m?.trim())) throw new Error("Missing coverage");
        await q.must(
          `update hd_creator.accounts set status='active',approved_by=$1,metros=$2,terms=$3 where id=$4
       and status='pending' and exists(select from hd_creator.markets where area=hd_creator.accounts.area and metro=any($2)) returning 1`,
          actor,
          metros,
          terms,
          creator,
        );
      }),
    suspend: (creator: string, note: string) =>
      tx(async (q) => {
        await q.must("update hd_creator.accounts set status='suspended' where id=$1 returning 1", creator);
        await q.rows(
          "select hd_creator.reverse_earning(claim,'suspended') from hd_creator.earnings where creator=$1 and state not in ('paid','void')",
          creator,
        );
        await audit(q, creator, "suspend", note);
      }),
    publishTerms: (
      run: string,
      keyword: string,
      processing: number,
      changes: string,
      material: boolean,
      override?: { note: string; budget: number },
    ) =>
      tx(async (q) => {
        const b = await q.must(
          `select b.drop_id,b.price_cents,b.quantity,b.offer_version,r.area_id,
       (select old.price_cents from hd_inventory.drop_runs old where old.drop_id=b.drop_id and old.run_number<b.run_number
        order by old.run_number desc limit 1) previous
       from hd_inventory.drop_runs b join hd_inventory.drops d on d.id=b.drop_id join hd_inventory.restaurants r on r.id=d.restaurant_id
       where b.id=$1 and b.approved_version=b.offer_version and b.cancelled_at is null for update of b`,
          run,
        );
        const fresh = 150,
          repeat = 75,
          margin = Math.floor(Number(b.price_cents) * 0.15) - processing;
        if (margin < fresh) {
          await q.must("select 1 from hd_creator.staff where actor=$1 and role='founder'", actor);
          if (!override?.note.trim() || !(override.budget >= (fresh - margin) * Number(b.quantity)))
            throw new Error("Founder budget required");
        }
        if (!changes.trim()) throw new Error("Missing schedule details");
        const inserted = await q.one(
          `insert into hd_creator.policies(run_id,version,new_fee,repeat_fee,processing,override_by,note,budget)
       values($1,$2,$3,$4,$5,$6,$7,$8) on conflict(run_id) do nothing returning 1`,
          run,
          b.offer_version,
          fresh,
          repeat,
          processing,
          margin < fresh ? actor : null,
          override?.note,
          override?.budget,
        );
        if (!inserted) return;
        await q.rows(
          "insert into hd_creator.keywords values($1,$2,$3) on conflict(drop_id) do nothing",
          b.drop_id,
          b.area_id,
          keyword,
        );
        if (
          material ||
          (b.previous && Math.abs(Number(b.price_cents) - Number(b.previous)) > Number(b.previous) * 0.2)
        ) {
          await q.rows("update hd_creator.tags set reconfirm=true where drop_id=$1", b.drop_id);
          await q.rows(
            "update hd_creator.media set state='pending' where drop_id=$1 and state='approved'",
            b.drop_id,
          );
        }
        await q.rows(
          `insert into hd_creator.notices select $1,t.creator,$2 from hd_creator.tags t join hd_creator.accounts a on a.id=t.creator
       where t.drop_id=$3 and t.active and a.status='active' on conflict do nothing`,
          run,
          changes,
          b.drop_id,
        );
        return { newMargin: margin - fresh, repeatMargin: margin - repeat };
      }),
    review: (asset: string, approved: boolean, reason?: string) =>
      tx(async (q) => {
        if (!approved && (!reason?.trim() || /[\r\n]/.test(reason)))
          throw new Error("One-line reason required");
        const decision = approved ? "approved" : "rejected";
        await q.must(
          `update hd_creator.media m set state=$2 where id=$1 and state='pending'
       and exists(select from hd_creator.tags t where t.creator=m.creator and t.drop_id=m.drop_id and t.active and not t.reconfirm) returning 1`,
          asset,
          decision,
        );
        await q.rows(
          "insert into hd_creator.reviews(asset_id,actor,decision,reason) values($1,$2,$3,$4)",
          asset,
          actor,
          decision,
          reason,
        );
      }),
    decide: (claim: string, clear: boolean, evidence: string) =>
      tx(async (q) => {
        await q.must(
          `update hd_creator.earnings set state=$2,reason=null where claim=$1 and state='held' returning 1`,
          claim,
          clear ? "pending" : "void",
        );
        await audit(q, claim, clear ? "release" : "void", evidence);
      }),
    refresh: () => tx((q) => q.rows("select hd_creator.refresh()")),
    summary: () =>
      tx((q) =>
        q.rows(`select a.handle,count(*) filter(where e.first_sale and c.verified_buyer is not null) new_buyers,
    count(r.claim_id) redeemed,coalesce(sum(e.cents) filter(where e.state='payable' and e.payout is null),0) payable,
    coalesce(sum(e.cents) filter(where e.state='paid'),0) paid,
    avg((c.state='refunded')::int) refund_rate,
    count(*) filter(where exists(select from hd_list.entries x where x.customer=c.verified_buyer and x.confirmed_at>=c.created_at)) joins,
    count(*) filter(where exists(select from hd_inventory.claims n where n.phone=c.phone
      and n.provider_paid_at>c.provider_paid_at and n.provider_paid_at<=c.provider_paid_at+interval '30 days')) repeat30
    from hd_creator.earnings e join hd_inventory.claims c on c.id=e.claim join hd_creator.accounts a on a.id=e.creator
    left join hd_inventory.redemption_records r on r.claim_id=e.claim group by a.handle`),
      ),
    windows: () =>
      tx((q) =>
        q.rows(`select h.hours,v.platform,count(*) holds,avg(o.elapsed_seconds) seconds_to_hold,
     avg(extract(epoch from c.provider_paid_at-v.qualified_at)) seconds_to_payment,count(c.provider_paid_at) purchases,
     count(r.claim_id) redemptions from hd_creator.observations o join hd_creator.visits v on v.id=o.visit
     join hd_inventory.claims c on c.id=o.claim left join hd_inventory.redemption_records r on r.claim_id=c.id
     cross join (values(1),(6),(12),(24),(72),(168)) h(hours)
     where o.elapsed_seconds<h.hours*3600 group by h.hours,v.platform order by h.hours`),
      ),
    prepare: (creator: string, week: string) =>
      tx(async (q) => {
        await q.must("select 1 from hd_creator.accounts where id=$1 and status='active' for update", creator);
        await q.rows("select hd_creator.refresh()");
        const prior = await q.one(
          "select * from hd_creator.payouts where creator=$1 and week=$2 for update",
          creator,
          week,
        );
        if (prior && prior.state !== "failed") return prior;
        if (prior) {
          // Reuse the same id only when every original line remains eligible.
          const items = await q.rows(
            "select state,hd_inventory.test_export_matches(run_id) reconciled from hd_creator.earnings where payout=$1 for update",
            prior.id,
          );
          if (items.some((e) => e.state !== "payable" || !e.reconciled))
            throw new Error("Close confirmed unpaid period first");
          await q.rows("update hd_creator.earnings set state='in_payout' where payout=$1", prior.id);
          return q.must("update hd_creator.payouts set state='sending' where id=$1 returning *", prior.id);
        }
        const items = await q.rows(
          `select claim,cents from hd_creator.earnings where creator=$1 and state='payable' and payout is null
       and hd_inventory.test_export_matches(run_id) and created_at < ($2::date+7)::timestamptz for update`,
          creator,
          week,
        );
        const debts = await q.rows(
          "select claim,cents from hd_creator.adjustments where creator=$1 and payout is null for update",
          creator,
        );
        const total = [...items, ...debts].reduce((n, e) => n + Number(e.cents), 0);
        if (total <= 0) return null;
        const payout = await q.must(
          "insert into hd_creator.payouts(creator,week,cents,state,actor) values($1,$2,$3,'sending',$4) returning *",
          creator,
          week,
          total,
          actor,
        );
        await q.rows(
          "update hd_creator.earnings set payout=$1,state='in_payout' where claim=any($2::uuid[])",
          payout.id,
          items.map((i) => i.claim),
        );
        await q.rows(
          "update hd_creator.adjustments set payout=$1 where claim=any($2::uuid[])",
          payout.id,
          debts.map((i) => i.claim),
        );
        return payout;
      }),
    // No transport. Staff records an independent synthetic transfer receipt.
    reconcile: (
      id: string,
      receipt: { key: string; status: "paid" | "unpaid" | "unknown"; cents: number; reference: string },
    ) =>
      tx(async (q) => {
        const p = await q.must("select * from hd_creator.payouts where id=$1 for update", id);
        if (p.state !== "sending" || receipt.status === "unknown") return p.state;
        if (
          receipt.key !== id ||
          receipt.cents !== p.cents ||
          !/^test_[a-z0-9_]+$/.test(receipt.reference) ||
          !["paid", "unpaid"].includes(receipt.status)
        )
          throw new Error("Unmatched receipt");
        const paid = receipt.status === "paid";
        await audit(q, id, receipt.status, receipt.reference);
        await q.rows(
          "update hd_creator.payouts set state=$2,reference=$3,actor=$4 where id=$1",
          id,
          paid ? "paid" : "failed",
          paid ? receipt.reference : null,
          actor,
        );
        const lines = await q.rows(
          `update hd_creator.earnings set state=case when $2 then 'paid' when reason is not null then 'void' else 'payable' end
       where payout=$1 and state='in_payout' returning claim,reason`,
          id,
          paid,
        );
        for (const line of lines)
          if (paid && line.reason)
            await q.rows("select hd_creator.reverse_earning($1,$2)", line.claim, line.reason);
        return paid ? "paid" : "failed";
      }),
    closeUnpaid: (id: string, note: string) =>
      tx(async (q) => {
        await q.must(
          "update hd_creator.payouts set state='closed' where id=$1 and state='failed' returning 1",
          id,
        );
        await q.rows("update hd_creator.earnings set payout=null where payout=$1 and state='payable'", id);
        await q.rows("update hd_creator.adjustments set payout=null where payout=$1", id);
        await audit(q, id, "close_unpaid", note);
      }),
  };
}
