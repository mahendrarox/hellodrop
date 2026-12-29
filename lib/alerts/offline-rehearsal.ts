import { samplePhone } from "../droplist/copy";

// Step 5 offline rehearsal only. This is deliberately an in-memory model:
// there is no route, database, enrollment, sender, provider or network call.
// The caller supplies the already-approved wording and version. Keeping that
// input explicit prevents this rehearsal from inventing alert copy.
export type ConsentSource = "checkout" | "homepage" | "sold_out" | "alerts";

export type ConsentEvent = {
  id: string;
  phone: string;
  source: ConsentSource;
  acceptedAt: number;
  wordingVersion: string;
  wording: string;
  orderId?: string;
};

export type CheckedOrder = { orderId: string; consentEventId: string };
export type ConsentReceipt = { orderId: string; consentEventId: string; recordedAt: number };

const nonempty = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

function requireValue(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

/**
 * A deterministic rehearsal ledger for the Alerts/DropList handoff.
 * Consent events are append-only; recipients are deduplicated only when read.
 */
export function offlineAlertsRehearsal() {
  const events: ConsentEvent[] = [];
  const checked = new Map<string, CheckedOrder>();
  const receipts = new Map<string, ConsentReceipt>();

  function consent(input: Omit<ConsentEvent, "phone"> & { phone: string }) {
    requireValue(nonempty(input.id), "Missing consent event id");
    requireValue(nonempty(input.wordingVersion) && nonempty(input.wording), "Missing approved alert wording");
    requireValue(Number.isSafeInteger(input.acceptedAt) && input.acceptedAt > 0, "Invalid consent time");
    const event: ConsentEvent = {
      ...input,
      // samplePhone both normalizes the value and keeps this rehearsal
      // restricted to the repository's synthetic 555 test numbers.
      phone: samplePhone(input.phone),
    };
    events.push(structuredClone(event));
    return structuredClone(event);
  }

  function checkOrder(input: CheckedOrder) {
    requireValue(nonempty(input.orderId) && nonempty(input.consentEventId), "Missing checked order identity");
    requireValue(events.some((event) => event.id === input.consentEventId && event.orderId === input.orderId), "Unknown consent event");
    checked.set(input.orderId, structuredClone(input));
  }

  function receipt(input: ConsentReceipt) {
    requireValue(nonempty(input.orderId) && nonempty(input.consentEventId), "Missing receipt identity");
    requireValue(Number.isSafeInteger(input.recordedAt) && input.recordedAt > 0, "Invalid receipt time");
    const expected = checked.get(input.orderId);
    requireValue(expected?.consentEventId === input.consentEventId, "Receipt does not match checked order");
    receipts.set(input.orderId, structuredClone(input));
  }

  function recipients() {
    return [...new Set(events.map((event) => event.phone))];
  }

  function missingReceipts() {
    return [...checked.values()]
      .filter((order) => !receipts.has(order.orderId))
      .map((order) => structuredClone(order));
  }

  return {
    consent,
    checkOrder,
    receipt,
    events: () => events.map((event) => structuredClone(event)),
    recipients,
    missingReceipts,
  };
}
