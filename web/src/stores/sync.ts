import { create } from "zustand";
import { api } from "../lib/api";
import { supabase } from "../lib/supabase";
import type { Library } from "../lib/types";
import { useLibrary } from "./library";

/**
 * Sync between devices: each account keeps one copy of its library in Supabase (favorites, playlists, history, followed
 * channels, where long videos were left). Downloads stay on each device.
 *
 * - Only this device changed something since the last sync: its library goes up.
 * - Only another device did: its library replaces this one's (so deletions carry over too).
 * - Both did (or this device syncs for the first time): the two are merged, nothing lost, and the result goes up.
 *
 * It syncs on start, when the app comes back to the front, and a few seconds after each change here.
 */

/** The cloud copy's time (as the server stamped it) when this device last saw or wrote it. */
const SEEN_KEY = "musike:sync-seen";
/** Set when the library changes here, cleared once that's uploaded. */
const DIRTY_KEY = "musike:sync-dirty";
const PUSH_AFTER = 8000;
const PULL_AT_MOST_EVERY = 30_000;

type Status = "signedOut" | "idle" | "syncing" | "error";

interface SyncState {
  email: string | null;
  status: Status;
  error: string | null;
  /** When this device last synced (ms), or null. */
  syncedAt: number | null;
  init: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  /** "confirm" when Supabase wants the address confirmed first (a link in the email), then sign in. */
  signUp: (email: string, password: string) => Promise<"signedIn" | "confirm">;
  signOut: () => Promise<void>;
  syncNow: () => Promise<void>;
}

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: the next sync merges instead */
  }
};

/** True while a library from the cloud is being put in place: those changes aren't edits made here. */
let applying = false;
let running = false;
let again = false;
let pushTimer: ReturnType<typeof setTimeout> | undefined;
let lastPull = 0;

export const useSync = create<SyncState>((set, get) => {
  async function userId(): Promise<string | null> {
    const { data } = await supabase.auth.getSession();
    return data.session?.user.id ?? null;
  }

  async function sync() {
    if (running) {
      again = true;
      return;
    }
    const uid = await userId();
    if (!uid) return;
    running = true;
    lastPull = Date.now();
    set({ status: "syncing", error: null });
    try {
      const { data: row, error } = await supabase.from("libraries").select("data, updated_at").eq("user_id", uid).maybeSingle();
      if (error) throw error;
      const seen = read(SEEN_KEY);
      const dirty = read(DIRTY_KEY) === "1";

      // Another device saved since this one last looked (or this device has never synced): bring that library in.
      if (row && row.updated_at !== seen) {
        const mode = dirty || !seen ? "merge" : "replace";
        applying = true;
        try {
          await api.importLibrary({ format: "musike-backup", version: 1, library: row.data as Library }, mode);
          await useLibrary.getState().load();
        } finally {
          applying = false;
        }
        write(SEEN_KEY, row.updated_at);
      }

      // Changes made here (or a merge, or no cloud copy yet): send this library up.
      if (!row || dirty || !seen) {
        write(DIRTY_KEY, null);
        const library = await api.library();
        const { data: saved, error: saveError } = await supabase
          .from("libraries")
          .upsert({ user_id: uid, data: library })
          .select("updated_at")
          .single();
        if (saveError) {
          write(DIRTY_KEY, "1");
          throw saveError;
        }
        write(SEEN_KEY, saved.updated_at);
      }
      set({ status: "idle", syncedAt: Date.now() });
    } catch (e) {
      set({ status: "error", error: (e as Error).message || String(e) });
    } finally {
      running = false;
      if (again) {
        again = false;
        void sync();
      }
    }
  }

  function schedulePush() {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => void sync(), PUSH_AFTER);
  }

  // Changes to the library made here mark it for upload (not the ones a sync itself puts in place, nor loading it).
  useLibrary.subscribe((next, prev) => {
    if (applying || prev.status !== "ready" || next.status !== "ready") return;
    const changed =
      next.favorites !== prev.favorites ||
      next.playlists !== prev.playlists ||
      next.history !== prev.history ||
      next.channels !== prev.channels ||
      next.progress !== prev.progress;
    if (!changed) return;
    write(DIRTY_KEY, "1");
    if (get().email) schedulePush();
  });

  // Back to the app: pick up what other devices saved meanwhile.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && get().email && Date.now() - lastPull > PULL_AT_MOST_EVERY) void sync();
  });

  return {
    email: null,
    status: "signedOut",
    error: null,
    syncedAt: null,

    init: async () => {
      supabase.auth.onAuthStateChange((_event, session) => {
        const email = session?.user.email ?? null;
        if (email !== get().email) set({ email, status: email ? get().status === "signedOut" ? "idle" : get().status : "signedOut" });
      });
      const { data } = await supabase.auth.getSession();
      const email = data.session?.user.email ?? null;
      set({ email, status: email ? "idle" : "signedOut" });
      if (email) void sync();
    },

    signIn: async (email, password) => {
      const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw error;
      set({ email: data.user?.email ?? email.trim(), status: "idle" });
      await sync();
    },

    signUp: async (email, password) => {
      const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
      if (error) throw error;
      if (!data.session) return "confirm";
      set({ email: data.user?.email ?? email.trim(), status: "idle" });
      await sync();
      return "signedIn";
    },

    signOut: async () => {
      clearTimeout(pushTimer);
      await supabase.auth.signOut();
      // The library stays on this device; signing in again merges it with the cloud copy.
      write(SEEN_KEY, null);
      write(DIRTY_KEY, null);
      set({ email: null, status: "signedOut", error: null, syncedAt: null });
    },

    syncNow: () => sync(),
  };
});
