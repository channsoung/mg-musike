import { create } from "zustand";
import { api } from "../lib/api";
import { artistsOf, withoutBlocked } from "../lib/blocked";
import { plain } from "../lib/smart";
import type { Blocked, Track } from "../lib/types";
import { dayKey } from "./listening";

/**
 * "Made for you": a few mixes a day, each started from one of the artists you play most (YouTube Music radio from
 * your most played song of theirs), with artists you asked not to be recommended taken out. Remade once a day, or
 * when your top artists change; kept on this device in between.
 */

export interface Mix {
  /** The artist it's built around. */
  artist: string;
  /** A few artists it plays, for the card. */
  artists: string[];
  tracks: Track[];
}

const KEY = "musike:mixes";
const MIXES = 4;
const MIX_LENGTH = 30;

interface Saved {
  day: string;
  seeds: string;
  mixes: Mix[];
}

function read(): Saved | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
  } catch {
    return null;
  }
}

/** The most played song of each of your most played artists (songs only: videos are news and talks). */
export function mixSeeds(history: Track[], blocked: Blocked[]): Track[] {
  const byArtist = new Map<string, { plays: number; best: Track }>();
  for (const t of withoutBlocked(history.filter((h) => h.kind !== "video"), blocked)) {
    const artist = artistsOf(t)[0];
    if (!artist) continue;
    const had = byArtist.get(artist);
    const plays = t.plays ?? 1;
    if (!had) byArtist.set(artist, { plays, best: t });
    else byArtist.set(artist, { plays: had.plays + plays, best: plays > (had.best.plays ?? 1) ? t : had.best });
  }
  return [...byArtist.values()]
    .filter((a) => a.plays >= 2)
    .sort((a, b) => b.plays - a.plays)
    .slice(0, MIXES)
    .map((a) => plain(a.best));
}

interface MixState {
  status: "idle" | "loading" | "ready";
  mixes: Mix[];
  load: (history: Track[], blocked: Blocked[]) => Promise<void>;
}

export const useMixes = create<MixState>((set, get) => ({
  status: "idle",
  mixes: read()?.mixes ?? [],
  load: async (history, blocked) => {
    const seeds = mixSeeds(history, blocked);
    const signature = seeds.map((s) => s.id).join(",") + "|" + blocked.map((b) => b.key).join(",");
    const saved = read();
    const today = dayKey(Date.now());
    if (saved && saved.day === today && saved.seeds === signature) {
      set({ mixes: saved.mixes, status: "ready" });
      return;
    }
    if (get().status === "loading") return;
    if (!seeds.length) {
      set({ mixes: [], status: "ready" });
      return;
    }
    set({ status: "loading" });
    const results = await Promise.all(
      seeds.map(async (seed): Promise<Mix | null> => {
        try {
          const radio = await api.radio(seed);
          const tracks = withoutBlocked([seed, ...radio.filter((t) => t.id !== seed.id)], blocked).slice(0, MIX_LENGTH);
          if (tracks.length < 5) return null;
          const artist = artistsOf(seed)[0] ?? seed.artist;
          const others = [...new Set(tracks.flatMap((t) => artistsOf(t).slice(0, 1)))].filter((a) => a !== artist);
          return { artist, artists: [artist, ...others.slice(0, 3)], tracks };
        } catch {
          return null;
        }
      }),
    );
    const mixes = results.filter((m): m is Mix => !!m);
    set({ mixes, status: "ready" });
    try {
      localStorage.setItem(KEY, JSON.stringify({ day: today, seeds: signature, mixes } satisfies Saved));
    } catch {
      /* made again next time */
    }
  },
}));
