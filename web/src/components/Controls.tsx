import {
  ArrowsOutIcon,
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  HeartIcon,
  MusicNotesIcon,
  PauseIcon,
  PlayIcon,
  RepeatIcon,
  RepeatOnceIcon,
  ShuffleIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SpeakerHighIcon,
  SpeakerLowIcon,
  SpeakerXIcon,
  VideoCameraIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useT } from "../i18n";
import { capabilities, nativeVideo, pictureSource } from "../lib/api";
import { ChapterButton } from "./Chapters";
import { chapterAt, useChapters } from "../lib/chapters";
import { usePicture } from "../stores/picture";
import { VideoQualityButton } from "./VideoQuality";
import { cn, formatTime } from "../lib/format";
import type { Track } from "../lib/types";
import { selectCurrent, usePlayer } from "../player/player";
import { useStations } from "../stores/stations";
import { useLook, buzz } from "../stores/look";
import { useLibrary } from "../stores/library";
import { IconButton, PlayDisc } from "./IconButton";
import { Slider } from "./Slider";

export function PlayPauseIcon({ size = 22 }: { size?: number }) {
  const status = usePlayer((s) => s.status);
  if (status === "loading") {
    return <span className="block size-[18px] animate-spin rounded-full border-2 border-current border-t-transparent" />;
  }
  return status === "playing" ? <PauseIcon size={size} weight="fill" /> : <PlayIcon size={size} weight="fill" />;
}

/** ⟲ 10 / ⟳ 10: jumps back or ahead by the length chosen in Settings. */
export function SkipButton({ direction, size = "md" }: { direction: 1 | -1; size?: "sm" | "md" | "lg" }) {
  const t = useT();
  const seconds = usePlayer((s) => s.skipSeconds);
  const hasTrack = usePlayer((s) => s.queue.length > 0);
  const skipBy = usePlayer((s) => s.skipBy);
  const Arrow = direction < 0 ? ArrowCounterClockwiseIcon : ArrowClockwiseIcon;
  const icon = size === "sm" ? 22 : size === "md" ? 30 : 32;
  return (
    <IconButton
      label={direction < 0 ? t.player.back(seconds) : t.player.ahead(seconds)}
      size={size}
      onClick={() => (buzz(), skipBy(direction))}
      disabled={!hasTrack}
      className="text-fg"
    >
      <Arrow size={icon} weight="regular" />
      <span aria-hidden className="absolute inset-0 grid place-items-center pt-[1px] font-mono text-[9px] font-bold tabular-nums">
        {seconds}
      </span>
    </IconButton>
  );
}

export function Transport({ big = false }: { big?: boolean }) {
  const t = useT();
  const p = usePlayer(
    useShallow((s) => ({
      hasQueue: s.queue.length > 0,
      status: s.status,
      shuffle: s.shuffle,
      repeat: s.repeat,
      toggle: s.toggle,
      prev: s.prev,
      next: s.next,
      toggleShuffle: s.toggleShuffle,
      cycleRepeat: s.cycleRepeat,
    })),
  );
  const hasTrack = p.hasQueue;
  const RepeatGlyph = p.repeat === "one" ? RepeatOnceIcon : RepeatIcon;
  const repeatLabel = { off: t.player.repeatOff, all: t.player.repeatAll, one: t.player.repeatOne }[p.repeat];
  const iconSize = big ? 26 : 19;

  return (
    <div className={cn("flex items-center", big ? "justify-between" : "gap-2")}>
      <IconButton
        label={p.shuffle ? t.player.shuffleOn : t.player.shuffleOff}
        active={p.shuffle}
        size="sm"
        onClick={() => (buzz(), p.toggleShuffle())}
        disabled={!hasTrack}
      >
        <ShuffleIcon size={big ? 20 : 17} />
        {p.shuffle && <span className="absolute bottom-0.5 size-1 rounded-full bg-accent-text" />}
      </IconButton>
      <SkipButton direction={-1} size={big ? "md" : "sm"} />
      <IconButton label={t.player.previous} size={big ? "lg" : "md"} onClick={() => (buzz(), p.prev())} disabled={!hasTrack} className="text-fg">
        <SkipBackIcon size={iconSize} weight="fill" />
      </IconButton>
      <PlayDisc
        label={p.status === "playing" ? t.common.pause : t.common.play}
        px={big ? 68 : 40}
        onClick={() => (buzz(), p.toggle())}
        disabled={!hasTrack}
      >
        <PlayPauseIcon size={big ? 30 : 20} />
      </PlayDisc>
      <IconButton label={t.player.next} size={big ? "lg" : "md"} onClick={() => (buzz(), p.next())} disabled={!hasTrack} className="text-fg">
        <SkipForwardIcon size={iconSize} weight="fill" />
      </IconButton>
      <SkipButton direction={1} size={big ? "md" : "sm"} />
      <IconButton
        label={repeatLabel}
        active={p.repeat !== "off"}
        size="sm"
        onClick={() => (buzz(), p.cycleRepeat())}
        disabled={!hasTrack}
      >
        <RepeatGlyph size={big ? 20 : 17} />
        {p.repeat !== "off" && <span className="absolute bottom-0.5 size-1 rounded-full bg-accent-text" />}
      </IconButton>
    </div>
  );
}

export function Scrubber({ touch = false, className }: { touch?: boolean; className?: string }) {
  const t = useT();
  const position = usePlayer((s) => s.position);
  const duration = usePlayer((s) => s.duration);
  const buffered = usePlayer((s) => s.buffered);
  const seek = usePlayer((s) => s.seek);
  const [scrub, setScrub] = useState<number | null>(null);
  const shown = scrub ?? position;
  const current = usePlayer(selectCurrent);
  const chapters = useChapters(current);
  const wavyOn = useLook((s) => s.wavy);
  const wavy = usePlayer((s) => s.status === "playing") && wavyOn;
  const chapter = chapters.length ? chapters[chapterAt(chapters, shown)] : undefined;

  const time = <span className="w-10 shrink-0 font-mono text-[11px] text-fg-3 tabular-nums">{formatTime(shown)}</span>;
  const total = <span className="w-10 shrink-0 text-right font-mono text-[11px] text-fg-3 tabular-nums">{formatTime(duration)}</span>;
  // Where each chapter begins: small gaps in the bar, like YouTube's.
  const marks =
    chapters.length > 0 && duration > 0 ? (
      <span aria-hidden className="pointer-events-none absolute inset-0">
        {chapters.slice(1).map((c) => (
          <span
            key={c.start}
            className="absolute top-1/2 h-2 w-[3px] -translate-x-1/2 -translate-y-1/2 bg-bg"
            style={{ left: `${(c.start / duration) * 100}%` }}
          />
        ))}
      </span>
    ) : null;

  // Live radio has no length to show or seek in.
  if (current?.station) {
    return (
      <div className={cn("flex items-center gap-2", touch && "py-1", className)}>
        <span className="flex items-center gap-1.5 rounded-full bg-danger/15 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-danger uppercase">
          <span className="size-1.5 animate-pulse rounded-full bg-danger" /> {t.stations.live}
        </span>
        <span className="h-1 flex-1 rounded-full bg-surface-4" />
        <span className="w-10 shrink-0 text-right font-mono text-[11px] text-fg-3 tabular-nums">{formatTime(position)}</span>
      </div>
    );
  }

  if (touch) {
    return (
      <div className={className}>
        <div className="relative">
          <Slider label={t.player.progress} value={position} max={duration} buffered={buffered} onChange={seek} onScrub={setScrub} showThumb step={5} valueText={formatTime} wavy={wavy} />
          {marks}
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          {time}
          {/* While dragging: the chapter under the finger. Otherwise the one playing, tap for the list. */}
          {scrub !== null && chapter ? (
            <span className="min-w-0 truncate px-2 text-center text-[12px] font-medium text-fg">{chapter.title}</span>
          ) : (
            <ChapterButton />
          )}
          {total}
        </div>
      </div>
    );
  }
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <span className="text-right">{time}</span>
      <div className="relative flex-1" title={chapter ? t.nowPlaying.chapterNow(chapter.title) : undefined}>
        <Slider label={t.player.progress} value={position} max={duration} buffered={buffered} onChange={seek} onScrub={setScrub} step={5} valueText={formatTime} className="w-full" wavy={wavy} />
        {marks}
      </div>
      {total}
      <ChapterButton compact className="-ml-1" />
    </div>
  );
}

export function Volume({ className }: { className?: string }) {
  const t = useT();
  const volume = usePlayer((s) => s.volume);
  const muted = usePlayer((s) => s.muted);
  const setVolume = usePlayer((s) => s.setVolume);
  const toggleMute = usePlayer((s) => s.toggleMute);
  const level = muted ? 0 : volume;
  const Glyph = level === 0 ? SpeakerXIcon : level < 0.5 ? SpeakerLowIcon : SpeakerHighIcon;
  return (
    <div className={cn("flex items-center gap-1", className)}>
      <IconButton label={muted ? t.player.unmute : t.player.mute} size="sm" onClick={toggleMute}>
        <Glyph size={18} />
      </IconButton>
      <Slider label={t.player.volume} value={level} max={1} step={0.05} live onChange={setVolume} valueText={(v) => `${Math.round(v * 100)}%`} className="w-24" />
    </div>
  );
}

export function FavoriteButton({ track, size = "md" }: { track: Track | null; size?: "sm" | "md" | "lg" }) {
  // A radio station is starred among your stations, not added to Favorites (which holds YouTube tracks).
  const favoriteSong = useLibrary((s) => !!track && s.favorites.some((t) => t.id === track.id));
  const favoriteStation = useStations((s) => !!track?.station && s.favorites.some((f) => f.id === track.id));
  const isFavorite = track?.station ? favoriteStation : favoriteSong;
  const toggleSong = useLibrary((s) => s.toggleFavorite);
  const toggleStation = useStations((s) => s.toggleFavorite);
  const toggle = (t: Track) => (t.station ? toggleStation(t.station) : void toggleSong(t));
  const t = useT();
  return (
    <IconButton
      label={isFavorite ? t.common.removeFromFavorites : t.common.addToFavorites}
      active={isFavorite}
      size={size}
      disabled={!track}
      onClick={() => track && (buzz(), toggle(track))}
    >
      <HeartIcon size={size === "lg" ? 24 : 19} weight={isFavorite ? "fill" : "regular"} />
    </IconButton>
  );
}

/** Audio / Video segmented switch. For songs, Video plays the song's music video when YouTube has one. */
export function ModeSwitch({ className }: { className?: string }) {
  const t = useT();
  const preferVideo = usePlayer((s) => s.preferVideo);
  const setPreferVideo = usePlayer((s) => s.setPreferVideo);
  const quality = usePlayer((s) => s.quality);
  const setQuality = usePlayer((s) => s.setQuality);
  const showingVideo = usePlayer((s) => s.mediaKind === "video");
  const picture = usePicture();

  const seg = (on: boolean) =>
    cn(
      "flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors duration-200",
      on ? "bg-surface-4 text-fg shadow-[inset_0_1px_0_var(--highlight)]" : "text-fg-2 hover:text-fg",
    );

  // The phone apps ("Show video"): on Android, Video lays the picture over the sound, with its own quality; on the
  // iPhone it offers the video full screen in Apple's player, which picks the quality itself.
  if (!capabilities.video) {
    if (!pictureSource && !nativeVideo) return null;
    return (
      <div className={cn("flex items-center gap-2", className)}>
        <div role="radiogroup" aria-label={t.player.mode} className="flex rounded-full bg-surface-1 p-1 ring-1 ring-line">
          <button type="button" role="radio" aria-checked={!picture.show} className={seg(!picture.show)} onClick={() => picture.setShow(false)}>
            <MusicNotesIcon size={15} /> {t.player.audio}
          </button>
          <button type="button" role="radio" aria-checked={picture.show} className={seg(picture.show)} onClick={() => picture.setShow(true)}>
            <VideoCameraIcon size={15} /> {t.player.video}
          </button>
        </div>
        {picture.show && pictureSource && <VideoQualityButton />}
        {picture.show && pictureSource && <FullScreenButton />}
      </div>
    );
  }

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div role="radiogroup" aria-label={t.player.mode} className="flex rounded-full bg-surface-1 p-1 ring-1 ring-line">
        <button type="button" role="radio" aria-checked={!preferVideo} className={seg(!preferVideo)} onClick={() => setPreferVideo(false)}>
          <MusicNotesIcon size={15} /> {t.player.audio}
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={preferVideo}
          className={seg(preferVideo)}
          onClick={() => setPreferVideo(true)}
          title={t.player.watchClip}
        >
          <VideoCameraIcon size={15} /> {t.player.video}
        </button>
      </div>
      {showingVideo && (
        <button
          type="button"
          onClick={() => setQuality(quality === "sd" ? "hd" : "sd")}
          title={quality === "sd" ? t.player.toHd : t.player.toSd}
          className={cn(
            "h-9 rounded-full px-3 font-mono text-[12px] font-semibold ring-1 transition-colors",
            quality === "hd" ? "bg-accent-soft text-accent-text ring-accent/40" : "text-fg-2 ring-line hover:text-fg",
          )}
        >
          {quality === "hd" ? "HD" : "SD"}
        </button>
      )}
    </div>
  );
}

/** Android, Video on: the picture over the whole screen (also by turning the phone sideways). YouTube videos only. */
function FullScreenButton() {
  const t = useT();
  const video = usePlayer((s) => selectCurrent(s)?.kind === "video");
  const setFull = usePicture((s) => s.setFull);
  if (!video) return null;
  return (
    <button
      type="button"
      onClick={() => setFull(true)}
      aria-label={t.player.fullScreen}
      title={t.player.fullScreen}
      className="grid size-9 place-items-center rounded-full bg-surface-1 text-fg-2 ring-1 ring-line transition-colors hover:text-fg"
    >
      <ArrowsOutIcon size={17} />
    </button>
  );
}
