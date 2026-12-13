"use client";
import { useEffect, useState } from "react";
import { dollars } from "../../../lib/claim/core";
import { createPreview } from "../../claim/preview";

type Row = { id: string; firstName: string; quantity: number; amountCents: number; status: string; pickupCode: string; payoutHold: boolean };

/** UC-037: the paid orders for one Drop (`?drop=<id>`). Unpaid holds are never listed as orders. */
export function PaidOrders() {
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("drop") ?? "";
    createPreview(id).then((p) => p.service.paidOrders(id)).then(setRows);
  }, []);
  if (rows === null) return null;
  return (
    <section data-testid="paid-orders" style={{ background: "#fff", border: "1px solid #ddd", borderRadius: 12, padding: 16 }}>
      <h1 style={{ fontSize: 20, margin: "0 0 8px" }}>Paid orders</h1>
      <p data-testid="preview-label" role="note" style={{ fontSize: 13, background: "#fff7e0", padding: 8, borderRadius: 8 }}>Same-browser preview — this list shows only orders made in this browser. It is not the restaurant&apos;s customer order list.</p>
      {rows.length === 0 ? <p data-testid="paid-orders-empty">No paid orders yet.</p> : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {rows.map((r) => (
            <li key={r.id} data-testid="paid-order" style={{ padding: "8px 0", borderTop: "1px solid #eee" }}>
              <span data-testid="po-name">{r.firstName}</span> · <span data-testid="po-qty">{r.quantity}</span> × · <span data-testid="po-amount">{dollars(r.amountCents)}</span> · <span data-testid="po-status">{r.status}</span> · code <span data-testid="po-code">{r.pickupCode}</span>
              {r.payoutHold ? <span data-testid="po-hold"> · payout on hold</span> : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
