// Offline only. No route, credentials, persistence, provider or send operation.
// Context is supplied by a trusted fixture, never taken from the submitted form.
import {samplePhone} from "../../lib/droplist/copy";
import {nextDropCopy, nextDropWordingVersion} from "../../lib/pilot/next-drop";
import type {Order} from "../../lib/pilot/run";

type Origin =
  | {source: "homepage" | "alerts"; area: string}
  | {source: "sold_out"; restaurant: string}
  | {source: "checkout"; restaurant: string; area: string; dropVersion: string};
type Context = Origin & {requestId: string; at: number};
type Standalone = Exclude<Context, {source:"checkout"}>;
type CheckedOrder = Pick<Order,"id"|"phone"|"nextDrop"> & {dropVersion:string};
type Submission = {phone: unknown; consent: unknown; version: unknown};
type Receipt = {
  requestId: string; phone: string; at: number; source: Origin["source"];
  scopes: string[]; wording: string; version: string; dropVersion?:string;
};
const week = 7 * 24 * 60 * 60 * 1000;
function numberForTest(value: unknown) {
  if (typeof value !== "string" || value.length > 24) throw Error("Test number required");
  const phone = samplePhone(value);
  if (!/^\+1(202|214)55501\d{2}$/.test(phone)) throw Error("Test number required");
  return phone;
}

export function rehearseAlerts() {
  const receipts = new Map<string, Receipt>();
  const confirmed = new Set<string>();
  const revoked = new Set<string>();
  const stopped = new Set<string>();
  const seen = new Map<string, Set<string>>();

  function counts() {
    return {receipts:receipts.size, uniqueNumbers:new Set([...receipts.values()].map(r=>r.phone)).size};
  }

  function request(context: Context, input: Submission) {
    if (input.consent !== true || input.version !== nextDropWordingVersion) return "ignored";
    const phone = numberForTest(input.phone);
    if (!context.requestId.trim() || !Number.isSafeInteger(context.at) || context.at<0) throw Error("Invalid request");
    const dropVersion=context.source==="checkout" ? context.dropVersion : undefined;
    if(context.source==="checkout"&&!dropVersion?.trim())throw Error("Missing Drop revision");
    const scopes: string[] = [];
    if (context.source === "homepage" || context.source === "alerts" || context.source === "checkout") {
      if (!context.area.trim()) throw Error("Missing area");
      scopes.push("area:" + context.area);
    }
    if (context.source === "sold_out" || context.source === "checkout") {
      if (!context.restaurant.trim()) throw Error("Missing restaurant");
      scopes.push("restaurant:" + context.restaurant);
    }
    if (!scopes.length) throw Error("Unknown source");
    const previous = receipts.get(context.requestId);
    if (previous) {
      if (previous.phone !== phone || previous.source !== context.source || previous.dropVersion!==dropVersion ||
          JSON.stringify(previous.scopes) !== JSON.stringify(scopes)) throw Error("Request mismatch");
      return "duplicate";
    }
    stopped.delete(phone);
    receipts.set(context.requestId, {requestId: context.requestId, at: context.at, source: context.source,
      scopes, phone, dropVersion, version: nextDropWordingVersion, wording: nextDropCopy});
    return "pending";
  }

  return {
    request,
    // These are the real checkbox and version field names. Source, scope,
    // time and request ID come exclusively from the trusted test fixture.
    submit(context: Standalone, form: FormData) {
      if (!["alerts","homepage","sold_out"].includes(context.source)) throw Error("Invalid surface");
      if (["phone","nextDrop","nextDropVersion"].some(key=>form.getAll(key).length!==1)) return "ignored";
      return request(context,{phone:form.get("phone"),consent:form.get("nextDrop")==="on",
        version:form.get("nextDropVersion")});
    },
    // Mirror the read-only checkout audit without installing 013. Compare the
    // original order snapshot, including its wording, even after a global STOP.
    auditCheckout(orders: readonly CheckedOrder[]) {
      const mismatches=[];
      for(const order of orders){
        if(!order.nextDrop)continue;
        const r=receipts.get(order.id);
        const phone=numberForTest(order.phone);
        if(!r || r.source!=="checkout" || r.dropVersion!==order.dropVersion || r.phone!==phone ||
          r.version!==order.nextDrop.version || r.wording!==order.nextDrop.wording || r.at!==order.nextDrop.at){
          mismatches.push({orderId:order.id,dropVersion:order.dropVersion});
        }
      }
      return {...counts(), mismatches};
    },
    // Simulates a verified, request-bound YES in a test. Never accepts a client flag.
    verifiedReply(raw: string, requestId: string, at: number) {
      const phone = numberForTest(raw);
      const receipt = receipts.get(requestId);
      if (!receipt || receipt.phone !== phone || stopped.has(phone) || !Number.isSafeInteger(at) ||
          at < receipt.at || at - receipt.at >= week || confirmed.has(requestId) || revoked.has(requestId)) return false;
      confirmed.add(requestId);
      return true;
    },
    stop(raw: string) {
      const phone = numberForTest(raw);
      stopped.add(phone);
      for (const record of receipts.values()) if (record.phone === phone) {
        confirmed.delete(record.requestId);
        revoked.add(record.requestId);
      }
    },
    evidence(id: string) {
      const r = receipts.get(id);
      if (!r) return null;
      return {at:r.at, source:r.source, scopes:[...r.scopes], version:r.version, wording:r.wording};
    },
    // Return counts only. Every run ID represents one genuine opening. Repeating
    // that event cannot count the same person twice, even across both scopes.
    previewOpening(run: {id:string; area:string; restaurant:string; open:boolean}) {
      const prior = seen.get(run.id) ?? new Set<string>();
      const before = prior.size;
      if (run.open === true && run.id.trim()) {
        for (const r of receipts.values()) {
          if (!confirmed.has(r.requestId) || stopped.has(r.phone)) continue;
          if (r.scopes.includes("area:" + run.area) || r.scopes.includes("restaurant:" + run.restaurant))
            prior.add(r.phone);
        }
        seen.set(run.id, prior);
      }
      return {...counts(), newlyMatched:prior.size-before};
    },
  };
}
