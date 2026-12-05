import { create } from "zustand";

/**
 * Explicit songs: YouTube Music marks them (an "E" next to the title), and they can be left out of recommendations,
 * charts, mixes and search results altogether. Per device.
 */

const KEY = "musike:hide-explicit";

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export const useExplicit = create<{ hide: boolean; setHide(hide: boolean): void }>((set) => ({
  hide: read(),
  setHide: (hide) => {
    set({ hide });
    try {
      localStorage.setItem(KEY, hide ? "1" : "0");
    } catch {
      /* this session only */
    }
  },
}));

/** The "E" badge's text, the same in every language (as in the stores). */
export const EXPLICIT_MARK = "E";
