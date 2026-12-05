import { create } from "zustand";
import { artistsOf } from "../lib/blocked";
import { shuffled } from "../lib/format";
import type { Track } from "../lib/types";

/**
 * Playback preferences (per device): a shuffle that spreads artists out, radio that doesn't come back to songs heard
 * this session, and a "Skip to chorus" button. Kept apart from the player store so the player can read it freely.
 */

const KEY = "musike:playback";

interface Playback {
  smartShuffle: boolean;
  noRepeats: boolean;
  chorus: boolean;
  /** Android: play again when headphones connect, if something was paused. */
  resumeOnHeadphones: boolean;
  /** Android: pause when the volume goes to zero, and carry on when it comes back up. */
  pauseAtZero: boolean;
}

const DEFAULTS: Playback = { smartShuffle: true, noRepeats: true, chorus: true, resumeOnHeadphones: false, pauseAtZero: false };

function read(): Playback {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    const out = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS) as (keyof Playback)[]) if (typeof v[k] === "boolean") out[k] = v[k] as boolean;
    return out;
  } catch {
    return { ...DEFAULTS };
  }
}

export const usePlayback = create<Playback & { set(patch: Partial<Playback>): void }>((set, get) => ({
  ...read(),
  set: (patch) => {
    set(patch);
    const { set: _s, ...p } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify(p));
    } catch {
      /* this session only */
    }
  },
}));

/** Songs heard since the app opened, so autoplay radio can skip them. */
export const heardThisSession = new Set<string>();

const lead = (t: Track) => (artistsOf(t)[0] ?? t.artist).toLowerCase();

/**
 * Shuffles `tracks`; with smart shuffle on, the same artist doesn't come twice in a row when another can go between,
 * and songs from Favorites come a little sooner.
 */
export function shuffle(tracks: Track[], favorites: Set<string> = new Set()): Track[] {
  const mixed = shuffled(tracks);
  if (!usePlayback.getState().smartShuffle || tracks.length < 3) return mixed;
  // Favorites get a head start of up to a fifth of the list, without all landing at the very top.
  const ranked = mixed
    .map((t, i) => ({ t, at: i - (favorites.has(t.id) ? Math.random() * mixed.length * 0.2 : 0) }))
    .sort((a, b) => a.at - b.at)
    .map((x) => x.t);
  const out: Track[] = [];
  const left = ranked.slice();
  while (left.length) {
    const last = out.length ? lead(out[out.length - 1]!) : "";
    const i = left.findIndex((t) => lead(t) !== last);
    out.push(left.splice(i < 0 ? 0 : i, 1)[0]!);
  }
  return out;
}
