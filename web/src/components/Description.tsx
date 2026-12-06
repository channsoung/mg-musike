import { CaretDownIcon } from "@phosphor-icons/react";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useT } from "../i18n";
import { chapterAt, useChapters } from "../lib/chapters";
import { useVideoDetails } from "../lib/details";
import { paths } from "../lib/routes";
import { cn, formatTime } from "../lib/format";
import type { Track } from "../lib/types";
import { usePlayer } from "../player/player";

/** The video's chapters, the current one highlighted; tapping one plays from there. */
function Chapters({ track, isCurrent }: { track: Track; isCurrent: boolean }) {
  const t = useT();
  const chapters = useChapters(track);
  // The chapter playing, not the position: re-renders when the chapter changes, not four times a second.
  const now = usePlayer((s) => (isCurrent && chapters.length ? chapterAt(chapters, s.position) : chapterAt(chapters, -1)));
  const seek = usePlayer((s) => s.seek);
  if (!chapters.length) return null;
  return (
    <div className="flex flex-col gap-0.5 pb-2">
      <p className="pb-1 text-xs font-medium text-fg-3">{t.nowPlaying.chapters}</p>
      {chapters.map((c, i) => (
        <button
          key={c.start}
          type="button"
          disabled={!isCurrent}
          onClick={() => seek(c.start)}
          className={cn(
            "flex items-baseline gap-3 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-surface-3",
            i === now ? "bg-accent-soft text-accent-text" : "text-fg-2",
          )}
        >
          <span className="w-14 shrink-0 font-mono text-xs tabular-nums">{formatTime(c.start)}</span>
          <span className="min-w-0">{c.title}</span>
        </button>
      ))}
    </div>
  );
}

/** "1:02:03" or "12:34" to seconds. */
const toSeconds = (stamp: string) => stamp.split(":").reduce((total, n) => total * 60 + Number(n), 0);

/** Links open in the browser; timestamps ("12:34") play from that point. */
function RichText({ text, onSeek }: { text: string; onSeek: (seconds: number) => void }) {
  const parts: ReactNode[] = [];
  const pattern = /(https?:\/\/[^\s]+)|(?<![\d:])((?:\d{1,2}:)?\d{1,2}:\d{2})(?![\d:])/g;
  let last = 0;
  for (const m of text.matchAll(pattern)) {
    const at = m.index ?? 0;
    if (at > last) parts.push(text.slice(last, at));
    if (m[1]) {
      const url = m[1].replace(/[),.]+$/, "");
      parts.push(
        <a key={at} href={url} target="_blank" rel="noopener noreferrer" className="break-all text-accent-text underline-offset-2 hover:underline">
          {url}
        </a>,
      );
      if (url.length < m[1].length) parts.push(m[1].slice(url.length));
    } else {
      const stamp = m[2];
      parts.push(
        <button key={at} type="button" onClick={() => onSeek(toSeconds(stamp))} className="font-medium text-accent-text hover:underline">
          {stamp}
        </button>,
      );
    }
    last = at + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts.map((p, i) => (typeof p === "string" ? <Fragment key={`t${i}`}>{p}</Fragment> : p))}</>;
}

/** Channel, views, chapters and the description text of a song or video (fetched when shown). */
export function DescriptionBody({ track }: { track: Track }) {
  const t = useT();
  const state = useVideoDetails(track.id);
  const seek = usePlayer((s) => s.seek);
  const isCurrent = usePlayer((s) => s.queue[s.index]?.id === track.id);

  if (state.status === "loading") {
    return (
      <div className="flex flex-col gap-2 py-1" aria-busy="true">
        {[90, 70, 80].map((w, i) => (
          <span key={i} className="skeleton h-3.5 rounded-full" style={{ width: `${w}%` }} />
        ))}
      </div>
    );
  }
  if (state.status === "error") return <p className="text-sm text-fg-2">{t.nowPlaying.descriptionFailed}</p>;
  const { description, channel, channelId, views } = state.details;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-fg-3">
        {channelId ? (
          <Link to={paths.channel(channelId)} className="font-medium text-fg-2 hover:text-fg hover:underline">
            {channel}
          </Link>
        ) : (
          channel
        )}
        {views !== null && ` · ${t.nowPlaying.views(views)}`}
      </p>
      <Chapters track={track} isCurrent={isCurrent} />
      {description ? (
        <p className="text-sm leading-relaxed break-words whitespace-pre-line text-fg-2">
          <RichText text={description} onSeek={(s) => isCurrent && seek(s)} />
        </p>
      ) : (
        <p className="text-sm text-fg-2">{t.nowPlaying.noDescription}</p>
      )}
    </div>
  );
}

/** The video's description, folded away until asked for (and only fetched then). */
export function Description({ track, className }: { track: Track; className?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // A new track starts folded again.
  useEffect(() => setOpen(false), [track.id]);
  return (
    <div className={cn("rounded-[14px] bg-surface-1 ring-1 ring-line", className)}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between gap-2 px-3 py-3 text-left text-sm font-medium"
      >
        {t.nowPlaying.description}
        <CaretDownIcon size={16} className={cn("text-fg-2 transition-transform duration-200", open && "rotate-180")} />
      </button>
      {open && (
        <div className="px-3 pb-3">
          <DescriptionBody track={track} />
        </div>
      )}
    </div>
  );
}

/** The description on its own, for the phone's full-screen player (already asked for, so open). */
export function DescriptionPage({ track }: { track: Track }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-3 px-2 py-4">
      <p className="text-lg font-semibold tracking-tight">{t.nowPlaying.description}</p>
      <DescriptionBody track={track} />
    </div>
  );
}
