import { describeDeployment } from "../../../lib/release/deployment-info";

/** Which commit and which environment is deployed. Secret-free: see describeDeployment. */
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(describeDeployment(process.env), { headers: { "cache-control": "no-store" } });
}
