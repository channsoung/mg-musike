import { create } from "zustand";
import type { LyricsSource } from "../lib/types";

/**
 * Where lyrics come from: the sources in the order you prefer, the ones turned off, and a source picked for one
 * song (kept per device). See server/src/lyrics.ts.
 */

export const LYRICS_SOURCES: LyricsSource[] = ["BetterLyrics", "LyricsPlus", "Unison", "LRCLIB", "NetEase", "KuGou", "YouTube Music"];

const KEY = "musike:lyric-sources";
const KEEP = 500;

interface Saved {
  order: LyricsSource[];
  off: LyricsSource[];
  picks: Record<string, LyricsSource>;
}

function read(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>;
    const known = (x: unknown): x is LyricsSource => LYRICS_SOURCES.includes(x as LyricsSource);
    const order = (Array.isArray(v.order) ? v.order.filter(known) : []).filter((x, i, a) => a.indexOf(x) === i);
    // Sources added in an update join at the end.
    for (const s of LYRICS_SOURCES) if (!order.includes(s)) order.push(s);
    const picks: Record<string, LyricsSource> = {};
    for (const [id, s] of Object.entries(v.picks ?? {})) if (known(s)) picks[id] = s;
    return { order, off: Array.isArray(v.off) ? v.off.filter(known) : [], picks };
  } catch {
    return { order: [...LYRICS_SOURCES], off: [], picks: {} };
  }
}

interface LyricSourcesState extends Saved {
  move: (source: LyricsSource, by: -1 | 1) => void;
  toggle: (source: LyricsSource) => void;
  pick: (id: string, source: LyricsSource | null) => void;
  resetOrder: () => void;
}

function persist(s: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ order: s.order, off: s.off, picks: s.picks }));
  } catch {
    /* this session only */
  }
}

export const useLyricSources = create<LyricSourcesState>((set, get) => ({
  ...read(),
  move: (source, by) => {
    const order = [...get().order];
    const i = order.indexOf(source);
    const j = i + by;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j]!, order[i]!];
    set({ order });
    persist(get());
  },
  toggle: (source) => {
    const off = get().off.includes(source) ? get().off.filter((s) => s !== source) : [...get().off, source];
    set({ off });
    persist(get());
  },
  pick: (id, source) => {
    const { [id]: _old, ...rest } = get().picks;
    const picks = source ? { ...rest, [id]: source } : rest;
    const ids = Object.keys(picks);
    for (const old of ids.slice(0, Math.max(0, ids.length - KEEP))) delete picks[old];
    set({ picks });
    persist(get());
  },
  resetOrder: () => {
    set({ order: [...LYRICS_SOURCES], off: [] });
    persist(get());
  },
}));

/** What to ask the server for `id`: its picked source, or your order (nothing when it's the default). */
export function lyricsAsk(id: string, s: Saved = useLyricSources.getState()): { only?: LyricsSource; sources?: LyricsSource[] } {
  if (s.picks[id]) return { only: s.picks[id] };
  const sources = s.order.filter((x) => !s.off.includes(x));
  return sources.join() === LYRICS_SOURCES.join() ? {} : { sources };
}
