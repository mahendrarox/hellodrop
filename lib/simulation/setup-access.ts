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
  return canSetUp(process.env,(await headers()).get("host")??"",name=>jar.get(name)?.value);
}
