import { notFound } from "next/navigation";
import { setupAllowed } from "../../../../lib/simulation/setup-access";
import { Setup } from "./setup";

export default async function SetupPage() {
  if (!await setupAllowed()) notFound();
  return <Setup hosted={process.env.VERCEL_ENV==="preview"} />;
}
