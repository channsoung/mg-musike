import { create } from "zustand";

/**
 * The listener's own lyric timing per song (per device), for lyrics that run early or late: seconds added on top of
 * any automatic shift (a music video's intro, see components/Lyrics.tsx). Positive shows the lines later.
 */

const KEY = "musike:lyric-offsets";
/** Songs remembered; the oldest adjusted are forgotten first. */
const KEEP = 500;
export const OFFSET_STEP = 0.5;
const LIMIT = 120;

function read(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [k, n] of Object.entries(v)) if (typeof n === "number" && Number.isFinite(n) && n !== 0) out[k] = n;
    return out;
  } catch {
    return {};
  }
}

interface LyricOffsets {
  offsets: Record<string, number>;
  /** Moves `id`'s lyrics by `by` seconds (rounded to a tenth). */
  nudge(id: string, by: number): void;
  reset(id: string): void;
}

function save(offsets: Record<string, number>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(offsets));
  } catch {
    /* this session only */
  }
}

export const useLyricOffsets = create<LyricOffsets>((set, get) => ({
  offsets: read(),
  nudge: (id, by) => {
    const { [id]: current = 0, ...rest } = get().offsets;
    const next = Math.max(-LIMIT, Math.min(LIMIT, Math.round((current + by) * 10) / 10));
    // Re-inserted last, so the most recently adjusted songs are the ones kept.
    const offsets = next === 0 ? rest : { ...rest, [id]: next };
    const ids = Object.keys(offsets);
    for (const old of ids.slice(0, Math.max(0, ids.length - KEEP))) delete offsets[old];
    set({ offsets });
    save(offsets);
  },
  reset: (id) => {
    const { [id]: _gone, ...rest } = get().offsets;
    set({ offsets: rest });
    save(rest);
  },
}));
