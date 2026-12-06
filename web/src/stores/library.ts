import { create } from "zustand";
import { getT } from "../i18n";
import { api } from "../lib/api";
import { blockFor } from "../lib/blocked";
import type { Blocked, Bookmark, FollowedChannel, Library, Playlist, Progress, Track } from "../lib/types";
import { toast } from "./ui";

interface LibraryState extends Library {
  channels: FollowedChannel[];
  progress: Record<string, Progress>;
  bookmarks: Bookmark[];
  blocked: Blocked[];
  /** Saves a moment of a track (seconds), with optional words. */
  addBookmark: (track: Track, position: number, note?: string) => void;
  removeBookmark: (id: string) => void;
  /** Stops recommending this track's artist (songs) or channel (videos). */
  block: (track: Track, kind: Blocked["kind"]) => void;
  unblock: (key: string) => void;
  /** Where a long video was left (seconds); a negative position forgets it. */
  saveProgress: (t: Track, position: number, duration: number) => void;
  status: "idle" | "loading" | "ready" | "error";
  load: () => Promise<void>;
  isFollowing: (id: string) => boolean;
  toggleFollow: (c: FollowedChannel) => Promise<void>;
  isFavorite: (id: string) => boolean;
  toggleFavorite: (t: Track) => Promise<void>;
  addFavorites: (tracks: Track[]) => Promise<void>;
  recordPlay: (t: Track) => void;
  removeFromHistory: (id: string) => void;
  /** Removes several entries at once (a whole day). */
  removeManyFromHistory: (ids: string[]) => void;
  /** While paused, nothing played is added to History (this device only), like YouTube's "Pause watch history". */
  historyPaused: boolean;
  setHistoryPaused: (paused: boolean) => void;
  clearHistory: () => void;
  createPlaylist: (name: string, tracks?: Track[]) => Promise<Playlist | null>;
  renamePlaylist: (id: string, name: string) => Promise<void>;
  deletePlaylist: (id: string) => Promise<void>;
  addToPlaylist: (id: string, t: Track | Track[]) => Promise<void>;
  removeFromPlaylist: (id: string, trackId: string) => Promise<void>;
}

const PAUSE_KEY = "musike:history-paused";

function readPaused(): boolean {
  try {
    return localStorage.getItem(PAUSE_KEY) === "1";
  } catch {
    return false;
  }
}

const replacePlaylist = (list: Playlist[], p: Playlist) => list.map((x) => (x.id === p.id ? p : x));

// The favorites' ids, made once per favorites list: a long track list asks for every row on every library change.
const favoriteIdsOf = new WeakMap<Track[], Set<string>>();
/** Whether `id` is in `favorites`, quickly (for selectors: `useLibrary((s) => inFavorites(s.favorites, id))`). */
export function inFavorites(favorites: Track[], id: string): boolean {
  let ids = favoriteIdsOf.get(favorites);
  if (!ids) favoriteIdsOf.set(favorites, (ids = new Set(favorites.map((t) => t.id))));
  return ids.has(id);
}

export const useLibrary = create<LibraryState>((set, get) => ({
  favorites: [],
  playlists: [],
  history: [],
  channels: [],
  progress: {},
  bookmarks: [],
  blocked: [],
  status: "idle",
  historyPaused: readPaused(),

  load: async () => {
    set({ status: "loading" });
    try {
      const lib = await api.library();
      set({ ...lib, channels: lib.channels ?? [], progress: lib.progress ?? {}, bookmarks: lib.bookmarks ?? [], blocked: lib.blocked ?? [], status: "ready" });
    } catch {
      set({ status: "error" });
    }
  },

  isFollowing: (id) => get().channels.some((c) => c.id === id),

  toggleFollow: async (channel) => {
    const prev = get().channels;
    const on = !prev.some((c) => c.id === channel.id);
    set({ channels: on ? [channel, ...prev] : prev.filter((c) => c.id !== channel.id) });
    try {
      const { channels } = on ? await api.followChannel(channel) : await api.unfollowChannel(channel.id);
      set({ channels });
      toast(on ? getT().channels.followed(channel.name) : getT().channels.unfollowed(channel.name));
    } catch (e) {
      set({ channels: prev });
      toast((e as Error).message, "error");
    }
  },

  isFavorite: (id) => inFavorites(get().favorites, id),

  toggleFavorite: async (track) => {
    const prev = get().favorites;
    const on = !prev.some((t) => t.id === track.id);
    // Optimistic: the heart responds instantly, then reconciles with the server.
    set({ favorites: on ? [track, ...prev] : prev.filter((t) => t.id !== track.id) });
    try {
      const { favorites } = on ? await api.addFavorite(track) : await api.removeFavorite(track.id);
      set({ favorites });
      toast(on ? getT().toasts.addedFavorite : getT().toasts.removedFavorite);
    } catch (e) {
      set({ favorites: prev });
      toast((e as Error).message, "error");
    }
  },

  addFavorites: async (tracks) => {
    const prev = get().favorites;
    const fresh = tracks.filter((t) => !prev.some((f) => f.id === t.id));
    if (!fresh.length) return toast(getT().toasts.allAlreadyFavorites);
    set({ favorites: [...fresh, ...prev] });
    try {
      const { favorites } = await api.addFavorites(fresh);
      set({ favorites });
      toast(fresh.length === 1 ? getT().toasts.addedFavorite : getT().toasts.addedFavorites(fresh.length));
    } catch (e) {
      set({ favorites: prev });
      toast((e as Error).message, "error");
    }
  },

  saveProgress: (track, position, duration) => {
    set((s) => {
      const progress = { ...s.progress };
      if (position < 0) delete progress[track.id];
      else progress[track.id] = { track, position: Math.min(position, duration || position), duration, at: Date.now() };
      return { progress };
    });
    api.saveProgress(track, position, duration).catch(() => {});
  },

  recordPlay: (track) => {
    if (get().historyPaused) return;
    const { playedAt: _, plays: __, ...clean } = track;
    const before = get().history.find((t) => t.id === track.id);
    const entry = { ...clean, playedAt: Date.now(), plays: (before?.plays ?? 0) + 1 };
    set((s) => ({ history: [entry, ...s.history.filter((t) => t.id !== track.id)].slice(0, 500) }));
    api.pushHistory(entry).catch(() => {});
  },

  removeFromHistory: (id) => {
    set((s) => ({ history: s.history.filter((t) => t.id !== id) }));
    api.removeFromHistory(id).catch(() => {});
  },

  removeManyFromHistory: (ids) => {
    const gone = new Set(ids);
    const removed = get().history.filter((t) => gone.has(t.id));
    set((s) => ({ history: s.history.filter((t) => !gone.has(t.id)) }));
    // Saved once the Undo notice is gone, so undoing never races the removal.
    const commit = setTimeout(() => {
      void (async () => {
        for (const id of ids) await api.removeFromHistory(id).catch(() => {});
      })();
    }, 9500);
    const t = getT();
    toast(t.toasts.removedFromHistory(removed.length), "info", {
      label: t.toasts.undo,
      run: () => {
        clearTimeout(commit);
        set((s) => ({ history: [...s.history, ...removed].sort((a, b) => (b.playedAt ?? 0) - (a.playedAt ?? 0)) }));
      },
    });
  },

  setHistoryPaused: (paused) => {
    set({ historyPaused: paused });
    try {
      localStorage.setItem(PAUSE_KEY, paused ? "1" : "0");
    } catch {
      /* this session only */
    }
  },

  addBookmark: (track, position, note) => {
    const { playedAt: _, plays: __, ...clean } = track;
    const mark: Bookmark = { id: crypto.randomUUID(), track: clean, position: Math.round(position), ...(note?.trim() ? { note: note.trim() } : {}), at: Date.now() };
    const bookmarks = [mark, ...get().bookmarks];
    set({ bookmarks });
    api.setBookmarks(bookmarks).catch(() => {});
    toast(getT().bookmarks.added);
  },

  removeBookmark: (id) => {
    const bookmarks = get().bookmarks.filter((b) => b.id !== id);
    set({ bookmarks });
    api.setBookmarks(bookmarks).catch(() => {});
  },

  block: (track, kind) => {
    const entry = blockFor(track, kind);
    const prev = get().blocked;
    const blocked = [entry, ...prev.filter((b) => b.key !== entry.key)];
    set({ blocked });
    api.setBlocked(blocked).catch(() => {});
    const t = getT();
    toast(t.blocked.done(entry.name), "info", {
      label: t.toasts.undo,
      run: () => {
        set({ blocked: prev });
        api.setBlocked(prev).catch(() => {});
      },
    });
  },

  unblock: (key) => {
    const blocked = get().blocked.filter((b) => b.key !== key);
    set({ blocked });
    api.setBlocked(blocked).catch(() => {});
  },

  clearHistory: () => {
    set({ history: [] });
    api.clearHistory().catch(() => {});
  },

  createPlaylist: async (name, tracks = []) => {
    try {
      const p = await api.createPlaylist(name, tracks);
      set((s) => ({ playlists: [p, ...s.playlists.filter((x) => x.id !== p.id)] }));
      toast(getT().toasts.playlistCreated(p.name));
      return p;
    } catch (e) {
      toast((e as Error).message, "error");
      return null;
    }
  },

  renamePlaylist: async (id, name) => {
    try {
      const p = await api.renamePlaylist(id, name);
      set((s) => ({ playlists: replacePlaylist(s.playlists, p) }));
    } catch (e) {
      toast((e as Error).message, "error");
    }
  },

  deletePlaylist: async (id) => {
    const prev = get().playlists;
    set({ playlists: prev.filter((p) => p.id !== id) });
    try {
      await api.deletePlaylist(id);
      toast(getT().toasts.playlistDeleted);
    } catch (e) {
      set({ playlists: prev });
      toast((e as Error).message, "error");
    }
  },

  addToPlaylist: async (id, tracks) => {
    try {
      const before = get().playlists.find((p) => p.id === id)?.tracks.length ?? 0;
      const p = await api.addToPlaylist(id, tracks);
      set((s) => ({ playlists: replacePlaylist(s.playlists, p) }));
      const added = p.tracks.length - before;
      const t = getT();
      if (!Array.isArray(tracks) || added === 1) toast(t.toasts.addedTo(p.name));
      else toast(added ? t.toasts.addedManyTo(added, p.name) : t.toasts.allAlreadyIn(p.name));
    } catch (e) {
      toast((e as Error).message, "error");
    }
  },

  removeFromPlaylist: async (id, trackId) => {
    const prev = get().playlists;
    set({
      playlists: prev.map((p) => (p.id === id ? { ...p, tracks: p.tracks.filter((t) => t.id !== trackId) } : p)),
    });
    try {
      const p = await api.removeFromPlaylist(id, trackId);
      set((s) => ({ playlists: replacePlaylist(s.playlists, p) }));
    } catch (e) {
      set({ playlists: prev });
      toast((e as Error).message, "error");
    }
  },
}));
