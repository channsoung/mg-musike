import { MicrophoneStageIcon, QuotesIcon, RadioIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import { api } from "../lib/api";
import { cn } from "../lib/format";
import type { Lyrics, Track } from "../lib/types";
import { usePlayer } from "../player/player";
import { useLook } from "../stores/look";
import { LyricCardDialog } from "./LyricCard";

/** Line sizes for Settings → Lyrics text size: [panel, full screen]. */
const SIZES = { s: ["text-[15px]", "text-[20px]"], m: ["text-[18px]", "text-[24px]"], l: ["text-[22px]", "text-[30px]"] } as const;

/** A line is shown as current this long before its time: the eye needs a moment to get there. */
const LEAD = 0.25;
/** After the listener scrolls the lyrics by hand, they stop following the song for this long. */
const HANDS_OFF = 4000;

type State = { status: "loading" } | { status: "ok"; lyrics: Lyrics | null } | { status: "error" };

// Lyrics already fetched in this session, so reopening the view or the panel is instant.
const memo = new Map<string, Lyrics | null>();

function useLyrics(track: Track): State {
  const [state, setState] = useState<State>(() =>
    memo.has(track.id) || track.station ? { status: "ok", lyrics: memo.get(track.id) ?? null } : { status: "loading" },
  );
  useEffect(() => {
    // Live radio has no lyrics to look up.
    if (track.station) return setState({ status: "ok", lyrics: null });
    if (memo.has(track.id)) return setState({ status: "ok", lyrics: memo.get(track.id) ?? null });
    setState({ status: "loading" });
    const ctrl = new AbortController();
    api
      .lyrics(track, ctrl.signal)
      .then((lyrics) => {
        memo.set(track.id, lyrics);
        setState({ status: "ok", lyrics });
      })
      .catch((e: Error) => e.name !== "AbortError" && setState({ status: "error" }));
    return () => ctrl.abort();
  }, [track.id]);
  return state;
}

/** Index of the line being sung at `position`, or -1 before the first one. */
function currentLine(lines: { time: number }[], position: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= position + LEAD) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/**
 * The playing track's lyrics. Synced lyrics follow the song: the current line is highlighted and kept in the middle
 * of the nearest `.scroll-area`, and tapping a line plays from there. Plain lyrics are shown as text.
 */
export function LyricsView({ track, large = false }: { track: Track; large?: boolean }) {
  const t = useT();
  const state = useLyrics(track);
  const position = usePlayer((s) => s.position);
  const seek = usePlayer((s) => s.seek);
  const list = useRef<HTMLOListElement>(null);
  const handsOffUntil = useRef(0);
  const [carding, setCarding] = useState(false);
  const size = useLook((s) => s.lyricSize);
  const center = useLook((s) => s.lyricAlign === "center");
  const glow = useLook((s) => s.lyricGlow);
  const blur = useLook((s) => s.lyricBlur);
  const sizeClass = SIZES[size][large ? 1 : 0];

  const lyrics = state.status === "ok" ? state.lyrics : null;
  const lines = lyrics?.synced ?? null;
  const active = lines ? currentLine(lines, position) : -1;

  // Scrolling by hand (finger, wheel, keys) pauses following for a few seconds.
  useEffect(() => {
    const scroller = list.current?.closest(".scroll-area");
    if (!scroller) return;
    const pause = () => {
      handsOffUntil.current = Date.now() + HANDS_OFF;
    };
    scroller.addEventListener("touchmove", pause, { passive: true });
    scroller.addEventListener("wheel", pause, { passive: true });
    return () => {
      scroller.removeEventListener("touchmove", pause);
      scroller.removeEventListener("wheel", pause);
    };
  }, [lines]);

  // Keep the current line in the middle.
  useEffect(() => {
    const ol = list.current;
    const scroller = ol?.closest<HTMLElement>(".scroll-area");
    if (!ol || !scroller || Date.now() < handsOffUntil.current) return;
    const li = ol.children[Math.max(0, active)] as HTMLElement | undefined;
    if (!li) return;
    const top = li.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    scroller.scrollTo({ top: top - scroller.clientHeight / 2 + li.clientHeight / 2, behavior: "smooth" });
  }, [active, lines]);

  if (state.status === "loading") {
    return (
      <div className="flex flex-col gap-4 px-2 py-6" aria-busy="true">
        {[72, 56, 84, 64, 48, 78].map((w, i) => (
          <span key={i} className={cn("skeleton rounded-full", large ? "h-6" : "h-4")} style={{ width: `${w}%` }} />
        ))}
      </div>
    );
  }

  if (track.station) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
        <span className="grid size-14 place-items-center rounded-[16px] bg-surface-3 text-fg-2">
          <RadioIcon size={26} />
        </span>
        <p className="font-semibold">{t.stations.noLyrics}</p>
      </div>
    );
  }

  if (state.status === "error" || !lyrics) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
        <span className="grid size-14 place-items-center rounded-[16px] bg-surface-3 text-fg-2">
          {state.status === "error" ? <WarningCircleIcon size={26} /> : <MicrophoneStageIcon size={26} />}
        </span>
        <p className="font-semibold">{state.status === "error" ? t.nowPlaying.lyricsFailed : t.nowPlaying.noLyrics}</p>
        {state.status !== "error" && <p className="max-w-[34ch] text-sm text-fg-2">{t.nowPlaying.noLyricsBody}</p>}
      </div>
    );
  }

  const cardLines = lines ? lines.map((l) => l.text) : (lyrics.plain ?? "").split(/\r?\n/);
  const credit = (
    <div className="flex items-center justify-between gap-3 px-2 pt-6 pb-2">
      <p className="text-xs text-fg-3">{t.nowPlaying.lyricsFrom(lyrics.source)}</p>
      <button
        type="button"
        onClick={() => setCarding(true)}
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-surface-3 px-3 text-xs font-medium text-fg-2 hover:text-fg"
      >
        <QuotesIcon size={14} weight="fill" /> {t.lyricCard.open}
      </button>
      <LyricCardDialog open={carding} onClose={() => setCarding(false)} track={track} lines={cardLines} start={active} />
    </div>
  );

  if (!lines) {
    return (
      <div className="px-2 py-4">
        <p className="pb-4 text-xs text-fg-3">{t.nowPlaying.notSynced}</p>
        <p className={cn("leading-relaxed whitespace-pre-line text-fg", sizeClass, large && "font-semibold", center && "text-center")}>
          {lyrics.plain}
        </p>
        {credit}
      </div>
    );
  }

  return (
    <div className={cn(large ? "py-[30dvh]" : "py-[20vh]")}>
      <ol ref={list} className="flex flex-col gap-1">
        {lines.map((line, i) => (
          <li key={i}>
            <button
              type="button"
              onClick={() => {
                handsOffUntil.current = 0;
                seek(line.time);
              }}
              aria-label={t.nowPlaying.seekToLine(line.text || "♪")}
              aria-current={i === active ? "true" : undefined}
              className={cn(
                "w-full rounded-[12px] px-2 py-1.5 font-semibold leading-snug tracking-tight transition-[color,opacity,transform,filter] duration-300 hover:bg-surface-3/60",
                center ? "origin-center text-center" : "origin-left text-left",
                sizeClass,
                i === active ? "scale-[1.02] text-fg" : i < active ? "text-fg-3" : "text-fg-2 opacity-80",
              )}
              style={{
                textShadow: glow && i === active ? "0 0 18px color-mix(in srgb, var(--accent) 70%, transparent)" : undefined,
                filter: blur && active >= 0 && i !== active ? `blur(${Math.min(3, Math.abs(i - active)) * 0.7}px)` : undefined,
              }}
            >
              {line.text || "♪"}
            </button>
          </li>
        ))}
      </ol>
      {credit}
    </div>
  );
}
