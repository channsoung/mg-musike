import { ArrowSquareOutIcon, PlayIcon, VideoCameraIcon, MusicNoteIcon } from "@phosphor-icons/react";
import { useI18n, useT } from "../i18n";
import { formatTime } from "../lib/format";
import type { Track } from "../lib/types";
import { usePlayer } from "../player/player";
import { useLibrary } from "../stores/library";
import { useTrackTime } from "../stores/listening";
import { useUi } from "../stores/ui";
import { Artwork } from "./Artwork";
import { DescriptionBody } from "./Description";
import { ExplicitBadge } from "./ExplicitBadge";
import { Modal } from "./Modal";

/** "3 h 20 min", "45 min", "<1 min". */
export function useListenTime() {
  const t = useT();
  return (seconds: number) => {
    const m = Math.round(seconds / 60);
    if (m < 1) return t.stats.underMinute;
    return m < 60 ? t.stats.minutes(m) : t.stats.hours(Math.floor(m / 60), m % 60);
  };
}

/** "3 days ago", "yesterday", in the app's language. */
function useAgo() {
  const lang = useI18n((s) => s.lang);
  const format = new Intl.RelativeTimeFormat(lang === "km" ? "km-KH" : "en", { numeric: "auto" });
  return (at: number) => {
    const minutes = Math.round((at - Date.now()) / 60_000);
    if (Math.abs(minutes) < 60) return format.format(minutes, "minute");
    const hours = Math.round(minutes / 60);
    if (Math.abs(hours) < 24) return format.format(hours, "hour");
    const days = Math.round(hours / 24);
    if (Math.abs(days) < 30) return format.format(days, "day");
    const months = Math.round(days / 30);
    return Math.abs(months) < 12 ? format.format(months, "month") : format.format(Math.round(days / 365), "year");
  };
}

/** How many times a song was played (History, synced) and how long it was listened to (this device). */
export function useTrackStats(id: string) {
  const entry = useLibrary((s) => s.history.find((h) => h.id === id));
  const seconds = useTrackTime(id);
  return { plays: entry?.plays ?? 0, playedAt: entry?.playedAt ?? null, seconds };
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[14px] bg-surface-1 px-3 py-2.5 ring-1 ring-line">
      <p className="text-[11px] font-medium text-fg-3">{label}</p>
      <p className="mt-0.5 truncate text-base font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function Body({ track }: { track: Track }) {
  const t = useT();
  const listenTime = useListenTime();
  const ago = useAgo();
  const { plays, playedAt, seconds } = useTrackStats(track.id);
  const playTrack = usePlayer((s) => s.playTrack);
  const close = useUi((s) => s.openDetails);
  const isVideo = track.kind === "video";

  return (
    <div className="-mx-1 flex max-h-[min(70dvh,640px)] flex-col gap-4 overflow-y-auto px-1 pb-1">
      <div className="flex items-center gap-3">
        <Artwork src={track.art} fallback={track.thumb} className={isVideo ? "aspect-video w-28 shrink-0 rounded-[12px]" : "size-20 shrink-0 rounded-[12px]"} />
        <div className="min-w-0">
          <p className="line-clamp-2 text-[17px] leading-snug font-semibold">{track.title}</p>
          <p className="truncate text-sm text-fg-2">{[track.artist, track.album].filter(Boolean).join(" · ")}</p>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-fg-3">
            {isVideo ? <VideoCameraIcon size={13} /> : <MusicNoteIcon size={13} />}
            {isVideo ? t.common.video : t.trackMenu.song}
            {track.explicit && <ExplicitBadge />}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Stat label={t.trackMenu.plays} value={String(plays)} />
        <Stat label={t.trackMenu.listened} value={seconds ? listenTime(seconds) : "0"} />
        <Stat label={t.trackMenu.lastPlayed} value={playedAt ? ago(playedAt) : t.trackMenu.never} />
        <Stat label={t.trackMenu.length} value={track.duration ? formatTime(track.duration) : "–"} />
      </div>
      <p className="-mt-2 text-[11px] text-fg-3">{t.trackMenu.statsNote}</p>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => {
            playTrack(track);
            close(null);
          }}
          className="flex h-10 flex-1 items-center justify-center gap-2 rounded-full bg-accent text-sm font-semibold text-accent-ink active:scale-[0.98]"
        >
          <PlayIcon size={16} weight="fill" /> {t.trackMenu.playNow}
        </button>
        <a
          href={`https://www.youtube.com/watch?v=${track.id}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-10 flex-1 items-center justify-center gap-2 rounded-full bg-surface-1 text-sm font-medium ring-1 ring-line hover:bg-surface-3"
        >
          <ArrowSquareOutIcon size={16} /> YouTube
        </a>
      </div>

      <div className="rounded-[14px] bg-surface-1 p-3 ring-1 ring-line">
        <p className="pb-2 text-sm font-medium">{t.nowPlaying.description}</p>
        <DescriptionBody track={track} />
      </div>
    </div>
  );
}

/** "Details" from a song's menu: its play stats, then its channel, views, chapters and description. */
export function TrackDetails() {
  const t = useT();
  const track = useUi((s) => s.details);
  const close = useUi((s) => s.openDetails);
  return (
    <Modal open={!!track} onClose={() => close(null)} title={t.trackMenu.details}>
      {track && <Body track={track} />}
    </Modal>
  );
}
