import {
  ArrowsInIcon,
  ArrowsOutIcon,
  ClockClockwiseIcon,
  ClockCounterClockwiseIcon,
  ListNumbersIcon,
  PauseIcon,
  PlayIcon,
  VideoCameraSlashIcon,
  XIcon,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useT } from "../i18n";
import { deviceExtras, pictureSource } from "../lib/api";
import { useChapters } from "../lib/chapters";
import { cn } from "../lib/format";
import type { Track } from "../lib/types";
import { audioClock, usePlayer } from "../player/player";
import { autoQuality, usePicture } from "../stores/picture";
import { Artwork } from "./Artwork";
import { ChapterList } from "./Chapters";
import { Scrubber } from "./Controls";

/** Full screen: the controls hide after this long without a touch while playing. */
const CONTROLS_FOR = 3500;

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
  // One <video> for the whole time this is shown, made here rather than rendered: full screen moves it to the top of
  // the page (out of the player, whose layout would otherwise hold a "fixed" element inside it) and back, and a
  // rendered element would be thrown away and remade on each move, losing the picture.
  const [videoEl] = useState(() => {
    const el = document.createElement("video");
    el.muted = true;
    el.playsInline = true;
    el.preload = "auto";
    el.className = "size-full object-contain";
    return el;
  });
  const holder = useCallback((node: HTMLDivElement | null) => {
    if (node && videoEl.parentNode !== node) node.prepend(videoEl);
  }, [videoEl]);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const full = usePicture((s) => s.full);
  const setFull = usePicture((s) => s.setFull);

  useEffect(() => {
    const v = videoEl;
    if (!pictureSource) return;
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
  }, [full, setFull]);

  // The phone's own full screen: bars hidden, a landscape video turned sideways. Undone when leaving it, and when the
  // picture goes away (another track, Audio chosen, the player closed).
  useEffect(() => {
    if (!full) return;
    const landscape = !videoEl.videoWidth || videoEl.videoWidth >= videoEl.videoHeight;
    void deviceExtras?.immersive(true, landscape);
    return () => void deviceExtras?.immersive(false, false);
  }, [full]);
  useEffect(() => () => setFull(false), [setFull]);

  // Turning the phone sideways while the video shows goes full screen, as video apps do.
  useEffect(() => {
    const o = screen.orientation;
    if (!o) return;
    const turned = () => {
      if (o.type.startsWith("landscape") && !usePicture.getState().full) setFull(true);
    };
    o.addEventListener("change", turned);
    return () => o.removeEventListener("change", turned);
  }, [setFull]);

  const box = (
    <div
      className={cn(
        "group overflow-hidden bg-black",
        // Full screen it sits at the top of the page: above the player sheet (40), under dialogs (the chapter list,
        // 50) and toasts. Only one position class: with "relative" as well, that one wins and the box has no height.
        full ? "force-dark fixed inset-0 z-[45]" : "relative aspect-video w-full rounded-[16px]",
        className,
      )}
      data-escape-closes={full ? "" : undefined}
    >
      <div ref={holder} className="absolute inset-0" />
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
      {full ? (
        <FullScreenControls track={track} onExit={() => setFull(false)} />
      ) : (
        <button
          type="button"
          onClick={() => setFull(true)}
          aria-label={t.player.fullScreen}
          className="absolute right-2 bottom-2 grid size-10 place-items-center rounded-full bg-black/55 text-white opacity-90 backdrop-blur-sm"
        >
          <ArrowsOutIcon size={18} />
        </button>
      )}
    </div>
  );
  // Full screen: the video covers the whole screen from the top of the page, and an empty frame keeps its place in the
  // player for when it comes back.
  if (full)
    return (
      <>
        <div className={cn("aspect-video w-full rounded-[16px] bg-black", className)} />
        {createPortal(box, document.body)}
      </>
    );
  return box;
}

/**
 * Over the full-screen picture: tap to show or hide. Title and leave at the top; back, play/pause and forward in the
 * middle; the seek bar (with the chapter under it) at the bottom, and the chapter list a tap away.
 */
function FullScreenControls({ track, onExit }: { track: Track; onExit: () => void }) {
  const t = useT();
  const playing = usePlayer((s) => s.status === "playing" || s.status === "loading");
  const toggle = usePlayer((s) => s.toggle);
  const skipBy = usePlayer((s) => s.skipBy);
  const seconds = usePlayer((s) => s.skipSeconds);
  const chapters = useChapters(track);
  const [shown, setShown] = useState(true);
  const [listing, setListing] = useState(false);
  const [touched, setTouched] = useState(0);
  const poke = () => {
    setShown(true);
    setTouched(Date.now());
  };

  // Hidden again after a few seconds without a touch, while playing (paused, they stay).
  useEffect(() => {
    if (!shown || !playing || listing) return;
    const timer = setTimeout(() => setShown(false), CONTROLS_FOR);
    return () => clearTimeout(timer);
  }, [shown, playing, listing, touched]);

  const round = "grid place-items-center rounded-full text-white transition-transform active:scale-90";
  const keep = (e: { stopPropagation: () => void }) => e.stopPropagation();
  return (
    <div className="absolute inset-0" onClick={() => (shown ? setShown(false) : poke())}>
      <div className={cn("absolute inset-0 bg-black/45 transition-opacity duration-200", shown ? "opacity-100" : "pointer-events-none opacity-0")}>
        <div className="absolute inset-x-0 top-0 flex items-center gap-2 px-[max(12px,env(safe-area-inset-left))] pt-[max(10px,env(safe-area-inset-top))]" onClick={keep}>
          <button type="button" onClick={onExit} aria-label={t.player.exitFullScreen} className={cn(round, "size-11")}>
            <XIcon size={22} />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold text-white">{track.title}</p>
            <p className="truncate text-xs text-white/70">{track.artist}</p>
          </div>
          {chapters.length > 0 && (
            <button
              type="button"
              onClick={() => setListing(!listing)}
              aria-label={t.nowPlaying.chapters}
              aria-pressed={listing}
              className={cn(round, "size-11", listing && "bg-white/20")}
            >
              <ListNumbersIcon size={22} />
            </button>
          )}
          <button type="button" onClick={onExit} aria-label={t.player.exitFullScreen} className={cn(round, "size-11")}>
            <ArrowsInIcon size={22} />
          </button>
        </div>

        <div className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 items-center justify-center gap-10" onClick={keep}>
          <button type="button" onClick={() => (skipBy(-1), poke())} aria-label={t.player.back(seconds)} className={cn(round, "size-14")}>
            <ClockCounterClockwiseIcon size={30} />
          </button>
          <button
            type="button"
            onClick={() => (toggle(), poke())}
            aria-label={playing ? t.common.pause : t.common.play}
            className={cn(round, "size-[72px] bg-white/15")}
          >
            {playing ? <PauseIcon size={36} weight="fill" /> : <PlayIcon size={36} weight="fill" />}
          </button>
          <button type="button" onClick={() => (skipBy(1), poke())} aria-label={t.player.ahead(seconds)} className={cn(round, "size-14")}>
            <ClockClockwiseIcon size={30} />
          </button>
        </div>

        <div
          className="absolute inset-x-0 bottom-0 px-[max(16px,env(safe-area-inset-left))] pb-[max(12px,env(safe-area-inset-bottom))]"
          onClick={keep}
          onPointerDown={poke}
        >
          <Scrubber touch />
        </div>
      </div>

      {listing && (
        <div
          className="absolute inset-y-0 right-0 flex w-[min(380px,85%)] flex-col bg-black/85 pt-[max(12px,env(safe-area-inset-top))] pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur-md"
          onClick={keep}
        >
          <div className="flex items-center justify-between px-4 pb-2">
            <p className="text-sm font-semibold text-white">{t.nowPlaying.chapters}</p>
            <button type="button" onClick={() => setListing(false)} aria-label={t.common.close} className={cn(round, "size-9")}>
              <XIcon size={18} />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2">
            <ChapterList
              chapters={chapters}
              dark
              onPicked={() => {
                setListing(false);
                poke();
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
