// #319 no deployed database client. The trusted server will provide separately
// scoped, parameterized reservation and recovery-worker connections after F2.
import type {CheckoutStore,HeldClaim} from "./test-checkout-candidate";
export interface SqlCandidateConnection {
  query(sql:string,params?:unknown[]):Promise<{rows:Record<string,unknown>[]}>;
}
function claim(value:unknown):HeldClaim {
  if(!value||typeof value!=="object")throw new Error("Missing claim projection");
  const c=value as HeldClaim;
  if(typeof c.id!=="string"||typeof c.name!=="string"||!Number.isInteger(c.unitCents)||c.unitCents<500||c.unitCents>20000||c.unitCents%100!==0
    ||!Number.isInteger(c.units)||c.units<1||c.units>4||!Number.isFinite(Date.parse(c.createdAt))||!Number.isFinite(Date.parse(c.expiresAt))
    ||Date.parse(c.expiresAt)<=Date.parse(c.createdAt)||!(c.sessionId===null||typeof c.sessionId==="string")
    ||!(c.url===null||typeof c.url==="string"))throw new Error("Invalid claim projection");
  return c;
}
export function sqlCheckoutCandidate(reservation:SqlCandidateConnection,worker:SqlCandidateConnection):CheckoutStore & {recoveryCandidates():Promise<HeldClaim[]>}{
  return {
    async reserve(r){
      const rows=await reservation.query("select hd_inventory.reserve_test_hold($1,$2,$3,$4,$5) claim",[r.runId,r.phone,r.browserHash,r.requestId,r.units]);
      return claim(rows.rows[0]?.claim);
    },
    async attach(id,sessionId,url){
      const rows=await worker.query("select hd_inventory.attach_test_session($1,$2,$3) claim",[id,sessionId,url]);
      return claim(rows.rows[0]?.claim);
    },
    async releaseExpired(id,sessionId){
      const rows=await worker.query("select hd_inventory.release_expired_test_session($1,$2) released",[id,sessionId]);
      if(typeof rows.rows[0]?.released!=="boolean")throw new Error("Invalid release response");
      return rows.rows[0].released;
    },
    async recoveryCandidates(){
      return (await worker.query("select hd_inventory.test_recovery_candidates() claim")).rows.map(row=>claim(row.claim));
    }
  };
}
