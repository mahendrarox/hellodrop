import { resolveEnv, type EnvLike } from "../env/guards";
import { readLaunchSettings } from "../env/launch-settings";
import type { FaceSettings } from "./face";

/** Deliberate staging-only fixture seam; no query can turn on commerce.
 * The production homepage remains unchanged until S-3 replacement approval. */
export function stagingPreviewAllowed(env:EnvLike):boolean {
  try { return resolveEnv(env)==="staging"; } catch { return false; }
}
export function previewSettings(env:EnvLike):FaceSettings {
  const launch=readLaunchSettings(env);
  // P1a is render-only, even if someone misconfigures launch flags.
  return {...launch,livePayments:"off",dropListEnabled:false};
}
