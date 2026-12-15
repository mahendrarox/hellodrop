"use client";
import { useEffect, useRef, useState } from "react";
import { shouldPlayDropVideo, tryDropPlayback, type DropMediaSource, type PlaybackIntent } from "../lib/drops/drop-media";

export function DropMedia({ media }: { media?: DropMediaSource }) {
  const frame = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);
  const [pageVisible, setPageVisible] = useState(false);
  const [reduced, setReduced] = useState(true);
  const [intent, setIntent] = useState<PlaybackIntent>("auto");
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [failed, setFailed] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);

  useEffect(() => {
    if (!media) return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => { setPageVisible(!document.hidden); setReduced(motion.matches); };
    sync();
    motion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    const io = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting && entry.intersectionRatio >= 0.15), { threshold: [0, 0.15] }
    ) : null;
    if (frame.current) io?.observe(frame.current);
    function measure() {
      if (io || !frame.current) return;
      const r = frame.current.getBoundingClientRect();
      setVisible(r.height > 0 && Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) >= r.height * 0.15);
    }
    if (!io) { measure(); window.addEventListener("scroll", measure, { passive: true }); window.addEventListener("resize", measure); }
    return () => { io?.disconnect(); motion.removeEventListener("change", sync); document.removeEventListener("visibilitychange", sync); window.removeEventListener("scroll", measure); window.removeEventListener("resize", measure); };
  }, [media]);

  useEffect(() => {
    const v = video.current;
    if (!v || failed) return;
    if (shouldPlayDropVideo(visible, pageVisible, reduced, intent)) tryDropPlayback(v);
    else v.pause();
  }, [visible, pageVisible, reduced, intent, failed]);

  function togglePlay() {
    const v = video.current;
    if (!v) return;
    if (!v.paused) { setIntent("pause"); v.pause(); }
    else { setIntent("play"); if (visible && !document.hidden) tryDropPlayback(v); }
  }
  function toggleSound() {
    const v = video.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  }
  return <div ref={frame} className="hd-media-frame" data-testid="drop-media" data-media={media ? failed ? "fallback" : "video" : "missing"}>
    <div className="hd-media-brand" aria-hidden={!!media && (!failed || !posterFailed)}>
      <svg aria-hidden="true" viewBox="0 0 64 64" width="92"><path fill="#F93A25" d="M4 19Q4 10 14 8L48 2Q60 0 60 14V39Q60 49 52 51V63L38 53L16 57Q4 59 4 46Z"/><path fill="white" d="M32 12C28 18 19 27 19 34a13 13 0 0 0 26 0C45 27 36 18 32 12Z"/></svg>
      <span>{failed ? "Food video unavailable" : "Food video coming soon"}</span>
    </div>
    {media && !failed && <>
      <video ref={video} src={media.src} poster={media.poster} muted={muted} loop playsInline preload="metadata"
        aria-label="Restaurant food video" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onError={() => { setFailed(true); setPlaying(false); }} />
      <div className="hd-media-controls">
        <button type="button" onClick={togglePlay} aria-label={playing ? "Pause food video" : "Play food video"}>{playing ? "Pause" : "Play"}</button>
        <button type="button" onClick={toggleSound} aria-label={muted ? "Unmute food video" : "Mute food video"}>{muted ? "Unmute" : "Mute"}</button>
      </div>
    </>}
    {media && failed && !posterFailed && <img src={media.poster} alt="Restaurant-approved food photograph" onError={() => setPosterFailed(true)} />}
  </div>;
}
