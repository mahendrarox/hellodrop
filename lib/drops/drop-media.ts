export type DropMediaSource = { src: string; poster: string };
export type PlaybackIntent = "auto" | "play" | "pause";
export function shouldPlayDropVideo(visible: boolean, pageVisible: boolean, reducedMotion: boolean, intent: PlaybackIntent) {
  return visible && pageVisible && intent !== "pause" && (!reducedMotion || intent === "play");
}
/** Autoplay rejection is expected on some browsers. Keep explicit play available. */
export function tryDropPlayback(video: Pick<HTMLVideoElement, "play">): void {
  try { void video.play()?.catch(() => {}); } catch { /* user may retry */ }
}
