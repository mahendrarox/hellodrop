import { cookies, headers } from "next/headers";
import type { EnvLike } from "../env/guards";
import { access, cookieName, signedIn } from "./access";
import { stagingEnabled } from "../env/staging-switch";

export function canSetUp(env:EnvLike,host:string,readCookie:(name:string)=>string|undefined) {
  if (!stagingEnabled(env) || env.HD_STUDIO_SETUP!=="1") return false;
  const gate=access(host,env);
  if (typeof gate!=="object") return false;
  return signedIn(gate,"studio",readCookie(cookieName(gate,"studio")));
}

export async function setupAllowed() {
  const jar=await cookies();
  if(process.env.LIVE_PAYMENTS!=="off" || process.env.HD_LOOPBACK_TEST!=="1" || process.env.VERCEL || process.env.VERCEL_ENV || process.env.VERCEL_URL || process.env.VERCEL_PROJECT_ID) return false;
  return canSetUp(process.env,(await headers()).get("host")??"",name=>jar.get(name)?.value);
}
