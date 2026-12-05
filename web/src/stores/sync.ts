import { create } from "zustand";
import { api } from "../lib/api";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Library } from "../lib/types";
import { isLang, useI18n } from "../i18n";
import { usePlayer, type Speeds } from "../player/player";
import { cleanAppearance, currentAppearance, useAppearance, type Appearance } from "./appearance";
import { useLibrary } from "./library";
import { usePicture, type PictureQuality } from "./picture";
import { useUi } from "./ui";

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
/** Where Supabase keeps the sign-in (lib/supabase.ts storageKey). */
const AUTH_KEY = "musike:auth";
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

// Settings travel with the account too (not the volume, which belongs to each device's speaker). They carry their
// own time: the most recently changed settings win, whichever device they come from.

const SETTINGS_AT_KEY = "musike:settings-at";

interface SyncedSettings {
  theme: "dark" | "light";
  lang: string;
  appearance: Appearance;
  preferVideo: boolean;
  quality: "sd" | "hd";
  autoRadio: boolean;
  speeds: Speeds;
  levelling: boolean;
  skipSeconds: number;
  crossfade?: number;
  gapless?: boolean;
  /** `height`: what versions before 1.5.20 read (360, 480 or 720). */
  picture: { show: boolean; quality?: PictureQuality; height?: number };
}

function currentSettings(): SyncedSettings {
  const p = usePlayer.getState();
  const picture = usePicture.getState();
  return {
    theme: useUi.getState().theme,
    lang: useI18n.getState().lang,
    appearance: currentAppearance(),
    preferVideo: p.preferVideo,
    quality: p.quality,
    autoRadio: p.autoRadio,
    speeds: p.speeds,
    levelling: p.levelling,
    skipSeconds: p.skipSeconds,
    crossfade: p.crossfade,
    gapless: p.gapless,
    picture: {
      show: picture.show,
      quality: picture.quality,
      height: typeof picture.quality === "number" && [360, 480, 720].includes(picture.quality) ? picture.quality : 720,
    },
  };
}

function applySettings(s: Partial<SyncedSettings>) {
  if (s.theme === "dark" || s.theme === "light") useUi.getState().setTheme(s.theme);
  if (isLang(s.lang)) useI18n.getState().setLang(s.lang);
  if (s.appearance && typeof s.appearance === "object") useAppearance.getState().set(cleanAppearance(s.appearance));
  const p = usePlayer.getState();
  if (typeof s.preferVideo === "boolean" && s.preferVideo !== p.preferVideo) p.setPreferVideo(s.preferVideo);
  if ((s.quality === "sd" || s.quality === "hd") && s.quality !== p.quality) p.setQuality(s.quality);
  if (typeof s.autoRadio === "boolean") p.setAutoRadio(s.autoRadio);
  const ok = (v: unknown): v is number => typeof v === "number" && v >= 0.5 && v <= 3;
  if (s.speeds && ok(s.speeds.song) && ok(s.speeds.video)) usePlayer.setState({ speeds: { song: s.speeds.song, video: s.speeds.video } });
  // Also puts the new speeds on the player.
  usePlayer.getState().setLevelling(typeof s.levelling === "boolean" ? s.levelling : p.levelling);
  if (typeof s.skipSeconds === "number") usePlayer.getState().setSkipSeconds(s.skipSeconds);
  if (typeof s.crossfade === "number") usePlayer.getState().setCrossfade(s.crossfade);
  if (typeof s.gapless === "boolean") usePlayer.getState().setGapless(s.gapless);
  if (s.picture && typeof s.picture.show === "boolean") {
    // Only a choice saved by this version: older ones always sent a height (360 by default), which would undo Auto.
    const q = s.picture.quality;
    if (q === "auto" || (typeof q === "number" && q >= 144 && q <= 4320)) {
      if (q !== usePicture.getState().quality) usePicture.getState().setQuality(q);
    }
    usePicture.getState().setShow(s.picture.show);
  }
}

/** True while a library from the cloud is being put in place: those changes aren't edits made here. */
let applying = false;
let running = false;
let again = false;
let pushTimer: ReturnType<typeof setTimeout> | undefined;
let lastPull = 0;

export const useSync = create<SyncState>((set, get) => {
  // Supabase (about 200 kB) loads only when sync is used: at start when this device is signed in, else on sign-in.
  let loading: Promise<SupabaseClient> | null = null;
  function client(): Promise<SupabaseClient> {
    loading ??= import("../lib/supabase").then(({ supabase }) => {
      supabase.auth.onAuthStateChange((_event, session) => {
        const email = session?.user.email ?? null;
        if (email !== get().email) set({ email, status: email ? get().status === "signedOut" ? "idle" : get().status : "signedOut" });
      });
      return supabase;
    });
    return loading;
  }

  async function userId(): Promise<string | null> {
    const { data } = await (await client()).auth.getSession();
    return data.session?.user.id ?? null;
  }

  async function sync() {
    if (running) {
      again = true;
      return;
    }
    // Signed out: nothing to sync, and no reason to load Supabase.
    if (get().status === "signedOut" && !read(AUTH_KEY)) return;
    const uid = await userId();
    if (!uid) return;
    running = true;
    lastPull = Date.now();
    set({ status: "syncing", error: null });
    try {
      const { data: row, error } = await (await client()).from("libraries").select("data, updated_at").eq("user_id", uid).maybeSingle();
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

      // Settings changed more recently on another device: use them here too.
      const remote = row?.data as { settings?: Partial<SyncedSettings>; settingsAt?: number } | undefined;
      const remoteAt = typeof remote?.settingsAt === "number" ? remote.settingsAt : 0;
      if (remote?.settings && remoteAt > Number(read(SETTINGS_AT_KEY) ?? 0)) {
        applying = true;
        try {
          applySettings(remote.settings);
        } finally {
          applying = false;
        }
        write(SETTINGS_AT_KEY, String(remoteAt));
      }

      // Changes made here (or a merge, or no cloud copy yet): send this library up.
      if (!row || dirty || !seen) {
        write(DIRTY_KEY, null);
        const library = await api.library();
        const data = { ...library, settings: currentSettings(), settingsAt: Number(read(SETTINGS_AT_KEY) ?? 0) };
        const { data: saved, error: saveError } = await (await client())
          .from("libraries")
          .upsert({ user_id: uid, data })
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
      next.progress !== prev.progress ||
      next.bookmarks !== prev.bookmarks ||
      next.blocked !== prev.blocked;
    if (!changed) return;
    write(DIRTY_KEY, "1");
    if (get().email) schedulePush();
  });

  // A setting changed here: stamp the time (so it wins over older ones elsewhere) and upload it.
  const settingsChanged = () => {
    if (applying) return;
    write(SETTINGS_AT_KEY, String(Date.now()));
    write(DIRTY_KEY, "1");
    if (get().email) schedulePush();
  };
  useUi.subscribe((next, prev) => next.theme !== prev.theme && settingsChanged());
  useI18n.subscribe((next, prev) => next.lang !== prev.lang && settingsChanged());
  // Only real changes count: a store can notify without any value changing (at start, say), and stamping the time
  // then would make this device's settings beat newer ones from another.
  const values = (state: object) => JSON.stringify(Object.entries(state).filter(([, v]) => typeof v !== "function"));
  useAppearance.subscribe((next, prev) => values(next) !== values(prev) && settingsChanged());
  usePicture.subscribe((next, prev) => (next.show !== prev.show || next.quality !== prev.quality) && settingsChanged());
  usePlayer.subscribe((next, prev) => {
    if (
      next.speeds !== prev.speeds ||
      next.levelling !== prev.levelling ||
      next.skipSeconds !== prev.skipSeconds ||
      next.crossfade !== prev.crossfade ||
      next.gapless !== prev.gapless ||
      next.preferVideo !== prev.preferVideo ||
      next.quality !== prev.quality ||
      next.autoRadio !== prev.autoRadio
    )
      settingsChanged();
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
      // Never signed in on this device (no saved session): nothing to load.
      if (!read(AUTH_KEY)) return set({ email: null, status: "signedOut" });
      const { data } = await (await client()).auth.getSession();
      const email = data.session?.user.email ?? null;
      set({ email, status: email ? "idle" : "signedOut" });
      if (email) void sync();
    },

    signIn: async (email, password) => {
      const { data, error } = await (await client()).auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw error;
      set({ email: data.user?.email ?? email.trim(), status: "idle" });
      await sync();
    },

    signUp: async (email, password) => {
      const { data, error } = await (await client()).auth.signUp({ email: email.trim(), password });
      if (error) throw error;
      if (!data.session) return "confirm";
      set({ email: data.user?.email ?? email.trim(), status: "idle" });
      await sync();
      return "signedIn";
    },

    signOut: async () => {
      clearTimeout(pushTimer);
      await (await client()).auth.signOut();
      // The library stays on this device; signing in again merges it with the cloud copy.
      write(SEEN_KEY, null);
      write(DIRTY_KEY, null);
      set({ email: null, status: "signedOut", error: null, syncedAt: null });
    },

    syncNow: () => sync(),
  };
});
