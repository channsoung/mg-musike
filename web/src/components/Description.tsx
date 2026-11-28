import { CaretDownIcon } from "@phosphor-icons/react";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useT } from "../i18n";
import { api } from "../lib/api";
import { paths } from "../lib/routes";
import { cn } from "../lib/format";
import type { Track, VideoDetails } from "../lib/types";
import { usePlayer } from "../player/player";

type State = { status: "loading" } | { status: "ok"; details: VideoDetails } | { status: "error" };

const memo = new Map<string, VideoDetails>();

function useDetails(id: string, enabled: boolean): State {
  const [state, setState] = useState<State>(() => (memo.has(id) ? { status: "ok", details: memo.get(id)! } : { status: "loading" }));
  useEffect(() => {
    if (!enabled) return;
    const hit = memo.get(id);
    if (hit) return setState({ status: "ok", details: hit });
    setState({ status: "loading" });
    const ctrl = new AbortController();
    api
      .details(id, ctrl.signal)
      .then((details) => {
        memo.set(id, details);
        setState({ status: "ok", details });
      })
      .catch((e: Error) => e.name !== "AbortError" && setState({ status: "error" }));
    return () => ctrl.abort();
  }, [id, enabled]);
  return state;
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

function Body({ track }: { track: Track }) {
  const t = useT();
  const state = useDetails(track.id, true);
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
          <Body track={track} />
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
      <Body track={track} />
    </div>
  );
}
