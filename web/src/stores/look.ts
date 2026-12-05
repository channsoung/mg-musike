import { create } from "zustand";

/**
 * How the player looks (per device): the cover as it is, as a spinning record, or with a glow that breathes with the
 * music; and a progress bar that ripples while playing.
 */

export const COVER_STYLES = ["classic", "vinyl", "glow"] as const;
export type CoverStyle = (typeof COVER_STYLES)[number];

const KEY = "musike:look";

interface Look {
  cover: CoverStyle;
  wavy: boolean;
}

function read(): Look {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Look>;
    return { cover: COVER_STYLES.includes(v.cover as CoverStyle) ? (v.cover as CoverStyle) : "classic", wavy: v.wavy === true };
  } catch {
    return { cover: "classic", wavy: false };
  }
}

export const useLook = create<Look & { set(patch: Partial<Look>): void }>((set, get) => ({
  ...read(),
  set: (patch) => {
    set(patch);
    try {
      localStorage.setItem(KEY, JSON.stringify({ cover: get().cover, wavy: get().wavy }));
    } catch {
      /* this session only */
    }
  },
}));
