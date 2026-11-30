import { create } from "zustand";
import { api } from "../lib/api";
import { Listener } from "../lib/identify/listen";
import { makeSignature } from "../lib/identify/signature";
import type { IdentifiedSong, Track } from "../lib/types";
import { usePlayer } from "../player/player";

/**
 * "What's this song?": listens through the microphone and asks Shazam's recognition service (see lib/identify and
 * server/src/identify.ts), trying after 4, 8 and 12 seconds (a match usually comes at the first), then looks the song
 * up on YouTube Music so it can be played.
 */

const TRIES_AT = [4, 8, 12];
const HISTORY_KEY = "musike:identified";
const HISTORY_MAX = 50;

export interface Identified {
  song: IdentifiedSong;
  /** When it was identified (ms). */
  at: number;
}

type Phase = "idle" | "listening" | "found" | "none" | "denied" | "failed";

interface IdentifyState {
  open: boolean;
  phase: Phase;
  /** Seconds listened so far. */
  seconds: number;
  /** Microphone loudness 0…1, for the animation. */
  level: number;
  song: IdentifiedSong | null;
  /** The song on YouTube Music: best match first; null while looking. */
  matches: Track[] | null;
  error: string;
  history: Identified[];
  start: () => void;
  close: () => void;
  forget: (at: number) => void;
  clearHistory: () => void;
}

function readHistory(): Identified[] {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]") as Identified[];
    return Array.isArray(list) ? list.filter((x) => x?.song?.title) : [];
  } catch {
    return [];
  }
}

function saveHistory(list: Identified[]) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable: the list lasts until the app closes */
  }
}

let listener: Listener | null = null;
let run = 0;

export const useIdentify = create<IdentifyState>((set, get) => {
  function stopListening() {
    listener?.stop();
    listener = null;
  }

  async function lookUp(song: IdentifiedSong, mine: number) {
    try {
      const found = await api.search(`${song.title} ${song.artist}`, "song");
      if (mine === run) set({ matches: found.slice(0, 5) });
    } catch {
      if (mine === run) set({ matches: [] });
    }
  }

  async function listen(mine: number) {
    const current = new Listener();
    listener = current;
    try {
      await current.start();
    } catch (e) {
      stopListening();
      if (mine !== run) return;
      const name = (e as Error).name;
      set({ phase: name === "NotAllowedError" || name === "SecurityError" ? "denied" : "failed", error: (e as Error).message });
      return;
    }

    const tick = setInterval(() => {
      if (mine === run && listener === current) set({ seconds: current.seconds, level: current.level });
    }, 100);
    try {
      for (const at of TRIES_AT) {
        while (current.seconds < at) {
          await new Promise((r) => setTimeout(r, 150));
          if (mine !== run) return;
        }
        // Give the animation a frame before the (brief) number crunching.
        await new Promise((r) => setTimeout(r, 0));
        const signature = makeSignature(current.samples());
        const song = await api.identify(signature.uri, signature.sampleMs);
        if (mine !== run) return;
        if (song) {
          stopListening();
          const history = [{ song, at: Date.now() }, ...get().history.filter((h) => !(h.song.title === song.title && h.song.artist === song.artist))].slice(0, HISTORY_MAX);
          saveHistory(history);
          set({ phase: "found", song, matches: null, history });
          void lookUp(song, mine);
          return;
        }
      }
      stopListening();
      set({ phase: "none" });
    } catch (e) {
      stopListening();
      if (mine === run) set({ phase: "failed", error: (e as Error).message });
    } finally {
      clearInterval(tick);
    }
  }

  return {
    open: false,
    phase: "idle",
    seconds: 0,
    level: 0,
    song: null,
    matches: null,
    error: "",
    history: readHistory(),

    start: () => {
      stopListening();
      const mine = ++run;
      // Musike's own music would drown out (or be identified instead of) the song in the room.
      const player = usePlayer.getState();
      if (player.status === "playing" || player.status === "loading") player.toggle();
      set({ open: true, phase: "listening", seconds: 0, level: 0, song: null, matches: null, error: "" });
      void listen(mine);
    },

    close: () => {
      run++;
      stopListening();
      set({ open: false, phase: "idle" });
    },

    forget: (at) => {
      const history = get().history.filter((h) => h.at !== at);
      saveHistory(history);
      set({ history });
    },

    clearHistory: () => {
      saveHistory([]);
      set({ history: [] });
    },
  };
});
