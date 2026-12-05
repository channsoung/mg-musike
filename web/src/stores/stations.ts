import { create } from "zustand";
import type { Station } from "../lib/types";
import { usePlayer } from "../player/player";

/**
 * Radio stations you starred and the ones you played lately, on this device. Stations are kept apart from the library:
 * they aren't YouTube tracks, so playlists, history and sync don't take them.
 */

const KEY = "musike:stations";
const RECENT_MAX = 12;
const FAVORITES_MAX = 200;

interface Saved {
  favorites: Station[];
  recent: Station[];
}

function isStation(v: unknown): v is Station {
  const s = v as Station;
  return !!s && typeof s.id === "string" && typeof s.name === "string" && typeof s.url === "string" && Array.isArray(s.tags);
}

function read(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>;
    return {
      favorites: (Array.isArray(v.favorites) ? v.favorites : []).filter(isStation).slice(0, FAVORITES_MAX),
      recent: (Array.isArray(v.recent) ? v.recent : []).filter(isStation).slice(0, RECENT_MAX),
    };
  } catch {
    return { favorites: [], recent: [] };
  }
}

interface StationsState extends Saved {
  isFavorite(id: string): boolean;
  toggleFavorite(station: Station): void;
  played(station: Station): void;
}

function save(s: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ favorites: s.favorites, recent: s.recent }));
  } catch {
    /* storage full or off: kept for this session */
  }
}

export const useStations = create<StationsState>((set, get) => ({
  ...read(),
  isFavorite: (id) => get().favorites.some((s) => s.id === id),
  toggleFavorite: (station) => {
    const on = get().isFavorite(station.id);
    const favorites = on ? get().favorites.filter((s) => s.id !== station.id) : [station, ...get().favorites].slice(0, FAVORITES_MAX);
    set({ favorites });
    save(get());
  },
  played: (station) => {
    const recent = [station, ...get().recent.filter((s) => s.id !== station.id)].slice(0, RECENT_MAX);
    set({ recent });
    save(get());
  },
}));

// A station that starts playing goes to the front of "Recently played".
let lastId: string | null = null;
usePlayer.subscribe((s) => {
  const track = s.queue[s.index];
  if (s.status !== "playing" || !track?.station || track.id === lastId) {
    if (!track?.station) lastId = null;
    return;
  }
  lastId = track.id;
  useStations.getState().played(track.station);
});
