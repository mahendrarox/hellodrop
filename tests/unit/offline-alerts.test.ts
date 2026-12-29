import { test } from "node:test";
import assert from "node:assert/strict";
import { offlineAlertsRehearsal } from "../../lib/alerts/offline-rehearsal";

const wording = "Approved synthetic wording supplied by the caller.";
const add = (ledger: ReturnType<typeof offlineAlertsRehearsal>, id: string, phone: string, orderId: string) =>
  ledger.consent({
    id,
    phone,
    source: "checkout",
    acceptedAt: 1_735_000_000_000,
    wordingVersion: "fixture-v1",
    wording,
    orderId,
  });

test("[#497 RD-03] preserves every consent event while deduplicating recipients by normalized phone", () => {
  const ledger = offlineAlertsRehearsal();
  add(ledger, "event-1", "(214) 555-0101", "order-1");
  add(ledger, "event-2", "+1 214-555-0101", "order-2");
  add(ledger, "event-3", "214.555.0102", "order-3");

  assert.equal(ledger.events().length, 3);
  assert.deepEqual(ledger.events().map((event) => event.id), ["event-1", "event-2", "event-3"]);
  assert.deepEqual(ledger.recipients(), ["+12145550101", "+12145550102"]);
});

test("[#497 RD-03] detects a checked order whose consent receipt was not recorded", () => {
  const ledger = offlineAlertsRehearsal();
  add(ledger, "event-1", "202-555-0101", "order-1");
  add(ledger, "event-2", "202-555-0102", "order-2");
  ledger.checkOrder({ orderId: "order-1", consentEventId: "event-1" });
  ledger.checkOrder({ orderId: "order-2", consentEventId: "event-2" });
  ledger.receipt({ orderId: "order-1", consentEventId: "event-1", recordedAt: 1_735_000_000_001 });

  assert.deepEqual(ledger.missingReceipts(), [{ orderId: "order-2", consentEventId: "event-2" }]);
});

test("[#497 RD-03] rejects non-synthetic numbers, forged wording and mismatched receipts without sending anything", () => {
  const ledger = offlineAlertsRehearsal();
  assert.throws(() => add(ledger, "bad-phone", "214-555-0200", "order-1"), /Synthetic numbers only/);
  assert.throws(
    () => ledger.consent({ id: "bad-copy", phone: "202-555-0101", source: "alerts", acceptedAt: 1, wordingVersion: "", wording: "", orderId: undefined }),
    /approved alert wording/,
  );
  add(ledger, "event-1", "202-555-0101", "order-1");
  ledger.checkOrder({ orderId: "order-1", consentEventId: "event-1" });
  assert.throws(
    () => ledger.receipt({ orderId: "order-1", consentEventId: "event-other", recordedAt: 2 }),
    /does not match checked order/,
  );
  assert.deepEqual(ledger.recipients(), ["+12025550101"]);
  assert.deepEqual(ledger.missingReceipts(), [{ orderId: "order-1", consentEventId: "event-1" }]);
});
