import { cookies, headers } from "next/headers";
import { access, cookieName, signedIn } from "./access";
import { stagingEnabled } from "../env/staging-switch";

export async function setupAllowed() {
  if (!stagingEnabled(process.env) || process.env.HD_STUDIO_SETUP!=="1") return false;
  const gate=access((await headers()).get("host")??"");
  if (typeof gate!=="object") return false;
  return signedIn(gate,"studio",(await cookies()).get(cookieName(gate,"studio"))?.value);
}
