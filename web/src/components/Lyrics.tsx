import {
  ArrowCounterClockwiseIcon,
  ArrowsInLineVerticalIcon,
  CrosshairSimpleIcon,
  CaretLeftIcon,
  CaretRightIcon,
  MicrophoneStageIcon,
  QuotesIcon,
  RadioIcon,
  TextAaIcon,
  TimerIcon,
  TranslateIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react";
import { useShallow } from "zustand/react/shallow";
import { Modal } from "./Modal";
import { toast } from "../stores/ui";
import { LYRICS_SOURCES, lyricsAsk, useLyricSources } from "../stores/lyricSources";
import type { LyricsSource } from "../lib/types";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { getLang, useT } from "../i18n";
import { api } from "../lib/api";
import { cn } from "../lib/format";
import type { LyricLine, LyricWord, Lyrics, Track } from "../lib/types";
import { selectCurrent, speedKind, usePlayer } from "../player/player";
import { useLook } from "../stores/look";
import { OFFSET_STEP, useLyricOffsets } from "../stores/lyricOffsets";
import { LyricCardDialog } from "./LyricCard";

/** Line sizes for Settings → Lyrics text size: [panel, full screen]. */
const SIZES = { s: ["text-[15px]", "text-[20px]"], m: ["text-[18px]", "text-[24px]"], l: ["text-[22px]", "text-[30px]"] } as const;

/** A line is shown as current this long before its time: the eye needs a moment to get there. */
const LEAD = 0.25;
/** After the listener scrolls the lyrics by hand, they stop following the song for this long. */
const HANDS_OFF = 6000;
/** Silence longer than this between lines (seconds) shows as an instrumental break. */
const BREAK = 6;

type State = { status: "loading" } | { status: "ok"; lyrics: Lyrics | null } | { status: "error" };

// Lyrics already fetched in this session, so reopening the view or the panel is instant.
const memo = new Map<string, Lyrics | null>();

/** Seconds a line takes per character, roughly, when the lyrics only say when it starts. */
const PER_CHAR = 0.13;
/** How long text takes to sing, in letters: a Chinese, Japanese or Korean character is a syllable, about three. */
const sung = (text: string) => text.length + (text.match(/[぀-ヿ㐀-鿿가-힯]/g)?.length ?? 0) * 2;

/**
 * Word timing for lyrics that only time their lines, so they light up word by word too (as other players do): each
 * line's words share its time in proportion to their length, from its start until it's sung out (about PER_CHAR a
 * character, at most until the next line). An estimate, so the credit still says "line by line"; words the lyrics
 * time themselves are never touched.
 */
export function withWords(lyrics: Lyrics | null): Lyrics | null {
  if (!lyrics?.synced || lyrics.timing === "word") return lyrics;
  const lines = lyrics.synced;
  const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "word" }) : null;
  const split = (text: string): string[] => {
    if (!segmenter) return text.split(/(?<=\s)/);
    const parts: string[] = [];
    // Spaces and punctuation stay with the word before them, so the words join back into the line.
    for (const s of segmenter.segment(text)) {
      if (s.isWordLike || !parts.length) parts.push(s.segment);
      else parts[parts.length - 1] += s.segment;
    }
    return parts;
  };
  return {
    ...lyrics,
    synced: lines.map((line, i) => {
      if (line.words?.length || !line.text.trim()) return line;
      const next = lines.slice(i + 1).find((l) => l.text.trim());
      const room = (next ? next.time : line.time + 8) - line.time;
      const length = Math.max(0.6, Math.min(room - 0.1, line.end !== undefined ? line.end - line.time : Math.max(1.2, sung(line.text) * PER_CHAR)));
      const parts = split(line.text);
      const weights = parts.map((p) => sung(p.trim()) + 1);
      const total = weights.reduce((a, b) => a + b, 0);
      let at = line.time;
      const words: LyricWord[] = parts.map((text, k) => {
        const time = at;
        at += (weights[k]! / total) * length;
        return { time, end: at, text };
      });
      return { ...line, words };
    }),
  };
}

export function useLyrics(track: Track): State {
  // Your source order, or the source picked for this song (stores/lyricSources.ts), is part of what was asked.
  const ask = useLyricSources(useShallow((s) => JSON.stringify(lyricsAsk(track.id, s))));
  const key = `${track.id}|${ask}`;
  const [state, setState] = useState<State>(() =>
    memo.has(key) || track.station ? { status: "ok", lyrics: memo.get(key) ?? null } : { status: "loading" },
  );
  useEffect(() => {
    // Live radio has no lyrics to look up.
    if (track.station) return setState({ status: "ok", lyrics: null });
    if (memo.has(key)) return setState({ status: "ok", lyrics: memo.get(key) ?? null });
    setState({ status: "loading" });
    const ctrl = new AbortController();
    api
      .lyrics(track, ctrl.signal, JSON.parse(ask) as ReturnType<typeof lyricsAsk>)
      .then((found) => {
        const lyrics = withWords(found);
        memo.set(key, lyrics);
        setState({ status: "ok", lyrics });
      })
      .catch((e: Error) => e.name !== "AbortError" && setState({ status: "error" }));
    return () => ctrl.abort();
  }, [key]);
  return state;
}

/** Pick where one song's lyrics come from: each source is asked when tapped; "Automatic" goes back to your order. */
function SourcePicker({ track, current, open, onClose }: { track: Track; current: LyricsSource | null; open: boolean; onClose: () => void }) {
  const t = useT();
  const picked = useLyricSources((s) => s.picks[track.id] ?? null);
  const pick = useLyricSources((s) => s.pick);
  const [trying, setTrying] = useState<LyricsSource | null>(null);
  const [missing, setMissing] = useState<LyricsSource[]>([]);
  useEffect(() => setMissing([]), [track.id]);

  const choose = async (source: LyricsSource) => {
    setTrying(source);
    try {
      const found = await api.lyrics(track, undefined, { only: source });
      if (!found) {
        setMissing((m) => [...m, source]);
        return;
      }
      memo.set(`${track.id}|${JSON.stringify({ only: source })}`, withWords(found));
      pick(track.id, source);
      onClose();
    } catch {
      setMissing((m) => [...m, source]);
    } finally {
      setTrying(null);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={t.lyricSources.pickTitle}>
      <div className="flex flex-col">
        <button
          type="button"
          onClick={() => {
            pick(track.id, null);
            onClose();
          }}
          className={cn("flex items-center justify-between rounded-xl px-3 py-3 text-left text-[15px] hover:bg-surface-3", !picked && "font-semibold text-accent-text")}
        >
          {t.lyricSources.automatic}
          {!picked && current && <span className="text-xs text-fg-3">{current}</span>}
        </button>
        {LYRICS_SOURCES.map((source) => (
          <button
            key={source}
            type="button"
            disabled={trying !== null}
            onClick={() => void choose(source)}
            className={cn("flex items-center justify-between rounded-xl px-3 py-3 text-left text-[15px] hover:bg-surface-3 disabled:opacity-60", picked === source && "font-semibold text-accent-text")}
          >
            {source}
            <span className="text-xs text-fg-3">
              {trying === source ? t.lyricSources.trying : missing.includes(source) ? t.lyricSources.none : ""}
            </span>
          </button>
        ))}
      </div>
      <p className="px-3 pt-2 text-xs text-fg-3">{t.lyricSources.pickNote}</p>
    </Modal>
  );
}

// ------------------------------------------------------------- translations

type Extra = { status: "off" | "loading" | "error" } | { status: "ok"; lines: string[] };
const extras = new Map<string, string[]>();

/** The lyrics translated (or romanized) line by line, while `on`. */
function useExtra(kind: "translate" | "romanize", on: boolean, key: string, texts: string[], to: string): Extra {
  const id = `${kind}:${kind === "translate" ? to : ""}:${key}:${texts.length}`;
  const [state, setState] = useState<Extra>({ status: "off" });
  useEffect(() => {
    if (!on || !texts.length) return setState({ status: "off" });
    const hit = extras.get(id);
    if (hit) return setState({ status: "ok", lines: hit });
    setState({ status: "loading" });
    const ctrl = new AbortController();
    (kind === "translate" ? api.translateLyrics(texts, to, ctrl.signal) : api.romanizeLyrics(texts, ctrl.signal))
      .then((r) => {
        extras.set(id, r.lines);
        setState({ status: "ok", lines: r.lines });
      })
      .catch((e: Error) => e.name !== "AbortError" && setState({ status: "error" }));
    return () => ctrl.abort();
    // `texts` belongs to `key` (the track): it changes only when that does.
  }, [on, id]);
  return state;
}

/** Chinese (Han characters, no Japanese kana or Korean): its romanization is pinyin. */
function isChinese(texts: string[]): boolean {
  const all = texts.join("");
  return /\p{Script=Han}/u.test(all) && !/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(all);
}

/** Whether any letter is outside the Latin alphabet (worth romanizing). */
function needsRomanizing(texts: string[]): boolean {
  for (const text of texts) for (const c of text) if (/\p{L}/u.test(c) && !/\p{Script=Latin}/u.test(c)) return true;
  return false;
}

// ------------------------------------------------------------------- timing

const shifts = new Map<string, number>();

/**
 * Seconds the lyrics run behind what's playing, the listener's own adjustment for the song included (see
 * stores/lyricOffsets.ts) on top of the automatic one: a music video (a YouTube video, or a song in Video mode) usually
 * has an intro the album recording doesn't, so the lines are moved by what the video's captions show (see
 * server/src/lyricSync.ts). 0 for songs played as songs, and while it isn't known.
 */
export function useShift(track: Track, lines: LyricLine[] | null): number {
  const mediaId = usePlayer((s) => s.mediaId);
  const video = lines?.length && mediaId && (track.kind === "video" || mediaId !== track.id) ? mediaId : "";
  const key = video ? `${video}:${track.id}:${lines!.length}` : "";
  const [shift, setShift] = useState(() => (key ? (shifts.get(key) ?? 0) : 0));
  useEffect(() => {
    if (!key || !lines) return setShift(0);
    if (shifts.has(key)) return setShift(shifts.get(key)!);
    setShift(0);
    const ctrl = new AbortController();
    const length = usePlayer.getState().duration;
    api
      .lyricsShift(video, lines.filter((l) => l.text.trim()).map((l) => ({ time: l.time, text: l.text })), track.kind === "video" ? 0 : track.duration, length, ctrl.signal)
      .then((s) => {
        shifts.set(key, s);
        setShift(s);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [key]);
  const manual = useLyricOffsets((s) => s.offsets[track.id] ?? 0);
  return shift + manual;
}

/**
 * The song's position, smooth: the player reports it a few times a second, so between reports it runs on with the
 * clock while playing (karaoke needs every frame). Never more than a second and a half past the last report.
 */
export function useClock(): () => number {
  const last = useRef({ position: usePlayer.getState().position, at: performance.now() });
  useEffect(
    () =>
      usePlayer.subscribe((s, prev) => {
        if (s.position !== prev.position || s.status !== prev.status) last.current = { position: s.position, at: performance.now() };
      }),
    [],
  );
  return useCallback(() => {
    const s = usePlayer.getState();
    if (s.status !== "playing") return s.position;
    const rate = s.speeds[speedKind(selectCurrent(s))] || 1;
    return last.current.position + Math.min(1.5, (performance.now() - last.current.at) / 1000) * rate;
  }, []);
}

/**
 * Runs `tick` on every frame while the song plays, and once on pause, seek or a change of `deps`; no frames while
 * paused (the lyrics view and the line under the cover stay open for long stretches).
 */
function useFrames(on: boolean, tick: () => void, deps: unknown[]) {
  useEffect(() => {
    if (!on) return;
    let frame = 0;
    const run = () => {
      tick();
      frame = usePlayer.getState().status === "playing" ? requestAnimationFrame(run) : 0;
    };
    run();
    const stop = usePlayer.subscribe((s, prev) => {
      if (!frame && (s.status !== prev.status || s.position !== prev.position)) run();
    });
    return () => {
      cancelAnimationFrame(frame);
      stop();
    };
    // `tick` is made fresh each render from `deps`.
  }, [on, ...deps]);
}

/** A row of the synced view: a sung line, or an instrumental break between two. */
export type Row = { kind: "line"; line: LyricLine; index: number; time: number } | { kind: "break"; time: number; end: number };

/** When a line's singing ends, as far as the lyrics say (undefined when they only time its start). */
function sungUntil(line: LyricLine): number | undefined {
  const ends = [line.end, line.words?.at(-1)?.end, line.bg?.words?.at(-1)?.end].filter((n): n is number => n !== undefined);
  return ends.length ? Math.max(...ends) : undefined;
}

export function rowsOf(lines: LyricLine[]): Row[] {
  const rows: Row[] = [];
  const first = lines.find((l) => l.text.trim());
  if (first && first.time > BREAK) rows.push({ kind: "break", time: 0, end: first.time });
  lines.forEach((line, index) => {
    const next = lines.slice(index + 1).find((l) => l.text.trim());
    if (!line.text.trim()) {
      // An empty line marks a pause in line-timed lyrics: a break when it's long, else nothing.
      if (next && next.time - line.time > BREAK / 2 && rows.at(-1)?.kind !== "break") rows.push({ kind: "break", time: line.time, end: next.time });
      return;
    }
    rows.push({ kind: "line", line, index, time: line.time });
    const until = sungUntil(line);
    if (next && until !== undefined && next.time - until > BREAK) rows.push({ kind: "break", time: until, end: next.time });
  });
  return rows;
}

/** Index of the row being sung at `t`, or -1 before the first one. */
export function rowAt(rows: Row[], t: number): number {
  let lo = 0;
  let hi = rows.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const row = rows[mid]!;
    // A break starts right when the singing stops; a line shows a moment early.
    if (row.time <= t + (row.kind === "line" ? LEAD : 0)) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** Fills the words (and break dots) in `el` to where the song is: --p from 0 to 1 on each. */
export function paint(el: HTMLElement, t: number) {
  for (const w of el.querySelectorAll<HTMLElement>("[data-s]")) {
    const s = Number(w.dataset.s);
    const e = Number(w.dataset.e);
    const p = Math.min(1, Math.max(0, (t - s) / Math.max(0.05, e - s)));
    const v = p.toFixed(3);
    if (w.style.getPropertyValue("--p") !== v) w.style.setProperty("--p", v);
  }
}

/** A line's words as karaoke spans (filled by paint while the line is sung). */
export function Words({ words }: { words: LyricWord[] }) {
  return (
    <>
      {words.map((w, i) => (
        <span key={i} className="lyric-word" data-s={w.time} data-e={w.end}>
          {w.text}
        </span>
      ))}
    </>
  );
}

/** The translation and romanization shown under a line. */
function Under({ roman, translation, active }: { roman?: string; translation?: string; active: boolean }) {
  if (!roman && !translation) return null;
  return (
    <span className={cn("mt-1 flex flex-col text-[0.62em] leading-snug font-medium tracking-normal", active ? "text-fg-2" : "text-fg-3")}>
      {roman && <span className="italic">{roman}</span>}
      {translation && <span>{translation}</span>}
    </span>
  );
}

/**
 * The playing track's lyrics. Synced lyrics follow the song: the current line is highlighted and kept in the middle
 * of the nearest `.scroll-area`, and tapping a line plays from there. With word timings each word lights up as it's
 * sung (karaoke), background vocals sit under their line, the second singer of a duet is on the other side, and long
 * instrumental parts show three filling dots. Translation and romanization go under each line. Plain lyrics are text.
 */
export function LyricsView({ track, large = false, onBrowse }: { track: Track; large?: boolean; onBrowse?: (browsing: boolean) => void }) {
  const t = useT();
  const state = useLyrics(track);
  const seek = usePlayer((s) => s.seek);
  const clock = useClock();
  const list = useRef<HTMLOListElement>(null);
  const handsOffUntil = useRef(0);
  // Scrolled away by hand: "Back to the song" shows, and the player (when it hides in lyrics) comes back.
  const [browsing, setBrowsing] = useState(false);
  const [carding, setCarding] = useState(false);
  const [picking, setPicking] = useState(false);
  const nudge = useLyricOffsets((s) => s.nudge);
  const hidePlayer = useLook((s) => s.lyricHidePlayer);
  useEffect(() => onBrowse?.(browsing), [browsing, onBrowse]);
  const size = useLook((s) => s.lyricSize);
  const center = useLook((s) => s.lyricAlign === "center");
  const glow = useLook((s) => s.lyricGlow);
  const blur = useLook((s) => s.lyricBlur);
  const karaoke = useLook((s) => s.lyricWords);
  const translate = useLook((s) => s.lyricTranslate);
  const romanize = useLook((s) => s.lyricRomanize);
  const translateTo = useLook((s) => s.lyricTranslateTo) || getLang();
  const setLook = useLook((s) => s.set);
  const sizeClass = SIZES[size][large ? 1 : 0];

  const lyrics = state.status === "ok" ? state.lyrics : null;
  const lines = lyrics?.synced ?? null;
  const shift = useShift(track, lines);
  const rows = useMemo(() => (lines ? rowsOf(lines) : []), [lines]);
  // Nothing to translate until the lyrics are here.
  const texts = useMemo(() => (lines ? lines.map((l) => l.text) : lyrics?.plain ? lyrics.plain.split(/\r?\n/) : []), [lines, lyrics]);
  const canRomanize = useMemo(() => needsRomanizing(texts), [texts]);
  const pinyin = useMemo(() => canRomanize && isChinese(texts), [canRomanize, texts]);
  const [timing, setTiming] = useState(false);
  const translated = useExtra("translate", translate, track.id, texts, translateTo);
  const romanized = useExtra("romanize", romanize && canRomanize, track.id, texts, "");
  const tr = translated.status === "ok" ? translated.lines : null;
  const ro = romanized.status === "ok" ? romanized.lines : null;

  const [active, setActive] = useState(-1);
  const activeRef = useRef(-1);

  // Every frame while playing: which row is sung, and how far into its words the song is.
  useFrames(rows.length > 0, () => {
    const now = clock() - shift;
    const at = rowAt(rows, now);
    if (at !== activeRef.current) {
      activeRef.current = at;
      setActive(at);
    }
    const li = at >= 0 ? (list.current?.children[at] as HTMLElement | undefined) : undefined;
    if (li) paint(li, now);
  }, [rows, clock, shift]);
  // A new line shown while paused gets its words filled to where the song is.
  useLayoutEffect(() => {
    const li = active >= 0 ? (list.current?.children[active] as HTMLElement | undefined) : undefined;
    if (li) paint(li, clock() - shift);
  }, [active, karaoke]);

  /** Puts the current line in the middle of the scroll area. */
  const centre = useCallback((behavior: ScrollBehavior) => {
    const ol = list.current;
    const scroller = ol?.closest<HTMLElement>(".scroll-area");
    const li = ol?.children[Math.max(0, activeRef.current)] as HTMLElement | undefined;
    if (!scroller || !li) return;
    const top = li.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    scroller.scrollTo({ top: top - scroller.clientHeight / 2 + li.clientHeight / 2, behavior });
  }, []);

  /** Following the song again: from "Back to the song", a tapped line, or a while after the last scroll. */
  const follow = useCallback(() => {
    handsOffUntil.current = 0;
    setBrowsing(false);
    centre("smooth");
  }, [centre]);

  // Scrolling by hand (finger, wheel) pauses following for a few seconds, and says so with "Back to the song".
  useEffect(() => {
    const scroller = list.current?.closest<HTMLElement>(".scroll-area");
    if (!scroller) return;
    let timer = 0;
    const pause = () => {
      handsOffUntil.current = Date.now() + HANDS_OFF;
      setBrowsing(true);
      clearTimeout(timer);
      timer = window.setTimeout(follow, HANDS_OFF);
    };
    // The area growing or shrinking (the player hiding or coming back) keeps the line where it is, in the middle.
    const resized = new ResizeObserver(() => {
      if (Date.now() >= handsOffUntil.current) centre("instant");
    });
    resized.observe(scroller);
    scroller.addEventListener("touchmove", pause, { passive: true });
    scroller.addEventListener("wheel", pause, { passive: true });
    return () => {
      clearTimeout(timer);
      resized.disconnect();
      scroller.removeEventListener("touchmove", pause);
      scroller.removeEventListener("wheel", pause);
    };
  }, [rows, follow, centre]);

  // Keep the current line in the middle (after a translation arrives too: the lines got taller).
  useEffect(() => {
    if (Date.now() >= handsOffUntil.current) centre("smooth");
  }, [active, rows, tr, ro, centre]);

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

  const activeRow = rows[active];
  const activeLine = activeRow?.kind === "line" ? activeRow.index : -1;
  const nothingToTranslate = tr !== null && tr.every((l) => !l);

  const tools = (
    <div className="pointer-events-none sticky top-0 z-10 h-0">
      <div className="flex justify-end gap-1.5 px-1 pt-2">
        <Chip on={translate} busy={translated.status === "loading"} failed={translated.status === "error"} onClick={() => setLook({ lyricTranslate: !translate })}>
          <TranslateIcon size={14} weight={translate ? "fill" : "regular"} /> {translated.status === "loading" ? t.nowPlaying.translating : t.nowPlaying.translate}
        </Chip>
        {canRomanize && (
          <Chip on={romanize} busy={romanized.status === "loading"} failed={romanized.status === "error"} onClick={() => setLook({ lyricRomanize: !romanize })}>
            <TextAaIcon size={14} weight={romanize ? "bold" : "regular"} /> {pinyin ? t.nowPlaying.pinyin : t.nowPlaying.romanize}
          </Chip>
        )}
        {lines && (
          <Chip on={timing} busy={false} failed={false} onClick={() => setTiming(!timing)}>
            <TimerIcon size={14} weight={timing ? "fill" : "regular"} /> {t.nowPlaying.timing}
          </Chip>
        )}
        {onBrowse && lines && (
          <Chip on={hidePlayer} busy={false} failed={false} onClick={() => setLook({ lyricHidePlayer: !hidePlayer })}>
            <ArrowsInLineVerticalIcon size={14} weight={hidePlayer ? "bold" : "regular"} /> {t.nowPlaying.hidePlayer}
          </Chip>
        )}
      </div>
      {timing && lines && <TimingBar id={track.id} />}
    </div>
  );

  const cardLines = texts;
  const credit = (
    <div className="flex items-start justify-between gap-3 px-2 pt-6 pb-2">
      <div className="flex min-w-0 flex-col gap-1 text-xs text-fg-3">
        {translated.status === "error" && <p className="text-danger">{t.nowPlaying.translateFailed}</p>}
        {nothingToTranslate && <p>{t.nowPlaying.alreadyInLanguage}</p>}
        {lyrics.writers?.length ? <p>{t.nowPlaying.writtenBy(lyrics.writers.join(", "))}</p> : null}
        <button type="button" onClick={() => setPicking(true)} className="self-start text-left underline decoration-dotted underline-offset-2 hover:text-fg">
          {t.nowPlaying.lyricsFrom(lyrics.source)}
          {lyrics.timing === "word" && ` · ${t.nowPlaying.wordSynced}`}
        </button>
        <SourcePicker track={track} current={lyrics.source} open={picking} onClose={() => setPicking(false)} />
        {lines && <p>{t.lyricSources.holdHint}</p>}
        {shift !== 0 && <p>{t.nowPlaying.syncedToVideo}</p>}
      </div>
      <button
        type="button"
        onClick={() => setCarding(true)}
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-surface-3 px-3 text-xs font-medium text-fg-2 hover:text-fg"
      >
        <QuotesIcon size={14} weight="fill" /> {t.lyricCard.open}
      </button>
      <LyricCardDialog open={carding} onClose={() => setCarding(false)} track={track} lines={cardLines} start={activeLine} />
    </div>
  );

  if (!lines) {
    return (
      <div>
        {tools}
        <div className="px-2 py-4">
          <p className="pr-48 pb-4 text-xs text-fg-3">{t.nowPlaying.notSynced}</p>
          <div className={cn("leading-relaxed text-fg", sizeClass, large && "font-semibold", center && "text-center")}>
            {texts.map((text, i) =>
              text.trim() ? (
                <p key={i} className="pb-1">
                  {text}
                  <Under roman={ro?.[i]} translation={tr?.[i]} active={false} />
                </p>
              ) : (
                <p key={i} className="h-[1em]" />
              ),
            )}
          </div>
          {credit}
        </div>
      </div>
    );
  }

  return (
    <div>
      {tools}
      <div className={cn(large ? "py-[30dvh]" : "py-[20vh]")}>
        <ol ref={list} className="flex flex-col gap-1">
          {rows.map((row, i) => {
            const on = i === active;
            if (row.kind === "break") {
              return (
                <li key={`b${i}`} aria-hidden="true">
                  <div
                    className={cn(
                      "flex gap-2 overflow-hidden px-3 transition-[height,opacity] duration-300",
                      center && "justify-center",
                      on ? "h-10 items-center opacity-100" : "h-0 opacity-0",
                    )}
                    data-s={row.time}
                    data-e={row.end}
                  >
                    {[0, 1, 2].map((d) => (
                      <span key={d} className="lyric-dot size-2.5 rounded-full bg-fg transition-transform" style={{ "--i": d } as CSSProperties} />
                    ))}
                  </div>
                </li>
              );
            }
            const { line, index } = row;
            const words = karaoke && on && line.words?.length ? line.words : null;
            const bgWords = karaoke && on && line.bg?.words?.length ? line.bg.words : null;
            const right = !center && line.side === "end";
            const distance = active >= 0 ? Math.abs(i - active) : 0;
            return (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => {
                    handsOffUntil.current = 0;
                    setBrowsing(false);
                    seek(line.time + shift);
                  }}
                  // Long press (or right click): this line is being sung now, so the lyrics move to match.
                  onContextMenu={(e) => {
                    e.preventDefault();
                    const by = usePlayer.getState().position - (line.time + shift);
                    if (Math.abs(by) < 0.05) return;
                    nudge(track.id, by);
                    toast(t.lyricSources.resynced(by), "info");
                  }}
                  aria-label={t.nowPlaying.seekToLine(line.text)}
                  aria-current={on ? "true" : undefined}
                  className={cn(
                    "flex w-full flex-col rounded-[12px] px-2 py-1.5 font-semibold leading-snug tracking-tight transition-[color,opacity,transform,filter] duration-300 hover:bg-surface-3/60",
                    center ? "origin-center items-center text-center" : right ? "origin-right items-end pl-8 text-right" : "origin-left items-start text-left",
                    !center && line.side !== "end" && lines.some((l) => l.side) && "pr-8",
                    sizeClass,
                    on ? "scale-[1.02] text-fg" : i < active ? "text-fg-3" : "text-fg-2 opacity-80",
                  )}
                  style={{
                    filter:
                      blur && active >= 0 && !on
                        ? `blur(${Math.min(3, distance) * 0.7}px)`
                        : glow && on
                          ? "drop-shadow(0 0 14px color-mix(in srgb, var(--accent) 60%, transparent))"
                          : undefined,
                  }}
                >
                  <span>{words ? <Words words={words} /> : line.text}</span>
                  {line.bg && (
                    <span className={cn("lyric-bg mt-0.5 text-[0.66em] font-medium", on ? "text-fg-2" : "text-fg-3")}>
                      {bgWords ? <Words words={bgWords} /> : line.bg.text}
                    </span>
                  )}
                  <Under roman={ro?.[index]} translation={tr?.[index]} active={on} />
                </button>
              </li>
            );
          })}
        </ol>
        {credit}
      </div>
      {/* Scrolled away from the sung line: one tap goes back to it, and the lyrics follow the song again. */}
      <div className="pointer-events-none sticky bottom-6 z-10 flex h-0 items-end justify-center">
        <button
          type="button"
          onClick={follow}
          tabIndex={browsing ? 0 : -1}
          aria-hidden={!browsing || undefined}
          className={cn(
            "flex h-10 items-center gap-2 rounded-full bg-fg px-4 text-sm font-semibold text-bg shadow-[0_8px_24px_rgb(0_0_0/0.35)] transition-[opacity,transform] duration-300 ease-out-expo active:scale-95",
            browsing ? "pointer-events-auto translate-y-0 opacity-100" : "translate-y-3 opacity-0",
          )}
        >
          <CrosshairSimpleIcon size={16} weight="bold" /> {t.nowPlaying.backToSong}
        </button>
      </div>
    </div>
  );
}

/** Earlier / later by half a second for this song, and back to the lyrics' own timing. */
function TimingBar({ id }: { id: string }) {
  const t = useT();
  const offset = useLyricOffsets((s) => s.offsets[id] ?? 0);
  const nudge = useLyricOffsets((s) => s.nudge);
  const reset = useLyricOffsets((s) => s.reset);
  const button = "grid size-8 place-items-center rounded-full text-fg-2 transition-colors hover:bg-surface-4 hover:text-fg active:scale-95";
  return (
    <div className="flex justify-end px-1 pt-1.5">
      <div className="pointer-events-auto flex items-center gap-1 rounded-full bg-surface-3/90 p-1 shadow-sm backdrop-blur-md" role="group" aria-label={t.nowPlaying.timing}>
        <button type="button" className={button} onClick={() => nudge(id, -OFFSET_STEP)} aria-label={t.nowPlaying.earlier} title={t.nowPlaying.earlier}>
          <CaretLeftIcon size={16} weight="bold" />
        </button>
        <span className="min-w-[4.5em] text-center text-xs font-semibold tabular-nums" aria-live="polite">
          {offset === 0 ? t.nowPlaying.inSync : t.nowPlaying.offsetBy(offset)}
        </span>
        <button type="button" className={button} onClick={() => nudge(id, OFFSET_STEP)} aria-label={t.nowPlaying.later} title={t.nowPlaying.later}>
          <CaretRightIcon size={16} weight="bold" />
        </button>
        {offset !== 0 && (
          <button type="button" className={button} onClick={() => reset(id)} aria-label={t.nowPlaying.resetTiming} title={t.nowPlaying.resetTiming}>
            <ArrowCounterClockwiseIcon size={15} />
          </button>
        )}
      </div>
    </div>
  );
}

function Chip({ on, busy, failed, onClick, children }: { on: boolean; busy: boolean; failed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        "pointer-events-auto flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold shadow-sm backdrop-blur-md transition-colors",
        on ? "bg-fg text-bg" : "bg-surface-3/85 text-fg-2 hover:text-fg",
        busy && "animate-pulse",
        failed && on && "ring-1 ring-danger",
      )}
    >
      {children}
    </button>
  );
}

/**
 * The line being sung, under the player's cover: lit word by word where the lyrics time words, the whole line where
 * they time lines, three dots through an instrumental break. Tapping it opens the full lyrics. Settings → Lyrics can
 * turn it off.
 */
export function LyricPreview({ track, onOpen, className }: { track: Track; onOpen: () => void; className?: string }) {
  const on = useLook((s) => s.lyricPreview);
  if (!on || track.station) return null;
  return <SungLine track={track} onOpen={onOpen} className={className} />;
}

function SungLine({ track, onOpen, className }: { track: Track; onOpen: () => void; className?: string }) {
  const t = useT();
  const state = useLyrics(track);
  const karaoke = useLook((s) => s.lyricWords);
  const clock = useClock();
  const lines = state.status === "ok" ? (state.lyrics?.synced ?? null) : null;
  const shift = useShift(track, lines);
  const rows = useMemo(() => (lines ? rowsOf(lines) : []), [lines]);
  const box = useRef<HTMLButtonElement>(null);
  const [active, setActive] = useState(-1);
  const activeRef = useRef(-1);

  useFrames(rows.length > 0, () => {
    const now = clock() - shift;
    const at = rowAt(rows, now);
    if (at !== activeRef.current) {
      activeRef.current = at;
      setActive(at);
    }
    if (box.current) paint(box.current, now);
  }, [rows, clock, shift]);
  useLayoutEffect(() => {
    if (box.current) paint(box.current, clock() - shift);
  }, [active]);

  if (!lines) return null;
  const row = rows[active];
  return (
    <button
      ref={box}
      type="button"
      onClick={onOpen}
      aria-label={t.nowPlaying.showLyrics}
      // Room for two lines, so a long one wraps instead of hiding its end; a short one sits by the title.
      className={cn("flex h-[2.6em] w-full min-w-0 items-end text-left text-[15px] font-semibold leading-[1.3]", className)}
    >
      {row?.kind === "line" ? (
        <span key={active} className="lyric-preview-in line-clamp-2 min-w-0 text-fg">
          {karaoke && row.line.words?.length ? <Words words={row.line.words} /> : row.line.text}
        </span>
      ) : row?.kind === "break" ? (
        <span key={active} className="lyric-preview-in flex gap-1.5 pb-1.5" data-s={row.time} data-e={row.end}>
          {[0, 1, 2].map((d) => (
            <span key={d} className="lyric-dot size-1.5 rounded-full bg-fg" style={{ "--i": d } as CSSProperties} />
          ))}
        </span>
      ) : null}
    </button>
  );
}
