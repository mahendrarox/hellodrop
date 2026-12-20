import type { Demand } from "../demand/report";
import { soldDuration } from "../feed/face";

// A display hint only. The share card has stricter evidence rules than stock.
export function stockReceipt(state: string | null, available: number, d?: Demand | null) {
  const full = available === 0 && d && !d.cancelled && d.held === 0 && d.units === d.quantity;
  const status = full ? "full" : d?.held ? "held" : "";
  return [state ?? "", available, status, full ? d.face_seconds ?? "" : ""].join("|");
}

export function stockFact(receipt: string, max: number, fallback: string) {
  const [state, raw, status, elapsed] = receipt.split("|");
  if (!/^(0|[1-9]\d*)$/.test(raw ?? "") || Number(raw) > max) return fallback;
  if (raw !== "0") return raw + " left";
  if (state === "held" || status === "held") return "All being claimed";
  if (status !== "full") return "Back soon";
  // Earlier receipts held abbreviated card copy. Only format numeric seconds.
  const ms = Number(elapsed) * 1000;
  return /^\d+$/.test(elapsed ?? "") && Number.isSafeInteger(ms)
    ? "Sold out in " + soldDuration(ms)
    : "Sold out";
}
