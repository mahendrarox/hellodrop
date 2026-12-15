import { statSync } from "node:fs";
import { join } from "node:path";
import type { DropMediaSource } from "./drop-media";
/** Only add the exact files in a restaurant-approved media commit. */
export const DROP1_VIDEO = "/approved-video/fuzzys-drop-01.mp4";
export const DROP1_POSTER = "/approved-video/fuzzys-drop-01.jpg";
function nonemptyPublicFile(path: string) {
  try { const f = statSync(join(process.cwd(), "public", path.slice(1))); return f.isFile() && f.size > 0; }
  catch { return false; }
}
export function getDrop1Media(exists: (path: string) => boolean = nonemptyPublicFile): DropMediaSource | undefined {
  return exists(DROP1_VIDEO) && exists(DROP1_POSTER) ? { src: DROP1_VIDEO, poster: DROP1_POSTER } : undefined;
}
