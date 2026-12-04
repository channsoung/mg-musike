import { ArrowsInIcon, ArrowsOutIcon, VideoCameraSlashIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import { pictureSource } from "../lib/api";
import { cn } from "../lib/format";
import type { Track } from "../lib/types";
import { audioClock } from "../player/player";
import { autoQuality, usePicture } from "../stores/picture";
import { Artwork } from "./Artwork";

/** Further apart than this, the picture jumps to where the sound is. */
const JUMP = 0.5;
/** Closer than JUMP but further than this, it speeds up or slows down a little until it catches up. */
const NUDGE = 0.12;

/**
 * "Show video" in the Android app. YouTube only gives this app picture and sound separately, so the sound keeps playing
 * exactly as it does without video, and this lays the muted picture over it, following the sound's clock: play, pause,
 * seek and speed are mirrored, small drift is corrected by nudging the speed, large drift by a jump. The picture is
 * only fetched while it's on screen (and paused when the app is in the background), to spare data.
 */
export function SyncedVideo({ track, className }: { track: Track; className?: string }) {
  const t = useT();
  const chosen = usePicture((s) => s.quality);
  const setPlaying = usePicture((s) => s.setPlaying);
  const height = chosen === "auto" ? autoQuality() : chosen;
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [full, setFull] = useState(false);

  useEffect(() => {
    const v = video.current;
    if (!v || !pictureSource) return;
    let alive = true;
    v.muted = true;
    setState("loading");
    setPlaying(null, []);

    const sync = () => {
      if (!alive || !v.currentSrc || v.readyState < 1) return;
      if (document.hidden || audioClock.paused) {
        if (!v.paused) v.pause();
        if (Math.abs(v.currentTime - audioClock.currentTime) > NUDGE) v.currentTime = audioClock.currentTime;
        return;
      }
      const drift = v.currentTime - audioClock.currentTime;
      const base = audioClock.playbackRate || 1;
      if (Math.abs(drift) > JUMP) {
        v.currentTime = audioClock.currentTime + 0.1;
        v.playbackRate = base;
      } else {
        v.playbackRate = Math.abs(drift) > NUDGE ? base * (drift > 0 ? 0.92 : 1.08) : base;
      }
      if (v.paused && !v.ended) void v.play().catch(() => {});
    };

    pictureSource(track.id, height).then(
      (picture) => {
        if (!alive) return;
        setPlaying(picture.quality, picture.qualities);
        // Changing quality mid-video carries on from the same moment.
        v.src = picture.url;
        v.currentTime = audioClock.currentTime;
      },
      () => alive && setState("error"),
    );

    const shown = () => alive && setState("ok");
    const failed = () => alive && setState("error");
    v.addEventListener("loadeddata", shown);
    v.addEventListener("error", failed);
    v.addEventListener("loadedmetadata", sync);
    const clockEvents = ["play", "pause", "seeked", "ratechange", "playing"] as const;
    for (const e of clockEvents) audioClock.addEventListener(e, sync);
    document.addEventListener("visibilitychange", sync);
    const timer = setInterval(sync, 750);

    return () => {
      alive = false;
      clearInterval(timer);
      v.removeEventListener("loadeddata", shown);
      v.removeEventListener("error", failed);
      v.removeEventListener("loadedmetadata", sync);
      for (const e of clockEvents) audioClock.removeEventListener(e, sync);
      document.removeEventListener("visibilitychange", sync);
      v.pause();
      v.removeAttribute("src");
      v.load();
    };
  }, [track.id, height, setPlaying]);

  // Back (or Escape) leaves full screen first.
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  return (
    <div
      className={cn(
        "group relative overflow-hidden bg-black",
        full ? "fixed inset-0 z-[60] grid place-items-center" : "aspect-video w-full rounded-[16px]",
        className,
      )}
    >
      <video ref={video} muted playsInline preload="auto" className="size-full object-contain" />
      {state !== "ok" && (
        <div className="absolute inset-0">
          <Artwork src={track.art} fallback={track.thumb} className="size-full opacity-60" iconSize={40} />
          <span className="absolute inset-0 grid place-items-center">
            {state === "loading" ? (
              <span className="size-9 animate-spin rounded-full border-[3px] border-white/30 border-t-white" aria-label={t.common.loading} />
            ) : (
              <span className="flex items-center gap-2 rounded-full bg-black/70 px-3 py-2 text-[13px] font-medium text-white">
                <VideoCameraSlashIcon size={16} /> {t.player.pictureFailed}
              </span>
            )}
          </span>
        </div>
      )}
      <button
        type="button"
        onClick={() => setFull(!full)}
        aria-label={full ? t.player.exitFullScreen : t.player.fullScreen}
        className={cn(
          "absolute grid size-10 place-items-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-opacity",
          full ? "top-[calc(12px+env(safe-area-inset-top))] right-3" : "right-2 bottom-2 opacity-80",
        )}
      >
        {full ? <ArrowsInIcon size={18} /> : <ArrowsOutIcon size={18} />}
      </button>
    </div>
  );
}
