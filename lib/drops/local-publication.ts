import {createHash,timingSafeEqual} from "node:crypto";
import type {EnvLike} from "../env/guards";
import {localDraftRequest} from "../simulation/setup-access";
import {simulation} from "../simulation/config";

export function localPublishing(env:EnvLike,host:string){
  const digest=env.HD_LOCAL_FOUNDER_DIGEST;
  return localDraftRequest(env,host,"GET",null)&&simulation(env)==="loopback"&&
    env.HD_LOCAL_PUBLISH==="1"&&!!env.HD_LOCAL_RESTAURANT?.trim()&&
    !!digest&&/^[a-f0-9]{64}$/.test(digest)&&!env.HD_ACCESS_DIGESTS?.split(".").includes(digest);
}
export function isFounder(env:EnvLike,code:unknown){
  return typeof code==="string"&&code.length>=20&&code.length<=100&&
    !!env.HD_LOCAL_FOUNDER_DIGEST&&/^[a-f0-9]{64}$/.test(env.HD_LOCAL_FOUNDER_DIGEST)&&
    timingSafeEqual(createHash("sha256").update(code).digest(),Buffer.from(env.HD_LOCAL_FOUNDER_DIGEST,"hex"));
}
