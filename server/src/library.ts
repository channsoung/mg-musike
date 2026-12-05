import { msg } from "./i18n.js";
import { ALBUM_ID, CHANNEL_ID, HttpError, VIDEO_ID, type Blocked, type Bookmark, type FollowedChannel, type Library, type Playlist, type Progress, type Track } from "./types.js";

// No Node-only imports here: the Android app runs this same module, with its own storage.

const HISTORY_LIMIT = 500;

/** Where the library is kept: a file on the server and the desktop app, app storage on Android. */
export interface LibraryStorage {
  read(): Promise<string | null>;
  write(json: string): Promise<void>;
}

let storage: LibraryStorage | null = null;
let state: Library | null = null;
let writeChain: Promise<void> = Promise.resolve();

/** Set once at startup, before any request. */
export function useLibraryStorage(s: LibraryStorage) {
  storage = s;
  state = null;
}

const randomUUID = () => globalThis.crypto.randomUUID();

async function load(): Promise<Library> {
  if (state) return state;
  if (!storage) throw new Error("Library storage not configured");
  const json = await storage.read();
  state = json ? (JSON.parse(json) as Library) : { favorites: [], playlists: [], history: [] };
  return state;
}

/** Serialized writes so concurrent requests never interleave. */
function persist(): Promise<void> {
  const snapshot = JSON.stringify(state, null, 2);
  writeChain = writeChain.then(() => storage!.write(snapshot));
  return writeChain;
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export function sanitizeTrack(input: unknown): Track {
  const t = (input ?? {}) as Record<string, unknown>;
  const id = str(t.id, 11);
  if (!VIDEO_ID.test(id)) throw new HttpError(400, msg("invalidTrack"));
  const url = (v: unknown) => {
    const s = str(v, 500);
    return /^https:\/\//.test(s) ? s : "";
  };
  return {
    id,
    title: str(t.title, 300) || "Untitled",
    artist: str(t.artist, 300),
    album: str(t.album, 300) || undefined,
    duration: typeof t.duration === "number" && Number.isFinite(t.duration) ? Math.max(0, Math.round(t.duration)) : 0,
    thumb: url(t.thumb),
    art: url(t.art),
    kind: t.kind === "video" ? "video" : "song",
    ...(typeof t.channelId === "string" && CHANNEL_ID.test(t.channelId) ? { channelId: t.channelId } : {}),
    ...(typeof t.artistId === "string" && CHANNEL_ID.test(t.artistId) ? { artistId: t.artistId } : {}),
    ...(typeof t.albumId === "string" && ALBUM_ID.test(t.albumId) ? { albumId: t.albumId } : {}),
    ...(typeof t.playedAt === "number" && Number.isFinite(t.playedAt) && t.playedAt > 0 ? { playedAt: Math.round(t.playedAt) } : {}),
    ...(typeof t.plays === "number" && Number.isFinite(t.plays) && t.plays >= 1 ? { plays: Math.min(1e6, Math.round(t.plays)) } : {}),
    ...(t.explicit === true ? { explicit: true } : {}),
  };
}

function findPlaylist(lib: Library, pid: string): Playlist {
  const p = lib.playlists.find((x) => x.id === pid);
  if (!p) throw new HttpError(404, msg("playlistNotFound"));
  return p;
}

export async function getLibrary(): Promise<Library> {
  return load();
}

export async function addFavorite(track: Track): Promise<Track[]> {
  const lib = await load();
  lib.favorites = [track, ...lib.favorites.filter((t) => t.id !== track.id)];
  await persist();
  return lib.favorites;
}

/** Adds many at once (in the given order, on top), skipping ones already there. */
export async function addFavorites(tracks: Track[]): Promise<Track[]> {
  const lib = await load();
  const seen = new Set(lib.favorites.map((t) => t.id));
  const added = tracks.filter((t) => !seen.has(t.id) && !!seen.add(t.id));
  lib.favorites = [...added, ...lib.favorites];
  await persist();
  return lib.favorites;
}

export async function removeFavorite(id: string): Promise<Track[]> {
  const lib = await load();
  lib.favorites = lib.favorites.filter((t) => t.id !== id);
  await persist();
  return lib.favorites;
}

export async function pushHistory(track: Track): Promise<Track[]> {
  const lib = await load();
  const before = lib.history.find((t) => t.id === track.id);
  // Counts every play (the app sends what it counted; an older app sends none, so it's counted here).
  const plays = Math.max(track.plays ?? 0, (before?.plays ?? 0) + 1);
  const entry = { ...track, playedAt: track.playedAt ?? Date.now(), plays };
  lib.history = [entry, ...lib.history.filter((t) => t.id !== track.id)].slice(0, HISTORY_LIMIT);
  await persist();
  return lib.history;
}

export async function removeFromHistory(id: string): Promise<Track[]> {
  const lib = await load();
  lib.history = lib.history.filter((t) => t.id !== id);
  await persist();
  return lib.history;
}

export async function clearHistory(): Promise<Track[]> {
  const lib = await load();
  lib.history = [];
  await persist();
  return lib.history;
}

/** Newest play first; a track in both copies keeps its latest play. Entries without a time keep their order, last. */
function mergeHistory(mine: Track[], theirs: Track[]): Track[] {
  const byId = new Map<string, Track>();
  for (const t of [...mine, ...theirs]) {
    const had = byId.get(t.id);
    if (!had || (t.playedAt ?? 0) > (had.playedAt ?? 0)) byId.set(t.id, { ...t, plays: Math.max(t.plays ?? 1, had?.plays ?? 1) });
    else if ((t.plays ?? 0) > (had.plays ?? 0)) byId.set(t.id, { ...had, plays: t.plays });
  }
  return [...byId.values()].sort((a, b) => (b.playedAt ?? 0) - (a.playedAt ?? 0)).slice(0, HISTORY_LIMIT);
}

// Where long videos were left, for resuming them.

const MAX_PROGRESS = 1000;

/** Keeps the most recently played `MAX_PROGRESS` entries. */
function trimProgress(progress: Record<string, Progress>): Record<string, Progress> {
  const entries = Object.entries(progress);
  if (entries.length <= MAX_PROGRESS) return progress;
  return Object.fromEntries(entries.sort((a, b) => b[1].at - a[1].at).slice(0, MAX_PROGRESS));
}

/** A progress entry from an untrusted source, or null. */
function cleanProgress(input: unknown): Progress | null {
  const p = (input ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
  const position = num(p.position);
  const duration = num(p.duration);
  const at = num(p.at);
  if (position === null || duration === null || at === null) return null;
  try {
    return { track: sanitizeTrack(p.track), position: Math.min(position, duration || position), duration, at };
  } catch {
    return null;
  }
}

/** Saves how far `track` was played (seconds), or clears it with a negative position. */
export async function saveProgress(track: Track, position: number, duration: number): Promise<Record<string, Progress>> {
  const lib = await load();
  const progress = { ...(lib.progress ?? {}) };
  if (position < 0) delete progress[track.id];
  else {
    const entry = cleanProgress({ track, position, duration, at: Date.now() });
    if (entry) progress[track.id] = entry;
  }
  lib.progress = trimProgress(progress);
  await persist();
  return lib.progress;
}

export async function createPlaylist(name: string, tracks: Track[] = []): Promise<Playlist> {
  const lib = await load();
  const clean = name.trim().slice(0, 80);
  if (!clean) throw new HttpError(400, msg("playlistNameRequired"));
  const now = Date.now();
  const playlist: Playlist = { id: randomUUID(), name: clean, createdAt: now, updatedAt: now, tracks };
  lib.playlists.unshift(playlist);
  await persist();
  return playlist;
}

export async function renamePlaylist(pid: string, name: string): Promise<Playlist> {
  const lib = await load();
  const p = findPlaylist(lib, pid);
  const clean = name.trim().slice(0, 80);
  if (!clean) throw new HttpError(400, msg("playlistNameRequired"));
  p.name = clean;
  p.updatedAt = Date.now();
  await persist();
  return p;
}

export async function deletePlaylist(pid: string): Promise<void> {
  const lib = await load();
  findPlaylist(lib, pid);
  lib.playlists = lib.playlists.filter((p) => p.id !== pid);
  await persist();
}

export async function addToPlaylist(pid: string, tracks: Track | Track[]): Promise<Playlist> {
  const lib = await load();
  const p = findPlaylist(lib, pid);
  for (const track of Array.isArray(tracks) ? tracks : [tracks]) {
    if (!p.tracks.some((t) => t.id === track.id)) p.tracks.push(track);
  }
  p.updatedAt = Date.now();
  await persist();
  return p;
}

export async function removeFromPlaylist(pid: string, trackId: string): Promise<Playlist> {
  const lib = await load();
  const p = findPlaylist(lib, pid);
  p.tracks = p.tracks.filter((t) => t.id !== trackId);
  p.updatedAt = Date.now();
  await persist();
  return p;
}

// Bookmarks and the "don't recommend" list: the app sends the whole list each time.

const MAX_BOOKMARKS = 1000;
const MAX_BLOCKED = 500;

function cleanBookmark(input: unknown): Bookmark | null {
  const b = (input ?? {}) as Record<string, unknown>;
  const id = str(b.id, 64);
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
  const position = num(b.position);
  const at = num(b.at);
  if (!/^[\w-]{6,64}$/.test(id) || position === null || at === null) return null;
  try {
    const note = str(b.note, 200).trim();
    return { id, track: sanitizeTrack(b.track), position: Math.round(position), ...(note ? { note } : {}), at };
  } catch {
    return null;
  }
}

function cleanBlocked(input: unknown): Blocked | null {
  const b = (input ?? {}) as Record<string, unknown>;
  const key = str(b.key, 220).trim();
  const name = str(b.name, 200).trim();
  if (!key || !name) return null;
  return { key, name, kind: b.kind === "channel" ? "channel" : "artist" };
}

function cleanList<T>(input: unknown, clean: (v: unknown) => T | null, keyOf: (v: T) => string, limit: number): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const raw of Array.isArray(input) ? input.slice(0, limit * 2) : []) {
    const v = clean(raw);
    if (!v || seen.has(keyOf(v))) continue;
    seen.add(keyOf(v));
    out.push(v);
    if (out.length >= limit) break;
  }
  return out;
}

export async function setBookmarks(input: unknown): Promise<Bookmark[]> {
  const lib = await load();
  lib.bookmarks = cleanList(input, cleanBookmark, (b) => b.id, MAX_BOOKMARKS);
  await persist();
  return lib.bookmarks;
}

export async function setBlocked(input: unknown): Promise<Blocked[]> {
  const lib = await load();
  lib.blocked = cleanList(input, cleanBlocked, (b) => b.key, MAX_BLOCKED);
  await persist();
  return lib.blocked;
}

// Followed channels

const MAX_CHANNELS = 200;

/** A channel from an untrusted source, or null when it isn't a valid one. */
export function sanitizeChannel(input: unknown): FollowedChannel | null {
  const c = (input ?? {}) as Record<string, unknown>;
  const id = str(c.id, 24);
  if (!CHANNEL_ID.test(id)) return null;
  const thumb = str(c.thumb, 500);
  return { id, name: str(c.name, 200).trim() || id, thumb: /^https:\/\//.test(thumb) ? thumb : "" };
}

/** Follows a channel (moved to the top if already followed, with its name and avatar refreshed). */
export async function followChannel(input: unknown): Promise<FollowedChannel[]> {
  const channel = sanitizeChannel(input);
  if (!channel) throw new HttpError(400, msg("invalidChannel"));
  const lib = await load();
  lib.channels = [channel, ...(lib.channels ?? []).filter((c) => c.id !== channel.id)].slice(0, MAX_CHANNELS);
  await persist();
  return lib.channels;
}

export async function unfollowChannel(id: string): Promise<FollowedChannel[]> {
  const lib = await load();
  lib.channels = (lib.channels ?? []).filter((c) => c.id !== id);
  await persist();
  return lib.channels;
}

// Backup import: a library exported from any Musike instance (web, desktop, another computer).

const MAX_PLAYLISTS = 1000;
const MAX_TRACKS = 5000;

/** Keeps the valid tracks of an untrusted list, without duplicates. */
function cleanTracks(input: unknown, limit = MAX_TRACKS): Track[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const raw of input.slice(0, limit * 2)) {
    try {
      const t = sanitizeTrack(raw);
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      out.push(t);
      if (out.length >= limit) break;
    } catch {
      // skip invalid entries instead of rejecting the whole backup
    }
  }
  return out;
}

function cleanLibrary(input: unknown): Library {
  const lib = (input ?? {}) as Record<string, unknown>;
  const playlists = (Array.isArray(lib.playlists) ? lib.playlists : []).slice(0, MAX_PLAYLISTS).flatMap((raw): Playlist[] => {
    const p = (raw ?? {}) as Record<string, unknown>;
    const name = str(p.name, 80).trim();
    if (!name) return [];
    const now = Date.now();
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : now);
    const id = str(p.id, 64);
    return [{ id: /^[\w-]{8,64}$/.test(id) ? id : randomUUID(), name, createdAt: num(p.createdAt), updatedAt: num(p.updatedAt), tracks: cleanTracks(p.tracks) }];
  });
  const channels = (Array.isArray(lib.channels) ? lib.channels : [])
    .slice(0, MAX_CHANNELS)
    .map(sanitizeChannel)
    .filter((c): c is FollowedChannel => !!c);
  const progress: Record<string, Progress> = {};
  for (const raw of Object.values((lib.progress ?? {}) as Record<string, unknown>).slice(0, MAX_PROGRESS * 2)) {
    const entry = cleanProgress(raw);
    if (entry) progress[entry.track.id] = entry;
  }
  return {
    favorites: cleanTracks(lib.favorites),
    playlists,
    history: cleanTracks(lib.history, HISTORY_LIMIT),
    channels,
    progress: trimProgress(progress),
    bookmarks: cleanList(lib.bookmarks, cleanBookmark, (b) => b.id, MAX_BOOKMARKS),
    blocked: cleanList(lib.blocked, cleanBlocked, (b) => b.key, MAX_BLOCKED),
  };
}

export interface ImportResult {
  playlistsAdded: number;
  playlistsMerged: number;
  tracksAdded: number;
  favoritesAdded: number;
}

/**
 * "merge" adds what is missing and never deletes (playlists match by id, then by name).
 * "replace" swaps the whole library for the backup's.
 */
export async function importLibrary(input: unknown, mode: "merge" | "replace"): Promise<ImportResult> {
  const incoming = cleanLibrary(input);
  const lib = await load();
  const result: ImportResult = { playlistsAdded: 0, playlistsMerged: 0, tracksAdded: 0, favoritesAdded: 0 };

  if (mode === "replace") {
    state = incoming;
    result.playlistsAdded = incoming.playlists.length;
    result.favoritesAdded = incoming.favorites.length;
    result.tracksAdded = incoming.playlists.reduce((n, p) => n + p.tracks.length, 0);
    await persist();
    return result;
  }

  const union = (mine: Track[], theirs: Track[]) => {
    const have = new Set(mine.map((t) => t.id));
    const added = theirs.filter((t) => !have.has(t.id));
    return { list: [...mine, ...added], added: added.length };
  };

  const fav = union(lib.favorites, incoming.favorites);
  lib.favorites = fav.list;
  result.favoritesAdded = fav.added;

  for (const p of incoming.playlists) {
    const match =
      lib.playlists.find((x) => x.id === p.id) ??
      lib.playlists.find((x) => x.name.toLowerCase() === p.name.toLowerCase());
    if (match) {
      const merged = union(match.tracks, p.tracks);
      if (!merged.added) continue; // already had every track: nothing changed
      match.tracks = merged.list.slice(0, MAX_TRACKS);
      match.updatedAt = Date.now();
      result.tracksAdded += merged.added;
      result.playlistsMerged++;
    } else {
      lib.playlists.push(p);
      result.tracksAdded += p.tracks.length;
      result.playlistsAdded++;
    }
  }

  lib.history = mergeHistory(lib.history, incoming.history);
  const followed = new Set((lib.channels ?? []).map((c) => c.id));
  lib.channels = [...(lib.channels ?? []), ...(incoming.channels ?? []).filter((c) => !followed.has(c.id))].slice(0, MAX_CHANNELS);
  // Where videos were left: the most recent of the two wins, video by video.
  const progress = { ...(lib.progress ?? {}) };
  for (const [id, entry] of Object.entries(incoming.progress ?? {})) {
    if (!progress[id] || progress[id].at < entry.at) progress[id] = entry;
  }
  lib.progress = trimProgress(progress);
  // Bookmarks and the "don't recommend" list: everything from both.
  lib.bookmarks = cleanList([...(lib.bookmarks ?? []), ...(incoming.bookmarks ?? [])], cleanBookmark, (b) => b.id, MAX_BOOKMARKS);
  lib.blocked = cleanList([...(lib.blocked ?? []), ...(incoming.blocked ?? [])], cleanBlocked, (b) => b.key, MAX_BLOCKED);
  await persist();
  return result;
}
