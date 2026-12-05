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

interface ListeningState {
  days: Record<string, DayLog>;
}

export const useListening = create<ListeningState>(() => ({ days: read() }));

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
  for (const old of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) delete days[old];
  useListening.setState({ days });
  unsaved = true;
}

// The year of days is written once a minute (and when the app goes away), not on every count.
let unsaved = false;
function save() {
  if (!unsaved) return;
  unsaved = false;
  try {
    localStorage.setItem(KEY, JSON.stringify(useListening.getState().days));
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
