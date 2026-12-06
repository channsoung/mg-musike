import { create } from "zustand";
import { artistsOf } from "../lib/blocked";
import { usePlayer } from "../player/player";

/**
 * How long you listened, day by day, for "Your stats". Kept on this device only (in localStorage): it grows every few
 * seconds, which is too often to send to the library and the cloud. Play counts (which do sync) live in History.
 */

export interface DayLog {
  /** Seconds listened that day. */
  s: number;
  /** Seconds by artist (songs) or channel (videos). */
  a: Record<string, number>;
  /** Seconds of songs and of videos. */
  song: number;
  video: number;
}

const KEY = "musike:listening";
/** Days older than KEEP_DAYS, added together, so "Lifetime" still counts them. */
const BEFORE_KEY = "musike:listening-before";

/** Everything listened before the days still kept: totals, and since when. */
export interface Before extends DayLog {
  /** The first day ever counted ("2025-01-31"). */
  from: string | null;
}
const EMPTY_BEFORE: Before = { s: 0, a: {}, song: 0, video: 0, from: null };
/** Seconds listened to each song or video, ever (by id). */
const TRACKS_KEY = "musike:track-time";
/** Songs remembered; past this the least listened are forgotten. */
const KEEP_TRACKS = 5000;
const KEEP_DAYS = 400;
const TICK = 10;

/** "2026-12-04" for a time, on this phone's clock. */
export const dayKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function read(): Record<string, DayLog> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return v && typeof v === "object" ? (v as Record<string, DayLog>) : {};
  } catch {
    return {};
  }
}

function readBefore(): Before {
  try {
    const v = JSON.parse(localStorage.getItem(BEFORE_KEY) ?? "null") as Before | null;
    return v && typeof v.s === "number" ? { ...EMPTY_BEFORE, ...v } : EMPTY_BEFORE;
  } catch {
    return EMPTY_BEFORE;
  }
}

function readTracks(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(TRACKS_KEY) ?? "{}") as Record<string, unknown>;
    return v && typeof v === "object" ? (Object.fromEntries(Object.entries(v).filter(([, n]) => typeof n === "number")) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

interface ListeningState {
  days: Record<string, DayLog>;
  before: Before;
  /** Seconds listened per track id. */
  tracks: Record<string, number>;
}

export const useListening = create<ListeningState>(() => ({ days: read(), before: readBefore(), tracks: readTracks() }));

/** How long you've listened to this song or video, on this device (seconds). */
export const useTrackTime = (id: string) => useListening((s) => s.tracks[id] ?? 0);

/** Adds a day that's being let go to the running total of older listening. */
function retire(before: Before, key: string, day: DayLog): Before {
  const a = { ...before.a };
  for (const [who, n] of Object.entries(day.a ?? {})) a[who] = (a[who] ?? 0) + n;
  // Only the 200 most-listened names are kept: the rest are a long tail of one-off plays.
  const top = Object.entries(a).sort((x, y) => y[1] - x[1]).slice(0, 200);
  return {
    s: before.s + (day.s ?? 0),
    song: before.song + (day.song ?? 0),
    video: before.video + (day.video ?? 0),
    a: Object.fromEntries(top),
    from: before.from && before.from < key ? before.from : key,
  };
}

function add(seconds: number) {
  const p = usePlayer.getState();
  const track = p.queue[p.index];
  if (!track) return;
  const key = dayKey(Date.now());
  const days = { ...useListening.getState().days };
  const day: DayLog = days[key] ?? { s: 0, a: {}, song: 0, video: 0 };
  const who = (track.kind === "video" ? track.artist : artistsOf(track)[0]) || track.artist || "?";
  days[key] = {
    s: day.s + seconds,
    a: { ...day.a, [who]: (day.a[who] ?? 0) + seconds },
    song: day.song + (track.kind === "video" ? 0 : seconds),
    video: day.video + (track.kind === "video" ? seconds : 0),
  };
  // Oldest days go once there are more than a year's worth.
  const keys = Object.keys(days).sort();
  let before = useListening.getState().before;
  for (const old of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) {
    before = retire(before, old, days[old]!);
    delete days[old];
  }
  let tracks = { ...useListening.getState().tracks, [track.id]: (useListening.getState().tracks[track.id] ?? 0) + seconds };
  const ids = Object.keys(tracks);
  if (ids.length > KEEP_TRACKS) tracks = Object.fromEntries(Object.entries(tracks).sort((x, y) => y[1] - x[1]).slice(0, KEEP_TRACKS));
  useListening.setState(before === useListening.getState().before ? { days, tracks } : { days, before, tracks });
  unsaved = true;
}

// The year of days is written once a minute (and when the app goes away), not on every count.
let unsaved = false;
function save() {
  if (!unsaved) return;
  unsaved = false;
  try {
    const { days, before, tracks } = useListening.getState();
    localStorage.setItem(KEY, JSON.stringify(days));
    localStorage.setItem(TRACKS_KEY, JSON.stringify(tracks));
    if (before.from) localStorage.setItem(BEFORE_KEY, JSON.stringify(before));
  } catch {
    /* storage full or off: counted for this session */
  }
}
setInterval(save, 60_000);
addEventListener("pagehide", save);
document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && save());

// Counts real time while something plays (not track time: 30 min at 2× is 30 min of your day).
let last = Date.now();
setInterval(() => {
  const now = Date.now();
  const elapsed = Math.min(TICK * 3, (now - last) / 1000);
  last = now;
  if (usePlayer.getState().status === "playing") add(Math.round(elapsed));
}, TICK * 1000);
