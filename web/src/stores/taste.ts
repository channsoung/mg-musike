import { create } from "zustand";

/**
 * The artists picked on the welcome screen (components/Welcome.tsx): they seed "Made for you" until History has
 * artists of its own (stores/mixes.ts).
 */

export interface PickedArtist {
  id: string;
  name: string;
  thumb: string;
}

const KEY = "musike:taste";

interface Saved {
  /** The welcome screen was finished or skipped. */
  done: boolean;
  artists: PickedArtist[];
}

function read(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Saved> | null;
    return { done: v?.done === true, artists: Array.isArray(v?.artists) ? v.artists.filter((a) => a && typeof a.id === "string") : [] };
  } catch {
    return { done: false, artists: [] };
  }
}

export const useTaste = create<Saved & { finish: (artists: PickedArtist[]) => void }>((set) => ({
  ...read(),
  finish: (artists) => {
    const saved = { done: true, artists: artists.slice(0, 20) };
    set(saved);
    try {
      localStorage.setItem(KEY, JSON.stringify(saved));
    } catch {
      /* asked again next time */
    }
  },
}));
